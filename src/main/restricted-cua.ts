import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { RESTRICTED_CUA_COMMAND } from '../shared/known-integrations'

// Windows builds ship restricted-cua (cua-driver-opentas.exe, see electron-builder.yml
// extraResources), so the user installs no driver of their own. A server whose command is the
// bare name runs that copy wherever the app is installed.
export function bundledRestrictedCuaPath(): string {
  const base = app.isPackaged ? process.resourcesPath : path.join(__dirname, '../../resources')
  return path.join(base, `${RESTRICTED_CUA_COMMAND}.exe`)
}

export function isRestrictedCuaCommand(command: string): boolean {
  return command === RESTRICTED_CUA_COMMAND
}

export function resolveRestrictedCuaCommand(args: string[]): { command: string; args: string[] } {
  const exe = bundledRestrictedCuaPath()
  return { command: fs.existsSync(exe) ? exe : RESTRICTED_CUA_COMMAND, args }
}
