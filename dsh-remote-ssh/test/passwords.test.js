import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { paths } from '../lib/config.js'
import { createPasswordStore } from '../lib/passwords.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dsh-remote-ssh-passwords-'))
}

test('remembered passwords round-trip without plaintext on disk', async () => {
  const dir = await tempDir()
  const store = await createPasswordStore(dir).load()
  await store.set('machine-1', 'p@ss word 123')
  assert.equal(await store.get('machine-1'), 'p@ss word 123')

  const passwordFile = await fs.readFile(paths.passwords(dir), 'utf8')
  assert.equal(passwordFile.includes('p@ss word 123'), false)
  assert.equal((await fs.stat(paths.masterKey(dir))).mode & 0o777, 0o600)
  assert.equal((await fs.stat(paths.passwords(dir))).mode & 0o777, 0o600)

  const reloaded = await createPasswordStore(dir).load()
  assert.equal(await reloaded.get('machine-1'), 'p@ss word 123')
  assert.equal(await reloaded.remove('machine-1'), true)
  assert.equal(await reloaded.get('machine-1'), undefined)
})

test('a separate master key cannot decrypt another data directory', async () => {
  const first = await tempDir()
  const second = await tempDir()
  const a = await createPasswordStore(first).load()
  await a.set('machine-1', 'secret')
  await fs.copyFile(paths.passwords(first), paths.passwords(second))
  const b = await createPasswordStore(second).load()
  await assert.rejects(() => b.get('machine-1'), (error) => error.code === 'PASSWORD_DECRYPT_FAILED')
})
