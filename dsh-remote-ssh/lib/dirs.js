import path from 'node:path'
import { MAX_DIR_ENTRIES } from './config.js'
import { shellQuote } from './ssh.js'

/** Resolve `~`, relative paths and `.`/`..` against the login home. */
export function normalizeRemotePath(raw, home = '/') {
  const base = home && home.startsWith('/') ? home : '/'
  let value = String(raw ?? '').trim()
  if (!value) return base
  if (value === '~') value = base
  else if (value.startsWith('~/')) value = path.posix.join(base, value.slice(2))
  else if (!value.startsWith('/')) value = path.posix.join(base, value)
  value = path.posix.normalize(value)
  if (value.length > 1) value = value.replace(/\/+$/, '')
  return value || '/'
}

/** List only directories; `..` is synthesized by the UI, never trusted from output. */
export async function listDirectories(pool, machine, secret, target) {
  const result = await pool.exec(machine, secret, `ls -1pA ${shellQuote(target)}`, { timeoutMs: 20_000 })
  if (result.code !== 0) {
    const message = String(result.stderr || '').trim()
    if (/permission denied/i.test(message)) {
      const error = new Error('这个目录打不开（没权限）。')
      error.code = 'PERMISSION_DENIED'
      throw error
    }
    const error = new Error('这个目录打不开。')
    error.code = 'NOT_A_DIRECTORY'
    throw error
  }
  const entries = []
  let truncated = false
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line.endsWith('/')) continue
    const name = line.slice(0, -1)
    if (!name || name === '.' || name === '..') continue
    if (entries.length >= MAX_DIR_ENTRIES) {
      truncated = true
      break
    }
    entries.push(name)
  }
  entries.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  return { path: target, entries, truncated }
}
