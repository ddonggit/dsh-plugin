/**
 * Per-session system prompt. Only injected inside a remote workspace, and it
 * exists to stop the model from answering server questions with local tools.
 */
export function registerPrompt(ctx, workspaces, store) {
  const systemPrompt = ctx.get('systemPrompt')
  if (!systemPrompt || typeof systemPrompt.section !== 'function') {
    ctx.logger?.warn?.('[dsh-remote-ssh] systemPrompt 不可用，跳过提示注入')
    return () => {}
  }

  return systemPrompt.section({
    name: 'dsh-remote-ssh',
    order: 88,
    text: (promptContext) => {
      const cwd = promptContext?.agent?.session?.header?.cwd
      const binding = workspaces.resolveByCwd(cwd)
      if (!binding) return ''
      const live = store?.get?.(binding.machineId)
      const host = live?.host ?? binding.host
      const port = live?.port ?? binding.port
      const username = live?.username ?? binding.username
      return [
        '## Remote workspace',
        `This session is bound to the server ${username}@${host}:${port}, remote root ${binding.remoteRoot}.`,
        'The local directory of this session is empty and is NOT the server. Local file tools and any local shell tool run on the DSH host, a different machine. Never use them to answer questions about the server, and never run local commands as a substitute.',
        'Do everything on the server through remote_exec: reading files (cat / head / tail), listing (ls), searching (grep), editing (sed / tee), services (systemctl / docker).',
        'Never use follow or streaming forms (tail -f, journalctl -f, watch, top, docker logs -f); they hang until the timeout. Use one-shot forms: tail -n 50, journalctl -n 50 --no-pager.',
        'Check the exit code in the tool result before claiming success. If output was truncated, say so and offer a narrower command.',
        'If a command times out, say it was stopped and offer a smaller one. If it fails with Permission denied, say the server needs a higher-privilege user (usually root) and give the exact command; do not guess passwords or retry with sudo -S.',
        'Destructive commands (rm -rf, mkfs, systemctl stop, overwriting /etc, ...) show the user a confirmation dialog automatically. Do not try to bypass it, and do not re-ask the same question yourself.',
        'If the user asks about a different server or about this computer, tell them to open that server\'s remote workspace instead.',
        'The user is not technical: explain in plain Chinese what you are about to change before changing it.',
      ].join('\n')
    },
  })
}
