import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createHostKeyStore, fingerprint } from '../lib/hostkey.js'
import { paths } from '../lib/config.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-hostkey-'))
}

test('fingerprint is stable and SHA256-prefixed', () => {
  const value = fingerprint(Buffer.from('abc'))
  assert.match(value, /^SHA256:[A-Za-z0-9+/]+$/)
  assert.equal(value, fingerprint(Buffer.from('abc')))
})

test('TOFU: new, same, then mismatch', async () => {
  const dir = await tempDir()
  const store = await createHostKeyStore(dir).load()
  assert.equal(store.verify('h.example.com', 22, Buffer.from('key-a')).state, 'new')
  assert.equal(store.verify('h.example.com', 22, Buffer.from('key-a')).state, 'ok')
  assert.equal(store.verify('h.example.com', 22, Buffer.from('key-b')).state, 'mismatch')
  await store.flush()
  const raw = JSON.parse(await fs.readFile(paths.knownHosts(dir), 'utf8'))
  assert.equal(Object.keys(raw.hosts).length, 1)
  assert.equal((await fs.stat(paths.knownHosts(dir))).mode & 0o777, 0o600)
})

test('trust replaces a changed fingerprint', async () => {
  const dir = await tempDir()
  const store = await createHostKeyStore(dir).load()
  store.verify('h.example.com', 22, Buffer.from('key-a'))
  store.verify('h.example.com', 22, Buffer.from('key-b'))
  store.trust('h.example.com', 22, Buffer.from('key-b'))
  assert.equal(store.verify('h.example.com', 22, Buffer.from('key-b')).state, 'ok')
  await store.flush()
})

test('reload keeps entries and separates ports', async () => {
  const dir = await tempDir()
  const first = await createHostKeyStore(dir).load()
  first.verify('h.example.com', 22, Buffer.from('key-a'))
  await first.flush()
  const second = await createHostKeyStore(dir).load()
  assert.equal(second.verify('h.example.com', 22, Buffer.from('key-a')).state, 'ok')
  assert.equal(second.verify('h.example.com', 2222, Buffer.from('key-a')).state, 'new')
})
