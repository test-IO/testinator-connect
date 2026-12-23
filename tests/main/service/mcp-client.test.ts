import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }))

import { serializeToolResult } from '../../../src/main/service/mcp-client'

describe('serializeToolResult', () => {
  it('forwards structuredContent when the server sends it', () => {
    const structuredContent = { windows: [{ pid: 2948, window_id: 655642, z_index: 0 }] }

    const result = serializeToolResult({ content: [{ type: 'text', text: 'Found 1 window' }], structuredContent })

    expect(result).toEqual({ isError: false, content: [{ type: 'text', text: 'Found 1 window' }], structuredContent })
  })

  it('leaves structuredContent out when there is none', () => {
    expect(serializeToolResult({ isError: true, content: [] })).toEqual({ isError: true, content: [] })
  })
})
