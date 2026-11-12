import { createAudit } from './audit.js'
import { resolveDataDir } from './config.js'
import { createHostKeyStore } from './hostkey.js'
import { registerPrompt } from './prompt.js'
import { registerRoutes } from './routes.js'
import { createPasswordStore } from './passwords.js'
import { createMachineStore, ensureDir } from './settings.js'
import { createPool } from './ssh.js'
import { registerTools } from './tools.js'
import { createWorkspaceService } from './workspaces.js'

export const name = 'dsh-remote-ssh'
export const inject = ['webServer', 'tools']

/**
 * Host half: machine settings, the SSH pool, per-host remote workspaces, the
 * `remote_exec` tool, the local-tool guard, HTTP API and the browser panel.
 */
export async function apply(ctx, rawConfig = {}) {
  const logger = ctx.logger ?? console
  const config = { ...rawConfig }
  const dataDir = resolveDataDir(ctx)
  await ensureDir(dataDir, 0o700)

  const store = createMachineStore(dataDir)
  await store.load()

  const hostkey = await createHostKeyStore(dataDir).load()
  const audit = createAudit(dataDir)
  const secrets = new Map()
  const passwords = createPasswordStore(dataDir)
  try {
    await passwords.load()
    for (const machine of store.list()) {
      if (machine.auth !== 'password' || machine.rememberPassword !== true) continue
      try {
        const password = await passwords.get(machine.id)
        if (password) secrets.set(machine.id, { password })
      } catch (error) {
        logger?.warn?.(`[dsh-remote-ssh] 无法读取已保存密码 ${machine.id}: ${error?.code ?? 'UNKNOWN'}`)
      }
    }
  } catch (error) {
    logger?.warn?.(`[dsh-remote-ssh] 密码存储不可用: ${error?.code ?? 'UNKNOWN'}`)
  }
  const pool = createPool({ dataDir, hostkey, logger })

  const registry = ctx.get('workspaceRegistry')
  if (!registry) logger?.warn?.('[dsh-remote-ssh] workspaceRegistry 暂时不可用，等待 DSH 补齐后再建远程工作区')

  const workspaces = await createWorkspaceService({
    dataDir,
    registry,
    // Resolve per call: the service can be mounted late or replaced when a
    // plugin reloads, and a value captured once at apply time goes stale.
    getRegistry: () => ctx.get('workspaceRegistry'),
    logger,
  }).load()

  const routes = registerRoutes(ctx, { dataDir, store, secrets, passwords, pool, workspaces, hostkey, audit, config })
  const tools = registerTools(ctx, { workspaces, store, secrets, pool, audit, config })
  const disposePrompt = registerPrompt(ctx, workspaces, store)

  ctx.effect(() => () => {
    try {
      disposePrompt?.()
    } catch {
      /* ignore */
    }
    tools.dispose()
    routes.dispose()
    pool.disposeAll()
    // TOFU entries are persisted on a zero-delay timer; flush explicitly so a
    // quick restart cannot lose a key the user has just trusted.
    void hostkey.flush().catch(() => {})
  })

  logger?.info?.(`[dsh-remote-ssh] ready: ${store.list().length} server(s), ${workspaces.list().length} remote workspace(s), data ${dataDir}`)
}
