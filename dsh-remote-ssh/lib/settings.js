import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_PORT, paths } from './config.js'
import { removeKey, saveKey } from './keys.js'

export class InputError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message)
    this.name = 'InputError'
    this.code = code
  }
}

const HOST_RE = /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/
const IPV6_RE = /^[0-9a-fA-F:]+$/
const USER_RE = /^[^\s@:/]+$/

/**
 * Accept what people actually paste: `ssh root@1.2.3.4`, `https://host/`,
 * `user@host:2222`, `[::1]:22`, spaces around it. Returns normalized parts.
 */
export function parseAddress(raw) {
  let value = String(raw ?? '').trim()
  if (!value) throw new InputError('地址不能为空', 'INVALID_ADDRESS')

  value = value.replace(/^ssh:\/\//i, '').replace(/^https?:\/\//i, '').replace(/^ssh\s+/i, '').trim()
  value = value.split(/[?#]/)[0]

  let username
  const at = value.lastIndexOf('@')
  if (at > 0) {
    username = value.slice(0, at).trim()
    value = value.slice(at + 1).trim()
    if (!USER_RE.test(username)) throw new InputError('用户名不能有空格或冒号', 'INVALID_USERNAME')
  }

  value = value.replace(/\/+$/, '')
  const slash = value.indexOf('/')
  if (slash >= 0) value = value.slice(0, slash)

  let port
  const bracketed = value.match(/^\[([^\]]+)\](?::(\d+))?$/)
  if (bracketed) {
    value = bracketed[1]
    if (bracketed[2] !== undefined) port = Number(bracketed[2])
  } else {
    const first = value.indexOf(':')
    const last = value.lastIndexOf(':')
    if (first > 0 && first === last) {
      const tail = value.slice(last + 1)
      if (!/^\d+$/.test(tail)) throw new InputError('地址里冒号后面应该是端口号', 'INVALID_ADDRESS')
      port = Number(tail)
      value = value.slice(0, last)
    }
  }

  value = value.trim().replace(/\.+$/, '').toLowerCase()
  if (!value) throw new InputError('地址不能为空', 'INVALID_ADDRESS')
  if (value.includes(':')) {
    if (!IPV6_RE.test(value)) throw new InputError('地址好像不对，填 IP 或域名，例如 47.108.204.29', 'INVALID_ADDRESS')
  } else if (!HOST_RE.test(value)) {
    throw new InputError('地址好像不对，填 IP 或域名，例如 47.108.204.29', 'INVALID_ADDRESS')
  }

  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
    throw new InputError('端口应该是 1–65535 之间的数字', 'INVALID_PORT')
  }
  return { host: value, port, username }
}

export function expandHome(value) {
  const text = String(value ?? '')
  if (text === '~') return os.homedir()
  if (text.startsWith('~/')) return path.join(os.homedir(), text.slice(2))
  return text
}

export function normalizeMachineInput(input = {}, existing) {
  const address = input.host !== undefined && input.host !== null && String(input.host).trim() ? parseAddress(input.host) : null
  const host = address?.host ?? existing?.host
  if (!host) throw new InputError('地址不能为空', 'INVALID_ADDRESS')

  let port = address?.port ?? (input.port !== undefined && input.port !== null && input.port !== '' ? Number(input.port) : existing?.port ?? DEFAULT_PORT)
  if (!Number.isInteger(port)) throw new InputError('端口应该是 1–65535 之间的数字', 'INVALID_PORT')
  if (port < 1 || port > 65535) throw new InputError('端口应该是 1–65535 之间的数字', 'INVALID_PORT')

  const username = String(input.username ?? address?.username ?? existing?.username ?? 'root').trim() || 'root'
  if (!USER_RE.test(username)) throw new InputError('用户名不能有空格或冒号', 'INVALID_USERNAME')

  const auth = ['password', 'key', 'agent'].includes(input.auth) ? input.auth : existing?.auth ?? 'password'
  const name = String(input.name ?? existing?.name ?? '').trim().slice(0, 60) || host

  const rememberPassword = auth === 'password' && (
    input.rememberPassword === undefined ? existing?.rememberPassword === true : input.rememberPassword === true
  )
  const machine = {
    name,
    host,
    port,
    username,
    auth,
    rememberPassword,
  }

  if (auth === 'key') {
    const keySource = ['stored', 'path'].includes(input.keySource)
      ? input.keySource
      : existing?.keySource ?? (existing?.keyPath ? 'path' : 'stored')
    machine.keySource = keySource
    if (keySource === 'path') {
      const expanded = expandHome(String(input.keyPath ?? existing?.keyPath ?? '').trim())
      if (!expanded) throw new InputError('密钥路径不能为空', 'INVALID_KEY_PATH')
      if (!path.isAbsolute(expanded)) throw new InputError('密钥路径要写成绝对路径，例如 /root/.ssh/id_rsa', 'INVALID_KEY_PATH')
      machine.keyPath = expanded
      machine.keyFileName = existing?.keyFileName ?? ''
      machine.keyBytes = existing?.keyBytes ?? 0
    } else {
      machine.keyPath = ''
      machine.keyFileName = input.keyFileName ?? existing?.keyFileName ?? ''
      machine.keyBytes = input.keyBytes ?? existing?.keyBytes ?? 0
    }
  }

  return machine
}

export async function ensureDir(dir, mode = 0o700) {
  await fs.mkdir(dir, { recursive: true, mode })
  try {
    await fs.chmod(dir, mode)
  } catch {
    /* best effort on filesystems without modes */
  }
}

export async function readJson(file, fallback) {
  try {
    const text = await fs.readFile(file, 'utf8')
    return JSON.parse(text)
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback
    return fallback
  }
}

export async function writeJsonAtomic(file, value, mode = 0o600) {
  await ensureDir(path.dirname(file), 0o700)
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode })
  await fs.rename(tmp, file)
  try {
    await fs.chmod(file, mode)
  } catch {
    /* best effort */
  }
}

