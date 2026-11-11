/**
 * `/handoff` command: show or rebuild the current card for the calling agent.
 * @module dsh-compact-memory/command
 */

import { COMMAND_ID } from './constants.js'
import { isCardEmpty, renderMarkdown } from './card.js'

/**
 * @param {object} ctx
 * @param {object} deps
 */
export function registerCommand(ctx, deps) {
  if (typeof ctx?.commands?.register !== 'function') return
  try {
    ctx.commands.register({
      definitionId: COMMAND_ID,
      name: 'handoff',
      description: '查看本会话的交接卡（加 refresh 可立即重建）',
      input: { hint: '[refresh]' },
      async handler({ agent, rawInput }) {
        const session = agent?.session
        if (!session?.id) return { kind: 'error', text: '当前没有可用的 agent 会话。' }
        const input = String(rawInput ?? '').trim().toLowerCase()
        const refresh = input === 'refresh' || input === '重建'
        const state = await deps.refreshCard(session, { force: refresh })
        if (isCardEmpty(state.card)) {
          const status = await deps.status(session, agent)
          return {
            kind: 'success',
            text: `交接卡还没有内容。聊过几轮后会自动生成；想立刻从当前对话重建，输入 /handoff refresh。\n\n${status}`,
          }
        }
        const rendered = renderMarkdown(state.card, { language: deps.config.language })
        return {
          kind: 'success',
          text: `${rendered}\n\n文件：${deps.store.markdownPathFor(session.id)}`,
        }
      },
    })
  } catch (error) {
    deps.log?.('warn', `注册 /handoff 失败：${error?.message ?? error}`)
  }
}
