import { BrowserWindow, session, type Cookie, type Session } from 'electron'

export type AccessHeaders = Record<string, string>

const PARTITION = 'persist:cloudflare-access'
const TOKEN_COOKIE = 'CF_Authorization'
const TOKEN_HEADER = 'cf-access-token'
const LOGIN_HOST_SUFFIX = '.cloudflareaccess.com'
const CHECK_TIMEOUT_MS = 5000

export class CloudflareAccess {
  private signIns = new Map<string, Promise<string>>()

  async headersFor(url: string, signal?: AbortSignal): Promise<AccessHeaders> {
    const origin = new URL(url).origin
    const stored = await this.storedToken(origin)
    const signInNeeded = await asksForSignIn(origin, stored, signal)
    signal?.throwIfAborted()
    if (!signInNeeded) return stored ? { [TOKEN_HEADER]: stored } : {}

    return { [TOKEN_HEADER]: await this.signIn(origin, signal) }
  }

  private async storedToken(origin: string): Promise<string | undefined> {
    const [cookie] = await this.session().cookies.get({ url: origin, name: TOKEN_COOKIE })
    return cookie?.value
  }

  private signIn(origin: string, signal?: AbortSignal): Promise<string> {
    let pending = this.signIns.get(origin)
    if (!pending) {
      pending = signInWindow(this.session(), origin, signal).finally(() => this.signIns.delete(origin))
      this.signIns.set(origin, pending)
    }
    return pending
  }

  private session(): Session {
    return session.fromPartition(PARTITION)
  }
}

async function asksForSignIn(origin: string, token: string | undefined, signal?: AbortSignal): Promise<boolean> {
  const timeout = AbortSignal.timeout(CHECK_TIMEOUT_MS)
  try {
    const response = await fetch(`${origin}/`, {
      redirect: 'manual',
      headers: token ? { [TOKEN_HEADER]: token } : {},
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    await response.body?.cancel()
    const location = response.headers.get('location')
    return (
      response.status >= 300 &&
      response.status < 400 &&
      location !== null &&
      new URL(location, origin).hostname.endsWith(LOGIN_HOST_SUFFIX)
    )
  } catch {
    // Cloudflare answers at once, so an origin that is unreachable or too slow is not behind Access:
    // a self-signed dev gateway fails here yet Socket.IO accepts it with ssl_verify off, and reports
    // its own errors. A wrong guess costs one attempt, since a failed connect checks again.
    return false
  }
}

function signInWindow(ses: Session, origin: string, signal?: AbortSignal): Promise<string> {
  const { hostname } = new URL(origin)

  return new Promise((resolve, reject) => {
    const window = new BrowserWindow({
      title: `Sign in to ${hostname}`,
      width: 520,
      height: 720,
      show: false,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    let token: string | undefined

    const onCookie = (_event: unknown, cookie: Cookie, _cause: string, removed: boolean): void => {
      if (removed || cookie.name !== TOKEN_COOKIE || cookie.domain?.replace(/^\./, '') !== hostname) return
      token = cookie.value
      window.close()
    }
    const onAbort = (): void => window.close()

    ses.cookies.on('changed', onCookie)
    signal?.addEventListener('abort', onAbort, { once: true })

    // A silent sign-in finishes through redirects before the first paint, so the window only
    // appears when the identity provider needs the user.
    window.once('ready-to-show', () => {
      if (token === undefined) window.show()
    })
    window.once('closed', () => {
      ses.cookies.off('changed', onCookie)
      signal?.removeEventListener('abort', onAbort)
      if (token === undefined) reject(new Error(`Sign-in to ${hostname} was cancelled`))
      else resolve(token)
    })

    // loadURL rejects when a redirect replaces the page mid-load or the window closes; the
    // 'closed' handler settles the sign-in either way.
    window.loadURL(`${origin}/`).catch(() => {})
  })
}
