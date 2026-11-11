import assert from 'node:assert/strict'
import test from 'node:test'
import { listDirectories, normalizeRemotePath } from '../lib/dirs.js'

test('normalizeRemotePath expands ~ and relative paths', () => {
  assert.equal(normalizeRemotePath('', '/root'), '/root')
  assert.equal(normalizeRemotePath('~', '/home/dev'), '/home/dev')
  assert.equal(normalizeRemotePath('~/www', '/home/dev'), '/home/dev/www')
  assert.equal(normalizeRemotePath('www', '/var'), '/var/www')
  assert.equal(normalizeRemotePath('/var//www/', '/root'), '/var/www')
  assert.equal(normalizeRemotePath('..', '/var/www'), '/var')
  assert.equal(normalizeRemotePath('/', '/root'), '/')
  assert.equal(normalizeRemotePath('./logs', '/var/www'), '/var/www/logs')
})

test('listDirectories keeps only directories, sorted, without dot entries', async () => {
  const pool = {
    async exec() {
      return { code: 0, stdout: 'html/\nlogs/\nfile.txt\n./\n../\nz-last/\n', stderr: '', truncated: false, timedOut: false }
    },
  }
  const listing = await listDirectories(pool, { id: 'm' }, {}, '/var/www')
  assert.deepEqual(listing.entries, ['html', 'logs', 'z-last'])
  assert.equal(listing.path, '/var/www')
  assert.equal(listing.truncated, false)
})

test('listDirectories caps at 200 entries', async () => {
  const stdout = `${Array.from({ length: 260 }, (_, i) => `d${String(i).padStart(3, '0')}/`).join('\n')}\n`
  const pool = { async exec() { return { code: 0, stdout, stderr: '', truncated: false, timedOut: false } } }
  const listing = await listDirectories(pool, { id: 'm' }, {}, '/x')
  assert.equal(listing.entries.length, 200)
  assert.equal(listing.truncated, true)
})

test('listDirectories explains a permission failure', async () => {
  const pool = { async exec() { return { code: 1, stdout: '', stderr: 'ls: cannot open directory: Permission denied', truncated: false, timedOut: false } } }
  await assert.rejects(
    () => listDirectories(pool, { id: 'm' }, {}, '/root/secret'),
    (error) => error.code === 'PERMISSION_DENIED' && /没权限/.test(error.message),
  )
})
