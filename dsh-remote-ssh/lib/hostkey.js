import { createHash } from 'node:crypto'
import { paths } from './config.js'
import { ensureDir, readJson, writeJsonAtomic } from './settings.js'

export function fingerprint(key) {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`
}

function entryKey(host, port) {
  return `${host}:${port}`
}

/**
 * Trust on first use: record the first key we see, accept the same one later,
 * block anything else until the user explicitly trusts it again.
 */
export function createHostKeyStore(dataDir) {
  const file = paths.knownHosts(dataDir)
  let entries = {}
  let saveTimer = null

  async function persist() {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    await ensureDir(dataDir, 0o700)
    await writeJsonAtomic(file, { version: 1, hosts: entries }, 0o600)
  }

  function scheduleSave() {
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      persist().catch(() => {})
    }, 0)
    saveTimer.unref?.()
  }

  const store = {
    async load() {
      const raw = await readJson(file, null)
      entries = raw && typeof raw.hosts === 'object' && raw.hosts ? raw.hosts : {}
      return store
    },
    get(host, port) {
      return entries[entryKey(host, port)]
    },
    verify(host, port, key) {
      const id = entryKey(host, port)
      const next = fingerprint(key)
      const previous = entries[id]
      if (!previous) {
        entries[id] = { fingerprint: next, firstSeenAt: new Date().toISOString() }
        scheduleSave()
        return { state: 'new', fingerprint: next }
      }
      if (previous.fingerprint === next) return { state: 'ok', fingerprint: next }
      return { state: 'mismatch', fingerprint: next, previous: previous.fingerprint }
    },
    trust(host, port, key) {
      const id = entryKey(host, port)
      entries[id] = {
        fingerprint: fingerprint(key),
        firstSeenAt: entries[id]?.firstSeenAt ?? new Date().toISOString(),
        trustedAt: new Date().toISOString(),
      }
      scheduleSave()
      return entries[id]
    },
    forget(host, port) {
      delete entries[entryKey(host, port)]
      scheduleSave()
    },
    flush() {
      return persist()
    },
  }

  return store
}
