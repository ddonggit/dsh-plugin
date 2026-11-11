import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { MAX_AUDIT_BYTES, paths } from './config.js'
import { ensureDir } from './settings.js'

/** Append-only, secret-free operation log. Command text never lands here. */
export function createAudit(dataDir) {
  const file = paths.audit(dataDir)
  let queue = Promise.resolve()

  function commandHash(command) {
    return createHash('sha256').update(String(command ?? '')).digest('hex').slice(0, 8)
  }

  return {
    commandHash,
    record(entry) {
      const line = JSON.stringify({ at: new Date().toISOString(), ...entry })
      queue = queue
        .then(async () => {
          await ensureDir(dataDir, 0o700)
          try {
            const stat = await fs.stat(file)
            if (stat.size > MAX_AUDIT_BYTES) await fs.rename(file, `${file}.1`)
          } catch {
            /* no file yet */
          }
          await fs.appendFile(file, `${line}\n`, { mode: 0o600 })
          try {
            await fs.chmod(file, 0o600)
          } catch {
            /* best effort */
          }
        })
        .catch(() => {})
      return queue
    },
    async recent(limit = 50) {
      try {
        const text = await fs.readFile(file, 'utf8')
        const lines = text.trim().split('\n').filter(Boolean)
        return lines.slice(-Math.max(1, Math.min(500, limit))).map((line) => {
          try {
            return JSON.parse(line)
          } catch {
            return { raw: line }
          }
        })
      } catch {
        return []
      }
    },
  }
}
