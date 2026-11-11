import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ssh2 from 'ssh2'
import { listDirectories } from '../lib/dirs.js'
import { createHostKeyStore } from '../lib/hostkey.js'
import { createPool } from '../lib/ssh.js'
import { createWorkspaceService } from '../lib/workspaces.js'

const { Server } = ssh2
const silent = { debug() {}, info() {}, warn() {}, error() {} }

function hostKey() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  }).privateKey
}

async function startServer(authenticate) {
  const server = new Server({ hostKeys: [hostKey()] }, (client) => {
    // A client that rejects our host key aborts mid-kex; that is expected here.
    client.on('error', () => {})
    client.on('authentication', (ctx) => authenticate(ctx))
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept()
        session.on('exec', (acceptExec, rejectExec, info) => {
          const stream = acceptExec()
          const child = spawn('/bin/sh', ['-c', info.command])
          child.stdout.on('data', (chunk) => stream.write(chunk))
          child.stderr.on('data', (chunk) => stream.stderr.write(chunk))
          child.on('close', (code) => {
            stream.exit(code ?? 0)
            stream.end()
          })
        })
      })
    })
  })
  server.on('error', () => {})
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port }
}

const PASSWORD = (ctx) => {
  if (ctx.method === 'password' && ctx.password === 'test') return ctx.accept()
  return ctx.reject()
}

const TWO_FACTOR = (ctx) => {
  if (ctx.method === 'password') return ctx.reject(['keyboard-interactive'])
  if (ctx.method === 'keyboard-interactive') {
    return ctx.prompt([{ prompt: 'Verification code: ', echo: false }], (answers) => {
      if (answers[0] === '123456') ctx.accept()
      else ctx.reject()
    })
  }
  return ctx.reject()
}

async function setup(authenticate = PASSWORD) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-it-'))
  const hostkey = await createHostKeyStore(dataDir).load()
  const pool = createPool({ dataDir, hostkey, logger: silent })
  const { server, port } = await startServer(authenticate)
  return {
    dataDir,
    hostkey,
    pool,
    server,
    port,
    machine(extra = {}) {
      return { id: 'm-1', name: '本地测试', host: '127.0.0.1', port, username: 'root', auth: 'password', ...extra }
    },
    async close() {
      pool.disposeAll()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

test('connects, reports the login home and runs a command', async () => {
  const s = await setup()
  try {
    const machine = s.machine()
    const info = await s.pool.test(machine, { password: 'test' })
    assert.ok(info.home.startsWith('/'))
    const result = await s.pool.exec(machine, { password: 'test' }, 'echo ok')
    assert.equal(result.stdout.trim(), 'ok')
    assert.equal(result.code, 0)
    assert.equal(s.pool.stateOf('m-1'), 'connected')
  } finally {
    await s.close()
  }
})

test('a wrong password becomes one plain sentence', async () => {
  const s = await setup()
  try {
    await assert.rejects(
      () => s.pool.test(s.machine(), { password: 'nope' }),
      (error) => error.code === 'AUTH_FAILED' && /登录被拒/.test(error.message),
    )
  } finally {
    await s.close()
  }
})

test('host key mismatch blocks until the user trusts it again', async () => {
  const s = await setup()
  try {
    const machine = s.machine()
    s.hostkey.verify('127.0.0.1', s.port, Buffer.from('an-old-host-key'))
    await assert.rejects(
      () => s.pool.test(machine, { password: 'test' }),
      (error) => error.code === 'HOSTKEY_MISMATCH',
    )
    const info = await s.pool.test(machine, { password: 'test', trustHostKey: true })
    assert.ok(info.home.startsWith('/'))
    assert.equal(s.hostkey.verify('127.0.0.1', s.port, Buffer.from('an-old-host-key')).state, 'mismatch')
  } finally {
    await s.close()
  }
})

test('a six digit verification code can be supplied once', async () => {
  const s = await setup(TWO_FACTOR)
  try {
    const machine = s.machine()
    await assert.rejects(
      () => s.pool.test(machine, { password: 'test' }),
      (error) => error.code === 'NEED_CODE' && /动态验证码/.test(error.message),
    )
    const info = await s.pool.test(machine, { password: 'test', code: '123456' })
    assert.ok(info.home.startsWith('/'))
  } finally {
    await s.close()
  }
})

test('timeouts stop the command and say so', async () => {
  const s = await setup()
  try {
    const machine = s.machine()
    const result = await s.pool.exec(machine, { password: 'test' }, 'sleep 5', { timeoutMs: 1000 })
    assert.equal(result.timedOut, true)
  } finally {
    await s.close()
  }
})

test('large output is truncated', async () => {
  const s = await setup()
  try {
    const machine = s.machine()
    const result = await s.pool.exec(machine, { password: 'test' }, "head -c 210000 /dev/zero | tr '\\0' 'a'")
    assert.equal(result.truncated, true)
    assert.ok(result.stdout.length <= 200 * 1024)
  } finally {
    await s.close()
  }
})

test('lists remote directories and creates a reusable workspace', async () => {
  const s = await setup()
  try {
    const machine = s.machine()
    const secret = { password: 'test' }
    const remoteRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-root-')))
    await fs.mkdir(path.join(remoteRoot, 'html'))
    await fs.mkdir(path.join(remoteRoot, 'logs'))
    await fs.writeFile(path.join(remoteRoot, 'notes.txt'), 'x')

    const listing = await listDirectories(s.pool, machine, secret, remoteRoot)
    assert.deepEqual(listing.entries.sort(), ['html', 'logs'])

    const registry = {
      created: [],
      async create(localDir, title) {
        const workspace = { id: `ws-${this.created.length + 1}`, path: localDir, title }
        this.created.push(workspace)
        return workspace
      },
      async delete() {
        return true
      },
    }
    const workspaces = await createWorkspaceService({ dataDir: s.dataDir, registry, logger: silent }).load()
    const binding = await workspaces.enter({ machine, secret, pool: s.pool, home: '/root', remoteRoot })
    assert.equal(binding.remoteRoot, remoteRoot)
    assert.match(binding.title, /^远程 · 本地测试 · /)
    assert.equal(workspaces.resolveByCwd(binding.localDir)?.workspaceId, binding.workspaceId)

    const again = await workspaces.enter({ machine, secret, pool: s.pool, home: '/root', remoteRoot })
    assert.equal(again.created, false)
    assert.equal(registry.created.length, 1)
  } finally {
    await s.close()
  }
})

test('two saved servers pointing at the same endpoint keep independent state', async () => {
  const s = await setup()
  try {
    const first = s.machine({ id: 'm-a', name: 'A' })
    const second = s.machine({ id: 'm-b', name: 'B' })
    await s.pool.test(first, { password: 'test' })
    await s.pool.test(second, { password: 'test' })
    assert.equal(s.pool.stateOf('m-a'), 'connected')
    assert.equal(s.pool.stateOf('m-b'), 'connected')
  } finally {
    await s.close()
  }
})
