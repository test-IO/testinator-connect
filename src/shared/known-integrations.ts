import type { ServerConfig } from './ipc-types'

export interface KnownIntegration {
  id: string
  label: string
  description: string
  defaultServerName: string
  conf: ServerConfig
}

// The restricted-cua driver's command. Windows builds bundle the exe, and resolveCommand maps this
// bare name to that copy (src/main/restricted-cua.ts).
export const RESTRICTED_CUA_COMMAND = 'cua-driver-opentas'

// Pre-filled launch configs for the MCP servers the platform recognizes.
// The platform identifies a driver by server name alone: a registered
// server named exactly "windows_mcp" or "restricted_cua" counts as that
// driver. `defaultServerName` sets that identity. McpServersPage locks the
// name field once it matches one of these ids, so the name can't drift
// away from what the platform looks for.
//
// Every entry is Windows-only, so the catalog is only offered when
// process.platform === 'win32'.
//
// `stateful: true` on every entry: a desktop driver has to keep talking to
// the same process across tool calls. Otherwise every call would respawn the
// server and lose the app it was driving.
export const KNOWN_INTEGRATIONS: KnownIntegration[] = [
  {
    id: 'windows_mcp',
    label: 'Windows MCP',
    description: 'UI-tree automation for Windows desktop applications.',
    defaultServerName: 'windows_mcp',
    conf: {
      type: 'stdio',
      // The pinned version the user guide documents: @latest would look for a release on every start.
      command: 'uvx',
      args: ['windows-mcp@0.8.5', 'serve'],
      stateful: true,
    },
  },
  {
    id: 'restricted_cua',
    label: 'restricted-cua',
    description: 'Locked-down Windows driver that acts only on the apps built into it. Ships with this app.',
    defaultServerName: 'restricted_cua',
    conf: {
      type: 'stdio',
      command: RESTRICTED_CUA_COMMAND,
      args: ['mcp'],
      stateful: true,
    },
  },
]
