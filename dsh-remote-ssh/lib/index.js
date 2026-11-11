import { createAudit } from './audit.js'
import { resolveDataDir } from './config.js'
import { createHostKeyStore } from './hostkey.js'
import { registerPrompt } from './prompt.js'
import { registerRoutes } from './routes.js'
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
  const pool = createPool({ dataDir, hostkey, logger })

  const registry = ctx.get('workspaceRegistry')
  if (!registry) logger?.warn?.('[dsh-remote-ssh] workspaceRegistry 不可用，远程工作区无法创建')

  const workspaces = await createWorkspaceService({ dataDir, registry, logger }).load()

  const routes = registerRoutes(ctx, { dataDir, store, secrets, pool, workspaces, hostkey, audit, config })
  const tools = registerTools(ctx, { workspaces, store, secrets, pool, audit, config })
  const disposePrompt = registerPrompt(ctx, workspaces)

  ctx.effect(() => () => {
    try {
      disposePrompt?.()
    } catch {
      /* ignore */
    }
    tools.dispose()
    routes.dispose()
    pool.disposeAll()
  })

  logger?.info?.(`[dsh-remote-ssh] ready: ${store.list().length} server(s), ${workspaces.list().length} remote workspace(s), data ${dataDir}`)
}
