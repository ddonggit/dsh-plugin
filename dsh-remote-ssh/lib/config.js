import os from 'node:os'
import path from 'node:path'

export const PLUGIN_ID = 'dsh-remote-ssh'
export const API_PREFIX = `/plugins/${PLUGIN_ID}/api`
export const DEFAULT_PORT = 22
export const DEFAULT_TIMEOUT_MS = 120_000
export const MIN_TIMEOUT_MS = 1_000
export const MAX_TIMEOUT_MS = 600_000
export const MAX_OUTPUT_BYTES = 200 * 1024
export const MAX_KEY_BYTES = 32 * 1024
export const MAX_BODY_BYTES = 64 * 1024
export const MAX_DIR_ENTRIES = 200
export const MAX_AUDIT_BYTES = 1024 * 1024

export const DEFAULT_LOCAL_TOOL_NAMES = [
  'bash',
  'shell',
  'exec',
  'run_command',
  'read',
  'write',
  'edit',
  'glob',
  'grep',
  'apply_patch',
  'rw_exec',
]

/**
 * Data directory for this plugin. `DSH_REMOTE_SSH_DIR` wins so tests never
 * touch real data; otherwise it hangs off the Harness home.
 */
export function resolveDataDir(ctx) {
  const override = process.env.DSH_REMOTE_SSH_DIR
  if (typeof override === 'string' && override.trim()) return path.resolve(override.trim())

  let base
  const dshHomePath = ctx?.get?.('dshHomePath')
  if (dshHomePath) {
    try {
      base = typeof dshHomePath === 'function' ? dshHomePath() : dshHomePath
    } catch {
      base = undefined
    }
  }
  if (!base) base = process.env.DSH_HOME
  if (!base) base = path.join(os.homedir(), '.dsh')
  return path.join(String(base), PLUGIN_ID)
}

export const paths = {
  settings: (dir) => path.join(dir, 'settings.json'),
  knownHosts: (dir) => path.join(dir, 'known_hosts.json'),
  keysDir: (dir) => path.join(dir, 'keys'),
  keyFile: (dir, id) => path.join(dir, 'keys', `${id}.pem`),
  workspacesDir: (dir) => path.join(dir, 'workspaces'),
  workspaceDir: (dir, id) => path.join(dir, 'workspaces', id),
  meta: (dir, id) => path.join(dir, 'workspaces', id, '.dsh-remote-ssh.json'),
  notice: (dir, id) => path.join(dir, 'workspaces', id, '说明-这是远程工作区.md'),
  audit: (dir) => path.join(dir, 'audit.jsonl'),
  masterKey: (dir) => path.join(dir, 'master.key'),
  passwords: (dir) => path.join(dir, 'passwords.json'),
}

export function localToolNames(config) {
  const raw = config?.localToolNames
  if (!Array.isArray(raw)) return DEFAULT_LOCAL_TOOL_NAMES.slice()
  const names = raw.filter((name) => typeof name === 'string' && name.trim()).map((name) => name.trim())
  return names.length ? names : DEFAULT_LOCAL_TOOL_NAMES.slice()
}
