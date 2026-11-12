import path from 'node:path'
import { DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS, MIN_TIMEOUT_MS, localToolNames } from './config.js'
import { assessCommand, confirmRiskyCommand } from './confirm.js'
import { createTrustStore } from './trust.js'
import { userError } from './errors.js'
import { shellQuote } from './ssh.js'

const TEXT_OUTPUT = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render(_args, value) {
    return [{ type: 'text', text: String(value?.text ?? '') }]
  },
}

const PARAMETERS = {
  type: 'object',
  properties: {
    command: { type: 'string', description: '要在这台服务器上执行的 shell 命令。' },
    cwd: { type: 'string', description: '在哪个目录执行；默认是这个远程工作区的目录。' },
    timeoutMs: {
      type: 'integer',
      minimum: MIN_TIMEOUT_MS,
      maximum: MAX_TIMEOUT_MS,
      description: '超时毫秒数，默认 120000。',
    },
    confirm: {
      type: 'boolean',
      description: '仅在用户已经在对话里明确同意执行一条破坏性命令时设为 true。',
    },
  },
  required: ['command'],
  additionalProperties: false,
}

function resolveCwd(raw, root) {
  const value = String(raw ?? '').trim()
  if (!value) return root
  if (value.startsWith('/')) return path.posix.normalize(value)
  return path.posix.join(root, value)
}

function clampTimeout(value) {
  const number = Number(value ?? DEFAULT_TIMEOUT_MS)
  if (!Number.isFinite(number)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(number)))
}

export function registerTools(ctx, { workspaces, store, secrets, pool, audit, config }) {
  const disposers = []
  const requestedMinutes = Number(config?.confirmTrustMinutes)
  const trustMinutes = Number.isFinite(requestedMinutes) && requestedMinutes > 0 ? requestedMinutes : 30
  const trust = createTrustStore({ minutes: trustMinutes })

  disposers.push(
    ctx.tools.register(
      {
        name: 'remote_exec',
        description:
          '在远程工作区对应的服务器上执行 shell 命令；只有远程工作区会话可用。读文件用 cat/head/tail，列目录用 ls，改文件用 sed/tee。',
        parameters: PARAMETERS,
        output: TEXT_OUTPUT,
        async execute(args, exec) {
          const cwd = exec?.agent?.session?.header?.cwd
          const binding = workspaces.resolveByCwd(cwd)
          if (!binding) throw userError('NOT_REMOTE', '这个会话不是远程工作区，不能用远程工具。')

          const machine = store.get(binding.machineId)
          if (!machine) throw userError('MACHINE_MISSING', '这台服务器已经从面板里删掉了，回面板重新添加。')

          const storedSecret = secrets.get(machine.id)
          if (machine.auth === 'password' && !storedSecret?.password) {
            throw userError('NEED_PASSWORD', '这台服务器需要先连接一次，回到左侧栏「远程」面板点「连接」。')
          }
          // Key/agent machines can reconnect after a DSH restart without an
          // interactive step; only password machines need a live secret.
          const secret = storedSecret ?? {}

          const command = String(args?.command ?? '')
          if (!command.trim()) throw userError('EMPTY_COMMAND', '命令是空的。')
          if (command.length > 32_000) throw userError('COMMAND_TOO_LONG', '命令太长了，拆成几条。')

          const risk = assessCommand(command)
          const trusted = risk.risky && config.requireConfirm !== false && trust.covers(machine.id, exec.agent)
          let confirmed = false
          if (risk.risky && config.requireConfirm !== false) {
            if (args?.confirm === true) {
              confirmed = true
            } else if (!trusted) {
              const decision = await confirmRiskyCommand({
                ctx,
                agent: exec.agent,
                command,
                reason: risk.reason,
                signal: exec.signal,
                trustMinutes,
              })
              if (decision.status === 'no') {
                return { text: '用户没有确认这条命令，没有执行。换一种不破坏的做法，或者先问清楚。' }
              }
              if (decision.status === 'unavailable') {
                return { text: '没能向用户确认这条命令，所以没有执行。先用一句话问用户要不要做，得到明确同意后再调用，并带上 confirm: true。' }
              }
              if (decision.trust === 'machine') trust.trustMachine(machine.id)
              if (decision.trust === 'session') trust.trustSession(exec.agent)
              confirmed = true
            }
          }

          const targetCwd = resolveCwd(args?.cwd, binding.remoteRoot)
          const full = targetCwd === '/' ? `cd / && ${command}` : `cd ${shellQuote(targetCwd)} && ${command}`
          const timeoutMs = clampTimeout(args?.timeoutMs)
          const startedAt = Date.now()

          let result
          try {
            result = await pool.exec(machine, secret, full, { timeoutMs, signal: exec.signal })
          } catch (error) {
            audit.record({
              action: 'remote_exec',
              machineId: machine.id,
              host: machine.host,
              outcome: 'error',
              code: error?.code ?? 'UNKNOWN',
              durationMs: Date.now() - startedAt,
              risky: risk.risky,
              commandHash: audit.commandHash?.(command),
            })
            throw error
          }

          let text = `${result.stdout}${result.stderr}`
          if (text && !text.endsWith('\n')) text += '\n'
          text += `[exit code: ${result.code ?? 'unknown'}]\n`
          if (result.truncated) text += '[输出已截断]\n'
          if (result.timedOut) {
            text += `[命令超过 ${Math.round(timeoutMs / 1000)} 秒，已经停止。如果是在看日志，改成 tail -n 100 这种一次性命令。]\n`
          }
          if (result.code !== 0 && /permission denied/i.test(result.stderr)) {
            text += '[这台服务器当前用户没有权限，可能是 root 才能做。]\n'
          }

          audit.record({
            action: 'remote_exec',
            machineId: machine.id,
            host: machine.host,
            outcome: 'ok',
            code: result.code,
            durationMs: Date.now() - startedAt,
            truncated: result.truncated,
            timedOut: result.timedOut,
            risky: risk.risky,
            confirmed,
            trusted,
            commandHash: audit.commandHash?.(command),
          })

          return { text }
        },
      },
      {
        when: (context) => Boolean(workspaces.resolveByCwd(context?.agent?.session?.header?.cwd)),
      },
    ),
  )

  // Any local shell/file tool in a remote workspace would run on the DSH host,
  // not on the server. Refuse by name so the model cannot answer with the wrong machine.
  const localNames = localToolNames(config)
  if (typeof ctx.tools.guard === 'function') {
    disposers.push(
      ctx.tools.guard((exec) => {
        const cwd = exec?.agent?.session?.header?.cwd
        if (!cwd || !workspaces.resolveByCwd(cwd)) return undefined
        if (!localNames.includes(exec.name)) return undefined
        return '这个会话是远程工作区，本机工具不能用；请用 remote_exec。'
      }),
    )
  }

  return {
    dispose() {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* already removed */
        }
      }
    },
  }
}
