import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(here, '..')
const clientFile = path.join(pluginDir, 'client.js')
const source = fs.readFileSync(clientFile, 'utf8')

test('client.js parses as plain JavaScript', () => {
  execFileSync(process.execPath, ['--check', clientFile], { stdio: 'pipe' })
})

test('the panel uses DSH theme tokens, not literal colours', () => {
  const hex = source.match(/#[0-9a-fA-F]{3,8}\b/g) || []
  assert.deepEqual(hex, [], `literal colours found: ${hex.join(', ')}`)
  assert.ok(source.includes('--dsw-alias-'), 'no DSH alias token is used')
  assert.ok(source.includes('--dsw-radius-'), 'no DSH radius token is used')
})

test('the panel does not use variables that do not exist in DSH', () => {
  for (const stale of ['--dsh-bg', '--dsh-fg', '--dsh-muted']) {
    assert.equal(source.includes(stale), false, `${stale} is not a DSH token`)
  }
})

test('the plugin registers every surface it claims', () => {
  for (const registration of [
    "name: 'main'",
    "name: 'sidebar.panellist'",
    "name: 'shell.overlay'",
    "name: 'sidebar.session.row.trailing'",
    "name: 'tool.call.toolview'",
    "key: 'remote_exec'",
    'locale.register(',
    'dsh-remote-ssh: dictionaries',
  ]) {
    assert.ok(source.includes(registration), `missing registration: ${registration}`)
  }
})

test('every class name is namespaced', () => {
  const css = (source.match(/const CSS = `([\s\S]*?)`\n/) || [])[1] || ''
  assert.ok(css.length > 0, 'expected inline CSS')
  const cssNames = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1])
  const literalNames = [...source.matchAll(/className:\s*'([^']+)'/g)]
    .flatMap((match) => match[1].split(/\s+/))
    .filter(Boolean)
  const names = [...new Set([...cssNames, ...literalNames])]
  assert.ok(names.length > 20, 'expected the panel to declare class names')
  for (const name of names) {
    assert.ok(name.startsWith('dsh-remote-ssh-'), `class name is not namespaced: ${name}`)
  }
})

test('dialogs live in the frame overlay instead of being hand-mounted', () => {
  assert.ok(source.includes('dsh-remote-ssh-mask'), 'overlay mask is missing')
  assert.equal(source.includes('document.body.appendChild'), false, 'must not mount UI on document.body')
  assert.equal(source.includes('alert('), false, 'must not use window.alert')
})

test('remote sessions carry a sidebar identity marker', () => {
  assert.ok(source.includes('dsh-remote-ssh-badge'), 'missing sidebar badge')
  assert.ok(source.includes('useWorkspaces'), 'badge must resolve the session workspace')
})

test('remote entry supports the login home and explicit directories', () => {
  assert.ok(source.includes('const payload = { machineId: machine.id }'), 'enter payload is missing')
  assert.ok(source.includes('if (path) payload.path = path'), 'enter must forward a selected directory')
  assert.ok(source.includes('api(`/ls?${query.toString()}`)'), 'directory picker must call /ls')
  assert.ok(source.includes("'dir.title'"), 'directory picker title is missing')
})
