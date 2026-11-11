import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createMachineStore, InputError, normalizeMachineInput, parseAddress } from '../lib/settings.js'
import { paths } from '../lib/config.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-settings-'))
}

const FAKE_KEY = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n'

test('parseAddress accepts what people paste', () => {
  assert.deepEqual(parseAddress('47.108.204.29'), { host: '47.108.204.29', port: undefined, username: undefined })
  assert.deepEqual(parseAddress(' ssh root@47.108.204.29 '), { host: '47.108.204.29', port: undefined, username: 'root' })
  assert.deepEqual(parseAddress('ssh://root@example.com:2222/'), { host: 'example.com', port: 2222, username: 'root' })
  assert.deepEqual(parseAddress('https://example.com/'), { host: 'example.com', port: undefined, username: undefined })
  assert.deepEqual(parseAddress('root@[::1]:2200'), { host: '::1', port: 2200, username: 'root' })
  assert.deepEqual(parseAddress('Example.COM.'), { host: 'example.com', port: undefined, username: undefined })
})

test('parseAddress rejects the obviously wrong', () => {
  assert.throws(() => parseAddress(''), InputError)
  assert.throws(() => parseAddress('   '), InputError)
  assert.throws(() => parseAddress('http://'), InputError)
  assert.throws(() => parseAddress('host:abc'), InputError)
  assert.throws(() => parseAddress('bad host'), InputError)
})

test('normalizeMachineInput defaults', () => {
  const machine = normalizeMachineInput({ host: 'root@47.108.204.29' })
  assert.equal(machine.host, '47.108.204.29')
  assert.equal(machine.username, 'root')
  assert.equal(machine.port, 22)
  assert.equal(machine.auth, 'password')
  assert.equal(machine.name, '47.108.204.29')
})

test('normalizeMachineInput expands ~ for key paths', () => {
  const machine = normalizeMachineInput({ host: 'h.example.com', auth: 'key', keySource: 'path', keyPath: '~/.ssh/id_rsa' })
  assert.equal(machine.keySource, 'path')
  assert.ok(machine.keyPath.startsWith(os.homedir()))
  assert.throws(
    () => normalizeMachineInput({ host: 'h.example.com', auth: 'key', keySource: 'path', keyPath: 'keys/id' }),
    InputError,
  )
})

test('store writes 0600 settings without key contents', async () => {
  const dir = await tempDir()
  const store = createMachineStore(dir)
  await store.load()
  const machine = await store.saveMachine({ name: '阿里云成都', host: '47.108.204.29', username: 'root', password: 'secret-in-memory' })
  assert.equal(store.list().length, 1)
  assert.equal(machine.id.length > 10, true)
  assert.equal(JSON.stringify(store.list()).includes('secret-in-memory'), false)
  const mode = (await fs.stat(paths.settings(dir))).mode & 0o777
  assert.equal(mode, 0o600)
  const text = await fs.readFile(paths.settings(dir), 'utf8')
  assert.equal(text.includes('secret-in-memory'), false)
})

test('store keeps an uploaded key out of settings.json', async () => {
  const dir = await tempDir()
  const store = createMachineStore(dir)
  await store.load()
  const machine = await store.saveMachine({ host: 'h.example.com', keyUpload: { name: 'alycd.pem', text: FAKE_KEY } })
  assert.equal(machine.auth, 'key')
  assert.equal(machine.keySource, 'stored')
  assert.equal(machine.keyFileName, 'alycd.pem')
  const settings = await fs.readFile(paths.settings(dir), 'utf8')
  assert.equal(settings.includes('BEGIN OPENSSH'), false)
  const keyFile = paths.keyFile(dir, machine.id)
  assert.equal((await fs.stat(keyFile)).mode & 0o777, 0o600)
  assert.equal(await fs.readFile(keyFile, 'utf8'), FAKE_KEY)
})

test('store updates and removes machines, deleting the stored key', async () => {
  const dir = await tempDir()
  const store = createMachineStore(dir)
  await store.load()
  const machine = await store.saveMachine({ host: 'h.example.com', keyUpload: { name: 'k.pem', text: FAKE_KEY } })
  const updated = await store.saveMachine({ id: machine.id, name: '改名了', auth: 'password' })
  assert.equal(updated.name, '改名了')
  assert.equal(updated.auth, 'password')
  assert.equal(await fs.access(paths.keyFile(dir, machine.id)).then(() => true, () => false), false)
  assert.equal(await store.removeMachine(machine.id), true)
  assert.equal(store.list().length, 0)
})

test('reloading reads the same machines', async () => {
  const dir = await tempDir()
  const first = createMachineStore(dir)
  await first.load()
  await first.saveMachine({ host: 'h.example.com' })
  const second = createMachineStore(dir)
  await second.load()
  assert.equal(second.list().length, 1)
})

test('clearing a stored key name removes the private key file', async () => {
  const dir = await tempDir()
  const store = createMachineStore(dir)
  await store.load()
  const machine = await store.saveMachine({ host: 'h.example.com', keyUpload: { name: 'k.pem', text: FAKE_KEY } })
  assert.equal(await fs.access(paths.keyFile(dir, machine.id)).then(() => true, () => false), true)

  await store.saveMachine({ id: machine.id, auth: 'key', keySource: 'stored', keyFileName: '', keyBytes: 0 })
  assert.equal(await fs.access(paths.keyFile(dir, machine.id)).then(() => true, () => false), false)
})


test('normalizeMachineInput persists rememberPassword only for password auth', () => {
  const password = normalizeMachineInput({ host: 'h.example.com', auth: 'password', rememberPassword: true })
  assert.equal(password.rememberPassword, true)
  const key = normalizeMachineInput({ host: 'h.example.com', auth: 'key', rememberPassword: true, keyUpload: { text: 'x' } })
  assert.equal(key.rememberPassword, false)
  assert.equal(normalizeMachineInput({ id: 'x', host: 'h.example.com', auth: 'password' }, { id: 'x', rememberPassword: true }).rememberPassword, true)
})
