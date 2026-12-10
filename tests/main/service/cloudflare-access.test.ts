import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fakes = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')

  class FakeWindow extends EventEmitter {
    static instances: FakeWindow[] = []
    url?: string
    shown = false
    closed = false

    constructor() {
      super()
      FakeWindow.instances.push(this)
    }

    loadURL(url: string): Promise<void> {
      this.url = url
      return Promise.resolve()
    }

    show(): void {
      this.shown = true
    }

    close(): void {
      if (this.closed) return
      this.closed = true
      this.emit('closed')
    }
  }

  type FakeCookie = { name: string; value: string; domain: string }
  const cookies = Object.assign(new EventEmitter(), {
    jar: [] as FakeCookie[],
    async get({ name }: { url: string; name: string }): Promise<FakeCookie[]> {
      return cookies.jar.filter((c) => c.name === name)
    },
  })

  return { FakeWindow, cookies }
})

vi.mock('electron', () => ({
  BrowserWindow: fakes.FakeWindow,
  session: { fromPartition: () => ({ cookies: fakes.cookies }) },
}))

import { CloudflareAccess } from '../../../src/main/service/cloudflare-access'

const HOST = 'connect-gateway.example.io'
const ORIGIN = `https://${HOST}`
const LOGIN_PAGE = `https://team.cloudflareaccess.com/cdn-cgi/access/login/${HOST}`

function answer(location?: string): Response {
  return location ? new Response(null, { status: 302, headers: { location } }) : new Response(null, { status: 200 })
}

function neverAnswers() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init.signal!
        if (signal.aborted) reject(signal.reason)
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
  )
}

function setCookie(domain: string, value: string): void {
  fakes.cookies.emit('changed', {}, { name: 'CF_Authorization', value, domain }, 'explicit', false)
}

async function openedWindow(): Promise<InstanceType<typeof fakes.FakeWindow>> {
  await vi.waitFor(() => expect(fakes.FakeWindow.instances).toHaveLength(1))
  return fakes.FakeWindow.instances[0]
}

describe('CloudflareAccess#headersFor', () => {
  let access: CloudflareAccess

  beforeEach(() => {
    access = new CloudflareAccess()
    fakes.FakeWindow.instances.length = 0
    fakes.cookies.jar = []
    fakes.cookies.removeAllListeners()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('sends nothing to a deployment that is not behind Access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer()))

    expect(await access.headersFor(`${ORIGIN}/socket.io/`)).toEqual({})
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('sends nothing when the deployment cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))))

    expect(await access.headersFor(ORIGIN)).toEqual({})
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('sends nothing when the deployment does not answer in time', async () => {
    const clock = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal)
    const fetchMock = neverAnswers()
    vi.stubGlobal('fetch', fetchMock)

    const headers = access.headersFor(ORIGIN)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    clock.abort(new DOMException('The operation timed out', 'TimeoutError'))

    expect(await headers).toEqual({})
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('stops waiting for the deployment when the caller aborts', async () => {
    const fetchMock = neverAnswers()
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    const headers = access.headersFor(ORIGIN, controller.signal)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    controller.abort()

    await expect(headers).rejects.toThrow()
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('reuses a stored token that Access accepts', async () => {
    fakes.cookies.jar = [{ name: 'CF_Authorization', value: 'stored', domain: HOST }]
    const fetchMock = vi.fn(async () => answer())
    vi.stubGlobal('fetch', fetchMock)

    expect(await access.headersFor(ORIGIN)).toEqual({ 'cf-access-token': 'stored' })
    expect(fetchMock).toHaveBeenCalledWith(
      `${ORIGIN}/`,
      expect.objectContaining({ redirect: 'manual', headers: { 'cf-access-token': 'stored' } }),
    )
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('signs in when Access sends a stored token to its login page', async () => {
    fakes.cookies.jar = [{ name: 'CF_Authorization', value: 'expired', domain: HOST }]
    vi.stubGlobal('fetch', vi.fn(async () => answer(LOGIN_PAGE)))

    const headers = access.headersFor(ORIGIN)
    const window = await openedWindow()
    expect(window.url).toBe(`${ORIGIN}/`)
    expect(window.shown).toBe(false)

    window.emit('ready-to-show')
    expect(window.shown).toBe(true)

    setCookie('team.cloudflareaccess.com', 'team-session')
    expect(window.closed).toBe(false)

    setCookie(HOST, 'fresh')
    expect(await headers).toEqual({ 'cf-access-token': 'fresh' })
    expect(window.closed).toBe(true)
    expect(fakes.cookies.listenerCount('changed')).toBe(0)
  })

  it('rejects when the user closes the sign-in window', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(LOGIN_PAGE)))

    const headers = access.headersFor(ORIGIN)
    ;(await openedWindow()).close()

    await expect(headers).rejects.toThrow(`Sign-in to ${HOST} was cancelled`)
  })

  it('closes the sign-in window when the caller aborts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(LOGIN_PAGE)))
    const controller = new AbortController()

    const headers = access.headersFor(ORIGIN, controller.signal)
    const window = await openedWindow()
    controller.abort()

    await expect(headers).rejects.toThrow('cancelled')
    expect(window.closed).toBe(true)
  })

  it('does not open a window once the caller has aborted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(LOGIN_PAGE)))
    const controller = new AbortController()
    controller.abort()

    await expect(access.headersFor(ORIGIN, controller.signal)).rejects.toThrow()
    expect(fakes.FakeWindow.instances).toHaveLength(0)
  })

  it('shares one sign-in window between concurrent calls', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(LOGIN_PAGE)))

    const first = access.headersFor(ORIGIN)
    const second = access.headersFor(`${ORIGIN}/socket.io/`)
    await openedWindow()
    await new Promise((resolve) => setTimeout(resolve, 0))
    setCookie(HOST, 'fresh')

    expect(await Promise.all([first, second])).toEqual([{ 'cf-access-token': 'fresh' }, { 'cf-access-token': 'fresh' }])
    expect(fakes.FakeWindow.instances).toHaveLength(1)
  })
})
