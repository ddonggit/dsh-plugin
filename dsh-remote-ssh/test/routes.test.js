import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { userError } from '../lib/errors.js'
import { registerRoutes } from '../lib/routes.js'

function request(body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  req.method = 'POST'
  req.url = '/plugins/dsh-remote-ssh/api/test'
  req.headers = { host: '127.0.0.1:3001', 'content-type': 'application/json' }
  return req
}

function response() {
  const res = {
    code: 0,
    text: '',
    body: null,
    writeHead(code) {
      res.code = code
    },
    end(text) {
      res.text = text
      try {
        res.body = JSON.parse(text)
      } catch {
        res.body = null
      }
    },
  }
  return res
}

function setup({ machine, poolTest, secrets = new Map(), passwords }) {
  const routes = new Map()
  const audits = []
  const webServer = {
    getOrigin: () => 'http://127.0.0.1:3001',
    register(route) {
      routes.set(route.path, route.handler)
      return () => {}
    },
  }
  const ctx = {
    webServer,
    get(name) {
      if (name === 'webServer') return webServer
      if (name === 'connection') return { requestRejection: () => undefined }
      return undefined
    },
  }
  const store = {
    get: (id) => (id === machine.id ? machine : undefined),
    list: () => [machine],
  }
  const pool = {
    stateOf: () => 'idle',
    test: poolTest,
    disconnect: async () => {},
  }
  const workspaces = {
    list: () => [],
    enter: async (args) => {
      machine.enteredSecret = args.secret
      machine.enteredRemoteRoot = args.remoteRoot
      return { workspaceId: 'ws-1', title: '远程 · 示例', remoteRoot: args.remoteRoot || '/root', created: true }
    },
  }
  const audit = { record: (entry) => audits.push(entry), commandHash: () => 'hash' }
  const routesApi = registerRoutes(ctx, {
    dataDir: '/tmp/dsh-remote-ssh-route-test',
    store,
    secrets,
    passwords,
    pool,
    workspaces,
    hostkey: {},
    audit,
    config: {},
  })
  return { routes, audits, secrets, routesApi }
}

test('failed password authentication is not kept as a usable secret', async () => {
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root', auth: 'password' }
  const secrets = new Map([[machine.id, { password: 'old' }]])
  const { routes, audits } = setup({
    machine,
    secrets,
    poolTest: async () => {
      throw userError('AUTH_FAILED', '登录被拒了。检查用户名和密码。')
    },
  })
  const res = response()
  await routes.get('/plugins/dsh-remote-ssh/api/connect')(request({ machineId: machine.id, password: 'bad' }), res)
  assert.equal(secrets.has(machine.id), false)
  assert.equal(res.code, 409)
  assert.match(res.body.error, /登录被拒/)
  assert.equal(audits[0].action, 'connect')
  assert.equal(audits[0].outcome, 'error')
})

test('a pending verification code keeps the password for the follow-up dialog', async () => {
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root', auth: 'password' }
  const secrets = new Map()
  const { routes } = setup({
    machine,
    secrets,
    poolTest: async (target, secret) => {
      if (!secret.code) throw userError('NEED_CODE', '这台服务器还要一个动态验证码。')
      return { home: '/root', hostname: 'h', code: 0 }
    },
  })
  const res = response()
  await routes.get('/plugins/dsh-remote-ssh/api/connect')(request({ machineId: machine.id, password: 'p' }), res)
  assert.equal(res.code, 409)
  assert.deepEqual(secrets.get(machine.id), { password: 'p' })
})

test('key servers can enter a workspace after a DSH restart without a secret', async () => {
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root', auth: 'key', keySource: 'stored', keyFileName: 'k.pem' }
  const { routes } = setup({
    machine,
    poolTest: async () => ({ home: '/root', hostname: 'h', code: 0 }),
    secrets: new Map(),
  })
  const res = response()
  await routes.get('/plugins/dsh-remote-ssh/api/enter')(request({ machineId: machine.id }), res)
  assert.equal(res.code, 200)
  assert.equal(res.body.ok, true)
  assert.deepEqual(machine.enteredSecret, {})
})


test('remembered passwords are saved only after successful authentication', async () => {
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root', auth: 'password', rememberPassword: true }
  const saved = []
  const { routes } = setup({
    machine,
    poolTest: async () => ({ home: '/root', hostname: 'h', code: 0 }),
    passwords: {
      async set(id, password) { saved.push([id, password]) },
      async remove() {},
    },
  })
  const res = response()
  await routes.get('/plugins/dsh-remote-ssh/api/connect')(request({ machineId: machine.id, password: 'correct horse' }), res)
  assert.equal(res.code, 200)
  assert.deepEqual(saved, [[machine.id, 'correct horse']])
})

test('enter forwards a custom remote directory', async () => {
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root', auth: 'key', keySource: 'stored', keyFileName: 'k.pem' }
  const { routes } = setup({
    machine,
    poolTest: async () => ({ home: '/root', hostname: 'h', code: 0 }),
  })
  const res = response()
  await routes.get('/plugins/dsh-remote-ssh/api/enter')(request({ machineId: machine.id, path: '/var/www' }), res)
  assert.equal(res.code, 200)
  assert.equal(machine.enteredRemoteRoot, '/var/www')
  assert.equal(res.body.remoteRoot, '/var/www')
})
