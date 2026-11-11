import test from 'node:test'
import assert from 'node:assert/strict'

import { buildCardMessage, buildNudgeMessage } from '../lib/inject.js'

test('injected messages follow the configured language', () => {
  const zh = buildCardMessage({ rendered: '# 卡', sourceKind: 'compact-memory', language: 'zh' })
  assert.equal(zh.source.kind, 'compact-memory')
  assert.equal(zh.source.summary, '压缩交接卡')
  assert.match(zh.content[0].text, /压缩成摘要/)

  const en = buildCardMessage({ rendered: 'card', sourceKind: 'compact-memory', language: 'en' })
  assert.equal(en.source.summary, 'Compaction handoff card')
  assert.match(en.content[0].text, /compacted/i)
})

test('the pressure reminder speaks to the user, not in tool names', () => {
  const nudge = buildNudgeMessage({
    pressurePercent: 57.2,
    sourceKind: 'compact-memory',
    language: 'zh',
  })
  assert.equal(nudge.source.summary, '上下文已用约 57%')
  assert.match(nudge.content[0].text, /上下文已用约 57%/)
  assert.doesNotMatch(nudge.content[0].text, /worklog_write/)
})
