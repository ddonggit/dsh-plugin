import assert from 'node:assert/strict'
import test from 'node:test'
import { registerTools } from '../lib/tools.js'

const BINDING = {
  localId: 'l1',
  localDir: '/tmp/dsh-remote-ssh-ws',
  workspaceId: 'w1',
  machineId: 'm1',
  host: 'h.example.com',
  port: 22,
  username: 'root',
  remoteRoot: '/var/www',
  title: '远程 · 示例',
}

const MACHINE = { id: 'm1', host: 'h.example.com', port: 22, username: 'root', auth: 'password', name: '示例' }

function setup({ exec, secret = { password: 'p' }, machine = MACHINE, answer = '执行', config = { requireConfirm: true } } = {}) {
  const registered = []
  const guards = []
  const audits = []
  const ctx = {
    logger: console,
    get(name) {
      if (name !== 'userQuestions') return undefined
      return {
        async ask() {
          return { answers: [{ id: 'dsh-remote-ssh-confirm', selected: [typeof answer === 'function' ? answer() : answer] }] }
        },
      }
    },
    tools: {
      register(definition, options) {
        registered.push({ definition, options })
        return () => {}
      },
      guard(fn) {
        guards.push(fn)
        return () => {}
      },
    },
  }
  const secrets = new Map()
  if (secret) secrets.set('m1', secret)
  const tools = registerTools(ctx, {
    workspaces: { resolveByCwd: (cwd) => (cwd === BINDING.localDir ? BINDING : undefined) },
    store: { get: (id) => (id === 'm1' ? machine : undefined) },
    secrets,
    pool: { exec: exec ?? (async () => ({ stdout: 'ok\n', stderr: '', code: 0, truncated: false, timedOut: false })) },
    audit: { record: (entry) => audits.push(entry), commandHash: () => 'command-hash' },
    config,
  })
  // One live agent per session: the real runtime keeps the same object for
  // every tool call of a conversation, which is what session trust keys on.
  const agent = { session: { id: 's1', header: { cwd: BINDING.localDir } } }
  const call = (args) => registered[0].definition.execute(args, {
    name: 'remote_exec',
    agent,
    signal: new AbortController().signal,
  })
  return { tools, registered, guards, audits, call }
}

test('registers remote_exec only for remote sessions', () => {
  const { registered } = setup()
  assert.equal(registered[0].definition.name, 'remote_exec')
  assert.equal(registered[0].options.when({ agent: { session: { header: { cwd: BINDING.localDir } } } }), true)
  assert.equal(registered[0].options.when({ agent: { session: { header: { cwd: '/opt/dsh-plugins' } } } }), false)
})

test('runs in the remote root and reports the exit code', async () => {
  const commands = []
  const { call } = setup({
    exec: async (machine, secret, command) => {
      commands.push(command)
      return { stdout: 'hi\n', stderr: '', code: 0, truncated: false, timedOut: false }
    },
  })
  const value = await call({ command: 'echo hi' })
  assert.equal(value.text, 'hi\n[exit code: 0]\n')
  assert.equal(commands[0], "cd '/var/www' && echo hi")
})

test('relative cwd joins the remote root, absolute cwd is honoured', async () => {
  const commands = []
  const { call } = setup({
    exec: async (machine, secret, command) => {
      commands.push(command)
      return { stdout: '', stderr: '', code: 0, truncated: false, timedOut: false }
    },
  })
  await call({ command: 'ls', cwd: 'logs' })
  await call({ command: 'ls', cwd: '/etc' })
  assert.equal(commands[0], "cd '/var/www/logs' && ls")
  assert.equal(commands[1], "cd '/etc' && ls")
})

test('refuses outside a remote workspace and without a secret', async () => {
  const { call } = setup({ secret: null })
  await assert.rejects(() => call({ command: 'ls' }), (error) => error.code === 'NEED_PASSWORD')

  const { registered } = setup()
  const execute = registered[0].definition.execute
  await assert.rejects(
    () => execute({ command: 'ls' }, { name: 'remote_exec', agent: { session: { header: { cwd: '/opt' } } }, signal: new AbortController().signal }),
    (error) => error.code === 'NOT_REMOTE',
  )
})

