/**
 * A short, fixed rule set for commands that can destroy data or take a service
 * down. This is not a security boundary: it exists so a non-technical user gets
 * asked once, in plain language, before an irreversible command runs.
 */
export const RISKY_RULES = [
  { re: /\brm\s+(-[A-Za-z]*[rf]|--recursive|--force)/, reason: '会删掉文件或目录，删了找不回来。' },
  { re: /\bmkfs(\.|\s)/, reason: '会格式化磁盘，上面的数据会全没。' },
  { re: /\bdd\s+[^\n]*\bof=\/dev\//, reason: '会直接写磁盘，可能把系统写坏。' },
  { re: /\b(shutdown|reboot|poweroff|halt)\b/, reason: '会让服务器关机或重启，正在跑的服务会中断。' },
  { re: /\bsystemctl\s+(stop|disable|mask)\b/, reason: '会停掉一个服务，网站可能就打不开了。' },
  { re: /\b(service\s+\S+\s+stop)\b/, reason: '会停掉一个服务，网站可能就打不开了。' },
  { re: /\btruncate\s+-s\s*0\b/, reason: '会把文件清空。' },
  { re: /(^|\s)>\s*\/(etc|boot|usr|var\/lib)\//, reason: '会覆盖系统文件，可能导致服务器起不来。' },
  { re: /\bchmod\s+-R\s+777\s+\//, reason: '会把整个系统的权限放开，很不安全。' },
  { re: /\bgit\s+reset\s+--hard\b/, reason: '会丢掉没有提交的改动。' },
]

export function assessCommand(command) {
  const text = String(command ?? '')
  for (const rule of RISKY_RULES) {
    if (rule.re.test(text)) return { risky: true, reason: rule.reason }
  }
  return { risky: false, reason: '' }
}

function shorten(text, limit = 400) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

/**
 * Ask the user once, in their own language. Any failure to obtain an explicit
 * "执行" means the command does not run.
 */
export async function confirmRiskyCommand({ ctx, agent, command, reason, signal }) {
  const service = ctx.get('userQuestions')
  if (!service || typeof service.ask !== 'function' || !agent) {
    return { status: 'unavailable', confirmed: false }
  }

  const timeout = AbortSignal.timeout(30_000)
  const merged = signal ? AbortSignal.any([signal, timeout]) : timeout

  try {
    const answer = await service.ask({
      agent,
      signal: merged,
      questions: [
        {
          id: 'dsh-remote-ssh-confirm',
          header: '确认',
          question: `AI 想在这台服务器上执行一条会改动东西的命令。\n${shorten(command)}\n${reason}`,
          options: [{ label: '不要执行' }, { label: '执行' }],
        },
      ],
    })
    const item = Array.isArray(answer?.answers)
      ? answer.answers.find((entry) => entry?.id === 'dsh-remote-ssh-confirm')
      : undefined
    const selected = Array.isArray(item?.selected) ? item.selected : []
    if (selected.includes('执行')) return { status: 'yes', confirmed: true }
    return { status: 'no', confirmed: false }
  } catch (error) {
    if (error?.code === 'ASK_ABORTED') return { status: 'no', confirmed: false }
    return { status: 'unavailable', confirmed: false }
  }
}
