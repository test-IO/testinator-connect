import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const resources = mkdtempSync(join(tmpdir(), 'connect-resources-'))
vi.mock('electron', () => ({ app: { isPackaged: true, getPath: () => resources } }))
Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true })

import { resolveCommand } from '../../src/main/uv'

describe('restricted-cua command', () => {
  it('keeps the bare name when the app ships no copy', () => {
    expect(resolveCommand('cua-driver-opentas', ['mcp'])).toEqual({ command: 'cua-driver-opentas', args: ['mcp'] })
  })

  it('runs the bundled exe when the app ships one', () => {
    const exe = join(resources, 'cua-driver-opentas.exe')
    writeFileSync(exe, '')

    expect(resolveCommand('cua-driver-opentas', ['mcp'])).toEqual({ command: exe, args: ['mcp'] })
  })
})