test('adds the timeout and permission hints', async () => {
  const { call } = setup({
    exec: async () => ({ stdout: '', stderr: 'bash: /root/x: Permission denied\n', code: 1, truncated: false, timedOut: true }),
  })
  const value = await call({ command: 'cat /root/x', timeoutMs: 1000 })
  assert.match(value.text, /已经停止/)
  assert.match(value.text, /没有权限/)
  assert.match(value.text, /\[exit code: 1\]/)
})

test('destructive commands need the user to say yes', async () => {
  let executed = false
  const { call } = setup({
    answer: '不要执行',
    exec: async () => {
      executed = true
      return { stdout: '', stderr: '', code: 0, truncated: false, timedOut: false }
    },
  })
  const value = await call({ command: 'rm -rf /etc' })
  assert.match(value.text, /没有确认/)
  assert.equal(executed, false)

  const allowed = setup({ answer: '执行' })
  await allowed.call({ command: 'rm -rf /etc' })
  assert.equal(allowed.audits[0].confirmed, true)
})

test('confirm: true runs without asking, and requireConfirm: false disables the dialog', async () => {
  let asked = 0
  const ctxSetup = setup({ answer: () => (asked++, '不要执行') })
  await ctxSetup.call({ command: 'rm -rf /etc', confirm: true })
  assert.equal(asked, 0)

  const off = setup({ answer: () => (asked++, '不要执行'), config: { requireConfirm: false } })
  await off.call({ command: 'rm -rf /etc' })
  assert.equal(asked, 0)
})

test('local tools are blocked only inside remote workspaces', () => {
  const { guards } = setup()
  assert.equal(guards.length, 1)
  const local = { name: 'bash', agent: { session: { header: { cwd: '/opt' } } } }
  const remote = { name: 'bash', agent: { session: { header: { cwd: BINDING.localDir } } } }
  const remoteOther = { name: 'ask_user_question', agent: { session: { header: { cwd: BINDING.localDir } } } }
  assert.equal(guards[0](local), undefined)
  assert.match(guards[0](remote), /远程工作区/)
  assert.equal(guards[0](remoteOther), undefined)
})


test('key machines can reconnect without an in-memory secret after restart', async () => {
  let received
  const keyMachine = { ...MACHINE, auth: 'key', keySource: 'stored', keyFileName: 'k.pem' }
  const { call } = setup({
    secret: null,
    machine: keyMachine,
    exec: async (machine, secret) => {
      received = secret
      return { stdout: 'ok\n', stderr: '', code: 0, truncated: false, timedOut: false }
    },
  })
  const value = await call({ command: 'ls' })
  assert.deepEqual(received, {})
  assert.match(value.text, /exit code: 0/)
})

test('audit entries carry a command hash but never the command text', async () => {
  const { call, audits } = setup()
  await call({ command: 'echo secret-command' })
  assert.equal(audits[0].commandHash, 'command-hash')
  assert.equal(JSON.stringify(audits[0]).includes('secret-command'), false)
})

test('machine trust silences later risky commands', async () => {
  let asked = 0
  const { call, audits } = setup({ answer: () => (asked++, '执行，这台机器 30 分钟内不再问') })
  await call({ command: 'rm -rf /etc' })
  await call({ command: 'rm -rf /var' })
  assert.equal(asked, 1)
  assert.equal(audits[1].trusted, true)
})

test('session trust silences later risky commands in the same session', async () => {
  let asked = 0
  const { call } = setup({ answer: () => (asked++, '执行，本次会话不再问') })
  await call({ command: 'rm -rf /etc' })
  await call({ command: 'shutdown -h now' })
  assert.equal(asked, 1)
})
