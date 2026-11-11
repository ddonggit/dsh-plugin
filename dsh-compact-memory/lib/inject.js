/**
 * User-role messages injected at the next step boundary. Shapes mirror the
 * harness's own `createUserMessage` helper; the source kind is merge-extensible.
 * @module dsh-compact-memory/inject
 */

import crypto from 'node:crypto'
import { CARD_MARKER, CONTEXT_SUMMARY_MAX_CHARS, NUDGE_MARKER } from './constants.js'

/** Recursively freeze a small JSON message so the loop cannot mutate it. */
export function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const key of Object.keys(value)) deepFreeze(value[key])
  return value
}

export function boundSummary(text) {
  const oneLine = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (oneLine.length <= CONTEXT_SUMMARY_MAX_CHARS) return oneLine
  return `${oneLine.slice(0, CONTEXT_SUMMARY_MAX_CHARS - 1)}…`
}

/**
 * Build one identified user message with a producer-owned source.
 * @param {{ text: string, sourceKind: string, summary?: string, form?: string }} input
 * @returns {object}
 */
export function createUserMessage({ text, sourceKind, summary, form = 'notice' }) {
  const source = sourceKind === 'user'
    ? { kind: 'user' }
    : { kind: sourceKind, form, summary: boundSummary(summary ?? text) }
  return deepFreeze({
    id: crypto.randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: String(text) }],
    source,
  })
}

const CARD_TEXT = {
  zh: {
    lead: '上一段历史已经压缩成摘要。下面是压缩前保存的工作现场，接着它继续做就行。',
    tail: '（需要更早的细节：调用 worklog_read 读完整卡片，或用 session_query 检索原始会话。）',
    summary: '压缩交接卡',
  },
  en: {
    lead: 'History was compacted into a summary. This is the work snapshot saved before compaction — continue from it.',
    tail: '(For earlier details, call worklog_read for the full card or session_query to search the original conversation.)',
    summary: 'Compaction handoff card',
  },
}

/**
 * The post-compaction handoff message.
 * @param {{ rendered: string, sourceKind: string, language?: 'zh'|'en' }} input
 * @returns {object}
 */
export function buildCardMessage({ rendered, sourceKind, language = 'zh' }) {
  const copy = CARD_TEXT[language] ?? CARD_TEXT.zh
  const text = [CARD_MARKER, copy.lead, '', String(rendered ?? '').trim(), '', copy.tail].join('\n')
  return createUserMessage({ text, sourceKind, summary: copy.summary })
}

/**
 * A one-shot pressure reminder.
 * @param {{ pressurePercent?: number, sourceKind: string, language?: 'zh'|'en' }} input
 * @returns {object}
 */
export function buildNudgeMessage({ pressurePercent, sourceKind, language = 'zh' }) {
  const pct = Number.isFinite(pressurePercent) ? `${Math.round(pressurePercent)}%` : null
  if (language === 'en') {
    const used = pct ?? 'high'
    const text = [
      NUDGE_MARKER,
      `Context is about ${used} full. If a stage just finished, have the AI update the handoff card (goal, decisions, pitfalls, next steps); otherwise keep going — DSH will compact on its own when needed.`,
    ].join('\n')
    return createUserMessage({ text, sourceKind, summary: pct ? `Context at ${pct}` : 'Context is filling up' })
  }
  const used = pct ?? '较高'
  const text = [
    NUDGE_MARKER,
    `上下文已用约 ${used}。刚做完一个阶段的话，可以让 AI 更新交接卡（目标、决定、坑、下一步）；还在任务中间就继续，DSH 会在需要时自己压缩。`,
  ].join('\n')
  return createUserMessage({ text, sourceKind, summary: pct ? `上下文已用约 ${pct}` : '上下文快满了' })
}

/**
 * Whether a committed user message after `fromSeq` already carries `marker`.
 * @param {readonly object[]} events
 * @param {number} fromSeq
 * @param {string} [marker]
 * @returns {boolean}
 */
export function hasMarkerInEvents(events, fromSeq, marker = CARD_MARKER) {
  if (!Array.isArray(events)) return false
  for (const event of events) {
    if (!event || event.type !== 'user/message') continue
    if (Number.isInteger(fromSeq) && Number.isInteger(event.seq) && event.seq <= fromSeq) continue
    const content = event.data?.content ?? event.data?.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type === 'text' && typeof block.text === 'string' && block.text.includes(marker)) return true
    }
  }
  return false
}
