import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { KeyError, looksLikePrivateKey, readKey, removeKey, sanitizeFileName, saveKey } from '../lib/keys.js'
import { paths } from '../lib/config.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-keys-'))
}

const FAKE_KEY = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n'

test('accepts only text private keys', () => {
  assert.equal(looksLikePrivateKey(FAKE_KEY), true)
  assert.equal(looksLikePrivateKey('PuTTY-User-Key-File-2: ssh-rsa'), false)
  assert.equal(looksLikePrivateKey(''), false)
})

test('saves a key 0600 and reads it back', async () => {
  const dir = await tempDir()
  const saved = await saveKey(dir, 'machine-1', { name: '../../etc/passwd', text: FAKE_KEY })
  assert.equal(saved.keyFileName, 'passwd')
  assert.equal(saved.keyBytes, Buffer.byteLength(FAKE_KEY))
  const file = paths.keyFile(dir, 'machine-1')
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600)
  assert.equal((await readKey(dir, 'machine-1')).toString('utf8'), FAKE_KEY)
  assert.equal(await removeKey(dir, 'machine-1'), true)
  await assert.rejects(() => readKey(dir, 'machine-1'), KeyError)
})

test('rejects non-key text and oversized uploads', async () => {
  const dir = await tempDir()
  await assert.rejects(() => saveKey(dir, 'm', { text: 'hello' }), KeyError)
  await assert.rejects(
    () => saveKey(dir, 'm', { text: `-----BEGIN OPENSSH PRIVATE KEY-----\n${'a'.repeat(40 * 1024)}\n-----END OPENSSH PRIVATE KEY-----` }),
    /太大/,
  )
})

test('sanitizeFileName keeps only a basename', () => {
  assert.equal(sanitizeFileName('C:\\Users\\me\\alycd.pem'), 'alycd.pem')
  assert.equal(sanitizeFileName(''), 'key.pem')
  assert.equal(sanitizeFileName('a b.pem'), 'a_b.pem')
})

test('surfaces a real unlink failure instead of pretending the key is gone', async () => {
  const dir = await tempDir()
  const target = paths.keyFile(dir, 'machine-2')
  await fs.mkdir(target, { recursive: true })
  await assert.rejects(() => removeKey(dir, 'machine-2'), (error) => error.code === 'KEY_DELETE_FAILED')
})
