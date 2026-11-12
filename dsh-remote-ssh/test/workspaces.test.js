import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createWorkspaceService } from '../lib/workspaces.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-ws-'))
}

function fakeRegistry() {
  const created = []
  return {
    created,
    async create(localDir, title) {
      const workspace = { id: `ws-${created.length + 1}`, path: localDir, title }
      created.push(workspace)
      return workspace
    },
    async delete(id) {
      return created.some((workspace) => workspace.id === id)
    },
  }
}

function fakePool(remoteRoot) {
  return {
    async exec() {
      return { code: 0, stdout: `${remoteRoot}\n`, stderr: '', truncated: false, timedOut: false }
    },
  }
}

const MACHINE = { id: 'm-1', name: '阿里云成都', host: '47.108.204.29', port: 22, username: 'root' }

test('first enter uses the home directory and a short title', async () => {
  const dir = await tempDir()
  const registry = fakeRegistry()
  const service = await createWorkspaceService({ dataDir: dir, registry }).load()
  const binding = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  assert.equal(binding.remoteRoot, '/root')
  assert.equal(binding.title, '远程 · 阿里云成都')
  assert.equal(binding.created, true)
  assert.equal(registry.created.length, 1)
  const notice = await fs.readFile(path.join(binding.localDir, '说明-这是远程工作区.md'), 'utf8')
  assert.match(notice, /47\.108\.204\.29/)
})

test('a second enter reuses the same workspace instead of creating ·2', async () => {
  const dir = await tempDir()
  const registry = fakeRegistry()
  const service = await createWorkspaceService({ dataDir: dir, registry }).load()
  const first = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  const second = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  assert.equal(second.created, false)
  assert.equal(second.workspaceId, first.workspaceId)
  assert.equal(registry.created.length, 1)
})

test('other directories carry the full path in the title', async () => {
  const dir = await tempDir()
  const registry = fakeRegistry()
  const service = await createWorkspaceService({ dataDir: dir, registry }).load()
  const binding = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/var/www'), home: '/root', remoteRoot: '/var/www' })
  assert.equal(binding.title, '远程 · 阿里云成都 · /var/www')
  assert.equal(service.resolveByCwd(binding.localDir)?.workspaceId, binding.workspaceId)
})

test('a missing directory is reported in plain language', async () => {
  const dir = await tempDir()
  const service = await createWorkspaceService({ dataDir: dir, registry: fakeRegistry() }).load()
  const pool = { async exec() { return { code: 1, stdout: '', stderr: '', truncated: false, timedOut: false } } }
  await assert.rejects(
    () => service.enter({ machine: MACHINE, secret: {}, pool, home: '/root', remoteRoot: '/nope' }),
    (error) => error.code === 'NOT_A_DIRECTORY' && /没有 \/nope 这个目录/.test(error.message),
  )
})

test('reload rebuilds the routing index from meta files', async () => {
  const dir = await tempDir()
  const registry = fakeRegistry()
  const first = await createWorkspaceService({ dataDir: dir, registry }).load()
  const binding = await first.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  const second = await createWorkspaceService({ dataDir: dir, registry }).load()
  assert.equal(second.resolveByCwd(binding.localDir)?.machineId, 'm-1')
})

test('remove drops the registration but keeps the local directory', async () => {
  const dir = await tempDir()
  const registry = fakeRegistry()
  const service = await createWorkspaceService({ dataDir: dir, registry }).load()
  const binding = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  assert.equal(await service.remove(binding.workspaceId), true)
  assert.equal(service.resolveByCwd(binding.localDir), undefined)
  assert.equal(await fs.access(binding.localDir).then(() => true, () => false), true)
})

test('concurrent enter calls share one workspace registration', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-race-'))
  const registry = {
    count: 0,
    async create(localDir, title) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      this.count += 1
      return { id: `ws-${this.count}`, path: localDir, title }
    },
    async delete() {},
  }
  const service = await createWorkspaceService({ dataDir, registry, logger: { debug() {}, info() {}, warn() {}, error() {} } }).load()
  const pool = {
    async exec() {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return { stdout: '/srv/www\n', stderr: '', code: 0, truncated: false, timedOut: false }
    },
  }
  const machine = { id: 'm1', name: '示例', host: 'h.example.com', port: 22, username: 'root' }
  const args = { machine, secret: {}, pool, home: '/root', remoteRoot: '/srv/www' }
  const [first, second] = await Promise.all([service.enter(args), service.enter(args)])
  assert.equal(registry.count, 1)
  assert.equal(first.workspaceId, second.workspaceId)
  assert.equal(service.list('m1').length, 1)
})

test('missing workspace service reports a coded error and leaves no directory', async () => {
  const dir = await tempDir()
  const service = await createWorkspaceService({ dataDir: dir }).load()
  await assert.rejects(
    () => service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' }),
    (error) => error.code === 'WORKSPACE_UNAVAILABLE',
  )
  const leftovers = await fs.readdir(path.join(dir, 'workspaces')).catch(() => [])
  assert.deepEqual(leftovers, [])
})

test('a registry failure is coded and cleans the half-built workspace', async () => {
  const dir = await tempDir()
  const registry = {
    async create() {
      throw new Error('workspace registry is not started yet')
    },
  }
  const service = await createWorkspaceService({ dataDir: dir, registry }).load()
  await assert.rejects(
    () => service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' }),
    (error) => error.code === 'WORKSPACE_CREATE_FAILED' && /重启一次 DSH/.test(error.message),
  )
  const leftovers = await fs.readdir(path.join(dir, 'workspaces')).catch(() => [])
  assert.deepEqual(leftovers, [])
})

test('a registry mounted after apply is picked up on the next enter', async () => {
  const dir = await tempDir()
  let late
  const service = await createWorkspaceService({ dataDir: dir, getRegistry: () => late }).load()
  late = fakeRegistry()
  const binding = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  assert.equal(binding.created, true)
  assert.equal(late.created.length, 1)
})

test('a stale registry is replaced by the live one instead of failing', async () => {
  const dir = await tempDir()
  const live = fakeRegistry()
  const stale = {
    async create() {
      throw new Error('workspace registry is not started yet')
    },
  }
  let calls = 0
  const service = await createWorkspaceService({
    dataDir: dir,
    getRegistry: () => (calls++ === 0 ? stale : live),
  }).load()
  const binding = await service.enter({ machine: MACHINE, secret: {}, pool: fakePool('/root'), home: '/root' })
  assert.equal(binding.created, true)
  assert.equal(live.created.length, 1)
})
