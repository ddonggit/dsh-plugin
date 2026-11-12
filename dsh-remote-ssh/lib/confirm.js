/**
 * A short, fixed rule set for commands that can destroy data, lock us out or
 * take a machine down. This is not a security boundary: it exists so a
 * non-technical user gets asked, in plain language, before an irreversible
 * command runs. Everyday maintenance (installing, restarting a service,
 * clearing a build directory) must stay quiet — the rules below only fire on
 * the destructive core of a command, not on text that merely appears in a
 * script body or a quoted argument.
 */

const HEREDOC = /([^\n]*<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2[^\n]*)\n[\s\S]*?\n\s*\3\s*(?=\n|$)/g
const SYSTEM_TOP = new Set([
  'etc', 'usr', 'var', 'boot', 'bin', 'sbin', 'lib', 'lib64', 'dev', 'proc', 'sys',
  'root', 'home', 'opt', 'srv', 'data',
])
const TOP_LEVEL = /^\/\*$/
const HOME_ROOT = /^(?:~|\$HOME)\/?\*?$/

/** Drop heredoc bodies: a script that *mentions* `rm -rf` is not a shell command. */
export function stripHeredocs(text) {
  return text.replace(HEREDOC, '$1')
}

function isDangerousTarget(raw) {
  const target = String(raw ?? '').replace(/^["']|["']$/g, '').replace(/\/+$/, '') || '/'
  if (target === '/' || target === '/*' || TOP_LEVEL.test(target)) return true
  if (HOME_ROOT.test(target)) return true
  const parts = target.split('/').filter(Boolean)
  if (parts.length === 1 && (SYSTEM_TOP.has(parts[0]) || /^vol\d+$/.test(parts[0]))) return true
  if (parts.length === 2 && parts[1] === '*' && (SYSTEM_TOP.has(parts[0]) || /^vol\d+$/.test(parts[0]))) return true
  return false
}

function dangerousRemoval(text) {
  for (const match of text.matchAll(/\brm\b([^\n;&|]*)/g)) {
    const tokens = match[1].trim().split(/\s+/).filter(Boolean)
    const flags = tokens.filter((token) => token.startsWith('-')).join(' ')
    if (!/[rR]/.test(flags) && !/--recursive/.test(flags)) continue
    const targets = tokens.filter((token) => !token.startsWith('-') && token !== '""')
    if (targets.some(isDangerousTarget)) return true
  }
  return false
}

const RULES = [
  {
    test: (text) => dangerousRemoval(text),
    reason: '会递归删掉系统目录或整块数据，删了找不回来。',
  },
  { re: /\bmkfs(\.[a-z0-9]+)?\b/, reason: '会格式化磁盘，上面的数据会全没。' },
  { re: /\bdd\b[^\n]*\bof\s*=\s*\/dev\//, reason: '会直接写磁盘，可能把系统写坏。' },
  { re: /\b(shutdown|reboot|poweroff|halt)\b/, reason: '会让服务器关机或重启，正在跑的服务会中断。' },
  { re: /\bsystemctl\s+(stop|disable|mask)\s+(ssh|sshd|networking|network|systemd-networkd|systemd-resolved)\b/, reason: '会断掉远程连接，可能再也连不上这台机器。' },
  { re: /\btruncate\s+-s\s*0\b/, reason: '会把文件清空。' },
  { re: /(^|[\s;|&])>{1,2}\s*\/(etc\/(passwd|shadow|sudoers|fstab|hosts|ssh\/)|boot\/)/, reason: '会覆盖登录或启动相关的系统文件，可能导致再也连不上。' },
  { re: /\bchmod\s+(-R\s+)?777\s+\/(\s|$)/, reason: '会把整个系统的权限放开，很不安全。' },
  { re: /\bgit\s+reset\s+--hard\b/, reason: '会丢掉没有提交的改动。' },
]

export function assessCommand(command) {
  const raw = String(command ?? '')
  if (!raw.trim()) return { risky: false, reason: '' }
  // Only heredoc bodies are dropped: they are data, not shell commands. Quotes
  // stay in place so `rm -rf "/etc"` and `bash -c "rm -rf /etc"` are still seen.
  const text = stripHeredocs(raw)
  for (const rule of RULES) {
    if (rule.test ? rule.test(text) : rule.re.test(text)) return { risky: true, reason: rule.reason }
  }
  return { risky: false, reason: '' }
}

function shorten(text, limit = 400) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

export const CONFIRM_DECLINE = '不要执行'
export const CONFIRM_ONCE = '执行'
export const confirmTrustLabel = (minutes) => `执行，这台机器 ${minutes} 分钟内不再问`
export const CONFIRM_TRUST_SESSION = '执行，本次会话不再问'

/**
 * Ask the user once, in their own language. Any failure to obtain an explicit
 * "执行" means the command does not run. Choosing a trust answer also grants a
 * short-lived window so a long task does not ask again for every command.
 */
export async function confirmRiskyCommand({ ctx, agent, command, reason, signal, trustMinutes = 30 }) {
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
          options: [
            { label: CONFIRM_DECLINE },
            { label: CONFIRM_ONCE },
            { label: confirmTrustLabel(trustMinutes) },
            { label: CONFIRM_TRUST_SESSION },
          ],
        },
      ],
    })
    const item = Array.isArray(answer?.answers)
      ? answer.answers.find((entry) => entry?.id === 'dsh-remote-ssh-confirm')
      : undefined
    const selected = Array.isArray(item?.selected) ? item.selected : []
    const choice = String(selected[0] ?? '')
    if (choice === CONFIRM_DECLINE) return { status: 'no', confirmed: false }
    if (choice === confirmTrustLabel(trustMinutes)) return { status: 'yes', confirmed: true, trust: 'machine' }
    if (choice === CONFIRM_TRUST_SESSION) return { status: 'yes', confirmed: true, trust: 'session' }
    if (choice === CONFIRM_ONCE) return { status: 'yes', confirmed: true }
    // An unknown or empty answer is a no: never run on an ambiguous reply.
    return { status: 'no', confirmed: false }
  } catch (error) {
    if (error?.code === 'ASK_ABORTED') return { status: 'no', confirmed: false }
    return { status: 'unavailable', confirmed: false }
  }
}