export function createMachineStore(dataDir) {
  const file = paths.settings(dataDir)
  let state = { version: 1, machines: [] }
  let loadPromise = null

  function normalizeState(raw) {
    const machines = Array.isArray(raw?.machines) ? raw.machines.filter((item) => item && typeof item === 'object' && item.id) : []
    return { version: 1, machines }
  }

  const store = {
    get file() {
      return file
    },
    async load() {
      if (!loadPromise) {
        loadPromise = readJson(file, null).then((raw) => {
          state = normalizeState(raw)
          return store
        })
      }
      return loadPromise
    },
    list() {
      return state.machines.slice()
    },
    get(id) {
      return state.machines.find((machine) => machine.id === id)
    },
    byHost(host, port) {
      return state.machines.find((machine) => machine.host === host && machine.port === port)
    },
    async persist() {
      await writeJsonAtomic(file, state, 0o600)
    },
    async saveMachine(input = {}) {
      await store.load()
      const existing = input.id ? store.get(String(input.id)) : undefined
      if (input.id && !existing) throw new InputError('没有这台服务器了，刷新一下页面。', 'NOT_FOUND')
      const normalized = normalizeMachineInput(input, existing)
      const now = new Date().toISOString()
      const id = existing?.id ?? randomUUID()
      const machine = {
        id,
        ...normalized,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }

      if (input.keyUpload && input.keyUpload.text) {
        const saved = await saveKey(dataDir, id, input.keyUpload)
        machine.auth = 'key'
        machine.keySource = 'stored'
        machine.keyPath = ''
        machine.keyFileName = saved.keyFileName
        machine.keyBytes = saved.keyBytes
      }

      // Clearing the file name in the editor is an explicit request to remove
      // the stored credential, not just hide it. Without this the old private
      // key stays on disk and can still be used by the SSH pool.
      if (machine.auth === 'key' && machine.keySource === 'stored' && !machine.keyFileName && !input.keyUpload?.text) {
        await removeKey(dataDir, id)
      }
      if (machine.auth !== 'key' || machine.keySource !== 'stored') {
        await removeKey(dataDir, id)
        if (machine.auth !== 'key') {
          machine.keyFileName = ''
          machine.keyBytes = 0
        }
      }

      if (existing) {
        const index = state.machines.findIndex((item) => item.id === id)
        state.machines[index] = machine
      } else {
        state.machines.push(machine)
      }
      await store.persist()
      return machine
    },
    async removeMachine(id) {
      await store.load()
      const index = state.machines.findIndex((machine) => machine.id === id)
      if (index < 0) return false
      // Remove the credential before committing the list. If unlink fails, keep
      // the machine visible so the user can retry instead of orphaning a key.
      await removeKey(dataDir, id)
      state.machines.splice(index, 1)
      await store.persist()
      return true
    },
  }

  return store
}
