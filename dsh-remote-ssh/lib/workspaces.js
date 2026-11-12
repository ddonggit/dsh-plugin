import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { paths } from './config.js'
import { normalizeRemotePath } from './dirs.js'
import { userError } from './errors.js'
import { ensureDir, readJson, writeJsonAtomic } from './settings.js'
import { shellQuote } from './ssh.js'

function noticeText(machine, remoteRoot) {
  return [
    `这个工作区对应服务器 ${machine.host} 上的 ${remoteRoot}。`,
    '对话里让 AI 做的事都在那台服务器上执行，不在这台电脑上。',
    '这里显示的文件是空的，这是正常的。',
    '要换目录，直接在这个会话里说 cd 到哪个路径就行。',
    '',
  ].join('\n')
}

function titleFor(machine, remoteRoot, home) {
  const base = machine.name || machine.host
  if (home && remoteRoot === home) return `远程 · ${base}`
  return `远程 · ${base} · ${remoteRoot}`
}

/**
 * Owns the local workspace directories and the sync index used by tool routing.
 * The index is rebuilt from meta files at boot, so routing survives restarts.
 */
export function createWorkspaceService({ dataDir, registry, getRegistry, logger }) {
  const byCwd = new Map()
  const byKey = new Map()
  const byWorkspaceId = new Map()
  const pendingEnters = new Map()

  // The registry is a Cordis service that may be replaced (plugin reload) or
  // simply not be mounted yet when this plugin applies. Capture it lazily so a
  // later request always talks to the live service instead of a stale value
  // taken once at startup.
  function resolveRegistry() {
    const current = typeof getRegistry === 'function' ? getRegistry() : registry
    return current && typeof current.create === 'function' ? current : undefined
  }

  function remember(binding) {
    byCwd.set(binding.localDir, binding)
    byKey.set(`${binding.machineId}\u0000${binding.remoteRoot}`, binding)
    if (binding.workspaceId != null) byWorkspaceId.set(binding.workspaceId, binding)
  }

  function forget(binding) {
    byCwd.delete(binding.localDir)
    byKey.delete(`${binding.machineId}\u0000${binding.remoteRoot}`)
    if (binding.workspaceId != null) byWorkspaceId.delete(binding.workspaceId)
  }


  async function createRemoteWorkspace({ machine, secret, pool, home, remoteRoot, key }) {
    const root = remoteRoot
    const check = await pool.exec(machine, secret, `cd ${shellQuote(root)} 2>/dev/null && pwd -P`, { timeoutMs: 20_000 })
    if (check.code !== 0) {
      const error = new Error(`这台服务器上没有 ${root} 这个目录。`)
      error.code = 'NOT_A_DIRECTORY'
      throw error
    }
    const realRemote = check.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0] || root

    const existing = byKey.get(key) ?? byKey.get(`${machine.id}\u0000${realRemote}`)
    if (existing) return { ...existing, created: false }

    const localId = randomUUID()
    const localDir = paths.workspaceDir(dataDir, localId)
    let workspace
    let registered = false
    let active = resolveRegistry()
    try {
      await ensureDir(localDir, 0o700)
      const file = paths.notice(dataDir, localId)
      await fs.writeFile(file, noticeText(machine, realRemote), { mode: 0o644 })

      const title = titleFor(machine, realRemote, home)
      if (!active) {
        throw userError('WORKSPACE_UNAVAILABLE', 'DSH 的工作区服务还没准备好，重启一次再进这台服务器。')
      }
      try {
        workspace = await active.create(localDir, title)
      } catch (error) {
        // A stale registry object (for example one captured before a plugin
        // reload) throws here. Re-read the service once and only then report a
        // failure, so a replaced service does not need a DSH restart.
        const retry = resolveRegistry()
        if (!retry || retry === active) {
          const wrapped = userError('WORKSPACE_CREATE_FAILED', '远程工作区没建起来，重启一次 DSH 再试。')
          wrapped.detail = String(error?.message ?? error ?? '')
          wrapped.cause = error
          throw wrapped
        }
        active = retry
        workspace = await active.create(localDir, title)
      }
      registered = true
      const workspaceId = workspace.id
      const realLocal = await fs.realpath(localDir)

      const meta = {
        version: 1,
        machineId: machine.id,
        host: machine.host,
        port: machine.port,
        username: machine.username,
        remoteRoot: realRemote,
        title,
        workspaceId,
        createdAt: new Date().toISOString(),
      }

      const binding = {
        localId,
        localDir: realLocal,
        workspaceId,
        machineId: machine.id,
        host: machine.host,
        port: machine.port,
        username: machine.username,
        remoteRoot: realRemote,
        title,
      }
      await writeJsonAtomic(paths.meta(dataDir, localId), meta, 0o600)
      remember(binding)
      logger?.info?.(`[dsh-remote-ssh] workspace ${title} -> ${realRemote}`)
      return { ...binding, created: true }
    } catch (error) {
      // A failed enter must not leave an empty directory (or a registry record)
      // behind; every retry used to accumulate one more orphan workspace dir.
      if (registered && workspace) {
        try {
          await active.delete?.(workspace.id)
        } catch {
          /* the registration may already be gone */
        }
      }
      try {
        await fs.rm(localDir, { recursive: true, force: true })
      } catch {
        /* best effort */
      }
      throw error
    }
  }

  return {
    async load() {
      const root = paths.workspacesDir(dataDir)
      let entries = []
      try {
        entries = await fs.readdir(root, { withFileTypes: true })
      } catch {
        return this
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const meta = await readJson(paths.meta(dataDir, entry.name), null)
        if (!meta || meta.version !== 1 || !meta.machineId || !meta.remoteRoot) continue
        if (meta.removed === true) continue
        const localDir = paths.workspaceDir(dataDir, entry.name)
        let real = localDir
        try {
          real = await fs.realpath(localDir)
        } catch {
          continue
        }
        remember({
          localId: entry.name,
          localDir: real,
          workspaceId: meta.workspaceId ?? null,
          machineId: meta.machineId,
          host: meta.host,
          port: meta.port,
          username: meta.username,
          remoteRoot: meta.remoteRoot,
          title: meta.title ?? '',
        })
      }
      return this
    },

    resolveByCwd(cwd) {
      if (!cwd) return undefined
      return byCwd.get(cwd)
    },

    find(machineId, remoteRoot) {
      return byKey.get(`${machineId}\u0000${remoteRoot}`)
    },

    getByWorkspaceId(workspaceId) {
      return byWorkspaceId.get(workspaceId)
    },

    list(machineId) {
      const all = [...byCwd.values()]
      return machineId ? all.filter((binding) => binding.machineId === machineId) : all
    },

    async enter({ machine, secret, pool, home, remoteRoot }) {
      const root = normalizeRemotePath(remoteRoot || home || '/', home || '/')
      const key = `${machine.id}\u0000${root}`

      const existing = byKey.get(key)
      if (existing) return { ...existing, created: false }

      // Two calls can race after the lookup but before the async SSH check and
      // registry.create(). Share the first one so the sidebar never grows two
      // identical remote workspaces.
      const inflight = pendingEnters.get(key)
      if (inflight) return inflight

      const task = createRemoteWorkspace({ machine, secret, pool, home, remoteRoot: root, key })
      pendingEnters.set(key, task)
      try {
        return await task
      } finally {
        if (pendingEnters.get(key) === task) pendingEnters.delete(key)
      }
    },

    async remove(workspaceId) {
      const binding = byWorkspaceId.get(workspaceId)
      if (!binding) return false
      try {
        await registry?.delete?.(workspaceId)
      } catch {
        /* registry entry may be gone already */
      }
      try {
        const metaFile = paths.meta(dataDir, binding.localId)
        const meta = await readJson(metaFile, null)
        await writeJsonAtomic(metaFile, { ...(meta ?? {}), removed: true }, 0o600)
      } catch {
        /* keep going */
      }
      forget(binding)
      return true
    },
  }
}
