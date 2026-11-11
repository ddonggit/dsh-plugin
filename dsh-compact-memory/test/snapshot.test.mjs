import test from 'node:test'
import assert from 'node:assert/strict'

import { buildSnapshot } from '../lib/snapshot.js'
import { assistantMessage, sampleSessionEvents, toolResult, userMessage } from './helpers/fixtures.mjs'

test('buildSnapshot extracts goal, todos, decisions, constraints, files, and pitfalls', () => {
  const snapshot = buildSnapshot({ session: { id: 's1' }, events: sampleSessionEvents(), now: 123 })

  assert.match(snapshot.sections.goal, /自动压缩 dsh 会话记录/)
  assert.ok(snapshot.sections.done.includes('读 dsh 压缩源码'))
  assert.ok(snapshot.sections.next.some((item) => item.includes('写测试')))
  assert.ok(snapshot.sections.decisions.some((item) => item.includes('决定')))
  assert.deepEqual(snapshot.sections.constraints, [])
  assert.ok(snapshot.sections.files.includes('/tmp/plugin/lib/index.js'))
  assert.ok(snapshot.sections.pitfalls.some((item) => item.includes('ENOENT')))
  assert.equal(snapshot.source, 'snapshot')
})

test('buildSnapshot handles an empty log without throwing', () => {
  const snapshot = buildSnapshot({ session: { id: 's1' }, events: [], now: 1 })
  assert.equal(snapshot.sections.goal, '')
  assert.deepEqual(snapshot.sections.done, [])
  assert.deepEqual(snapshot.sections.files, [])
})

test('buildSnapshot picks the latest todo snapshot', () => {
  const events = sampleSessionEvents()
  events.push({
    type: 'todo/write',
    seq: 5,
    data: {
      todos: [
        { content: '旧任务', status: 'pending' },
        { content: '新任务', status: 'completed' },
      ],
    },
  })
  const snapshot = buildSnapshot({ session: { id: 's1' }, events, now: 1 })
  assert.ok(snapshot.sections.done.includes('新任务'))
  assert.ok(snapshot.sections.next.includes('旧任务'))
  assert.ok(!snapshot.sections.next.some((item) => item.includes('写测试')))
  assert.ok(!snapshot.sections.done.includes('读 dsh 压缩源码'))
})

test('buildSnapshot turns shell commands into clean path tokens', () => {
  const events = [
    userMessage(0, '查状态'),
    assistantMessage(1, '查状态', {
      toolCall: {
        name: 'bash',
        arguments: {
          command:
            "cd /opt/dsh-plugins/dsh-compact-memory && npm test 2>&1 | tail -20; cat '/tmp/dsh-compact-memory-restart.log' >/dev/null; grep -rn x lib/*.js",
        },
      },
    }),
  ]
  const files = buildSnapshot({ session: { id: 's1' }, events, now: 1 }).sections.files
  assert.deepEqual(files, ['/opt/dsh-plugins/dsh-compact-memory', '/tmp/dsh-compact-memory-restart.log'])
  assert.ok(!files.some((item) => item.includes('npm test') || item.includes(';')))
})

test('buildSnapshot keeps explicit file paths ahead of command paths', () => {
  const events = [
    assistantMessage(1, '读文件', {
      toolCall: { name: 'read', arguments: { file_path: '/opt/app/src/index.js' } },
    }),
    assistantMessage(2, '搜索', {
      toolCall: { name: 'grep', arguments: { pattern: 'token', path: '.' } },
    }),
  ]
  for (let index = 0; index < 8; index += 1) {
    events.push(
      assistantMessage(3 + index, '跑脚本', {
        toolCall: { name: 'bash', arguments: { command: `node /opt/app/logs/run-${index}.js` } },
      }),
    )
  }
  const files = buildSnapshot({ session: { id: 's1' }, events, now: 1 }).sections.files
  assert.equal(files[0], '/opt/app/src/index.js')
  assert.ok(files.includes('/opt/app/logs/run-7.js'))
  assert.ok(!files.includes('.'))
  assert.equal(files.length, 8)
})

function noticeMessage(seq, text, kind) {
  return {
    type: 'user/message',
    seq,
    time: 1_700_000_000_000 + seq,
    data: {
      id: `n${seq}`,
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind, form: 'notice', summary: kind },
    },
  }
}

test('buildSnapshot only trusts real user messages, not plugin notices', () => {
  const events = [
    userMessage(0, '做一个自动压缩插件'),
    noticeMessage(1, '这个目标比较开放。开始前先用一句话写下……', '方向核对'),
    noticeMessage(2, '约束：必须只改 README，不要动其他文件', 'runtime-context'),
    noticeMessage(3, '用户看不到你的工具调用，请先汇报进展', '进度提醒'),
    userMessage(4, '继续修登录'),
  ]
  const snapshot = buildSnapshot({ session: { id: 's1' }, events, now: 1 })

  assert.match(snapshot.sections.goal, /做一个自动压缩插件/)
  assert.match(snapshot.sections.goal, /继续修登录/)
  assert.doesNotMatch(snapshot.sections.goal, /目标比较开放|运行时上下文|工具调用/)
  assert.deepEqual(snapshot.sections.constraints, [])
})

test('buildSnapshot ignores its own injected card and agent-policy tool errors', () => {
  const events = [
    userMessage(0, '继续'),
    noticeMessage(1, '【工作交接卡·自动】上一轮的旧卡片', 'user'),
    toolResult(2, 'Error: 先别继续动手：请先调用 report_progress', { isError: true }),
    toolResult(3, 'Error: ENOENT no such file or directory', { isError: true }),
  ]
  const snapshot = buildSnapshot({ session: { id: 's1' }, events, now: 1 })

  assert.equal(snapshot.sections.goal, '继续')
  assert.ok(snapshot.sections.pitfalls.some((item) => item.includes('ENOENT')))
  assert.ok(!snapshot.sections.pitfalls.some((item) => item.includes('report_progress')))
})
