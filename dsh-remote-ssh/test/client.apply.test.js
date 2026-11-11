import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientFile = path.resolve(here, '..', 'client.js')
const source = fs.readFileSync(clientFile, 'utf8')

/**
 * The Client half is a browser module, not an importable ES module. Evaluate it
 * against a tiny loader shim so `apply` runs for real: this catches registration
 * mistakes that a browser refresh would otherwise surface only as a blank slot.
 */
function loadPlugin() {
  let definition = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(next) {
          definition = next
        },
      },
    },
    document: {
      visibilityState: 'visible',
      createElement() {
        return { dataset: {}, textContent: '', remove() {} }
      },
      head: { appendChild() {} },
      addEventListener() {},
      removeEventListener() {},
    },
    navigator: {},
    setInterval() {
      return 0
    },
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, machines: [] }) }),
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  assert.ok(definition, 'client.js did not call window.__ModuleLoader__.load')
  return definition
}

function reactShim() {
  const noop = () => {}
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (value) => [typeof value === 'function' ? value() : value, noop],
    useEffect: noop,
    useMemo: (factory) => factory(),
    useCallback: (factory) => factory,
    useRef: (value) => ({ current: value }),
  }
}

test('the client factory loads and registers every surface', () => {
  const definition = loadPlugin()
  assert.equal(definition.id, 'dsh-remote-ssh')

  const mod = definition.factory((name) => {
    if (name === 'react') return reactShim()
    throw new Error(`unexpected require(${name})`)
  })
  assert.ok(Array.isArray(mod.inject))
  assert.ok(mod.inject.includes('slots'))
  assert.ok(mod.inject.includes('locale'))
  assert.ok(mod.inject.includes('uiWorkspace'))

  const registrations = []
  const dictionaries = []
  const ctx = {
    effect(callback) {
      const cleanup = callback()
      return () => {
        if (typeof cleanup === 'function') cleanup()
      }
    },
    locale: {
      register(namespace, dicts) {
        dictionaries.push({ namespace, dicts })
      },
      bind() {
        return (key) => key
      },
    },
    slots: {
      inject(name, callback) {
        callback()
        return () => {}
      },
      register(options, component) {
        assert.equal(typeof component, 'function', `slot ${options.name} has no component`)
        registrations.push(options)
        return () => {}
      },
    },
    uiWorkspace: {},
  }

  mod.apply(ctx)

  assert.equal(dictionaries.length, 1)
  assert.equal(dictionaries[0].namespace, 'dsh-remote-ssh')
  assert.ok(Object.keys(dictionaries[0].dicts.zh).length > 40)
  assert.deepEqual(
    Object.keys(dictionaries[0].dicts.zh).sort(),
    Object.keys(dictionaries[0].dicts.en).sort(),
    'zh and en dictionaries must expose the same keys',
  )

  const names = registrations.map((entry) => `${entry.name}:${entry.key ?? entry.id ?? ''}`)
  assert.deepEqual(names.sort(), [
    'main:remote',
    'shell.overlay:dsh-remote-ssh.dialog',
    'sidebar.panellist:remote',
    'sidebar.session.row.trailing:dsh-remote-ssh',
    'tool.call.toolview:remote_exec',
  ])

  const panelIcon = registrations.find((entry) => entry.name === 'sidebar.panellist')
  assert.equal(typeof panelIcon.label, 'function', 'the sidebar label must be a locale thunk')
})
