import fs from 'node:fs/promises'
import ssh2 from 'ssh2'
import { DEFAULT_TIMEOUT_MS, MAX_OUTPUT_BYTES, MAX_TIMEOUT_MS, MIN_TIMEOUT_MS } from './config.js'
import { classifySshError, detailCode, userError } from './errors.js'
import { readKey } from './keys.js'
import { expandHome } from './settings.js'

const { Client } = ssh2

export function shellQuote(value) {
  const text = String(value ?? '')
  if (text === '') return "''"
  return `'${text.replace(/'/g, `'\\''`)}'`
}

const PASSWORD_PROMPT = /password|passphrase|密码/i

/**
 * One SSH connection per host:port:user, reused by every remote workspace of
 * that machine. Connections are never retried silently: a dropped link removes
 * the entry and the next call reconnects with whatever secret is still in memory.
 */
export function createPool({ dataDir, hostkey, logger }) {
  // One pool entry per configured machine, not per host tuple. Two saved
  // servers may legitimately point at the same host with different accounts or
  // credentials; sharing a client between them would mix identities and make
  // the panel report the second server as permanently disconnected.
  const entries = new Map()
  const pending = new Map()
  const generations = new Map()

  function poolKey(machine) {
    return String(machine.id ?? `${machine.host}:${machine.port}:${machine.username}`)
  }

  function generationOf(key) {
    return generations.get(key) ?? 0
  }

  function connectionSignature(machine) {
    return JSON.stringify([
      machine.host,
      machine.port,
      machine.username,
      machine.auth,
      machine.keySource ?? '',
      machine.keyPath ?? '',
    ])
  }

  async function loadPrivateKey(machine, secret) {
    try {
      if (machine.keySource === 'path') {
        return await fs.readFile(expandHome(machine.keyPath))
      }
      return await readKey(dataDir, machine.id)
    } catch (error) {
      if (error?.code === 'KEY_MISSING') throw error
      throw userError('KEY_UNREADABLE', '密钥文件读不出来，重新选一把。')
    }
  }

  async function connect(machine, secret = {}) {
    const key = poolKey(machine)
    const signature = connectionSignature(machine)
    const generation = generationOf(key)
    const existing = entries.get(key)
    if (existing?.ready && existing.signature === signature) return existing.client
    if (existing) {
      try {
        existing.client.end()
      } catch {
        /* ignore */
      }
      existing.ready = false
      entries.delete(key)
    }

    // Concurrent callers (double click, two workspaces, panel + tool) must share
    // one handshake. Otherwise the later client overwrites the first entry and
    // leaks a live connection.
    const inflight = pending.get(key)
    if (inflight) return inflight

    const task = openConnection(machine, secret, key, signature, generation)
    pending.set(key, task)
    try {
      return await task
    } finally {
      if (pending.get(key) === task) pending.delete(key)
    }
  }

  async function openConnection(machine, secret, key, signature, generation) {
    const config = {
      host: machine.host,
      port: machine.port,
      username: machine.username,
      readyTimeout: 15_000,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 3,
      tryKeyboard: true,
    }

    let mismatch = null
    config.hostVerifier = (hostKey) => {
      const result = hostkey.verify(machine.host, machine.port, hostKey)
      if (result.state !== 'mismatch') return true
      if (!secret.trustHostKey) {
        mismatch = result
        return false
      }
      hostkey.trust(machine.host, machine.port, hostKey)
      return true
    }

    if (machine.auth === 'key') {
      config.privateKey = await loadPrivateKey(machine, secret)
      if (secret.passphrase) config.passphrase = secret.passphrase
    } else if (machine.auth === 'password') {
      if (!secret.password) throw userError('NEED_PASSWORD', '这台服务器需要密码，点「连接」输入一次。')
      config.password = secret.password
    } else if (machine.auth === 'agent') {
      config.agent = process.env.SSH_AUTH_SOCK
      if (!config.agent && process.platform === 'win32') config.agent = '\\\\.\\pipe\\openssh-ssh-agent'
      if (!config.agent) throw userError('NO_AGENT', '这台机器上没有可用的 SSH agent。')
    } else {
      throw userError('BAD_AUTH', '这台服务器的登录方式不对，重新选一次。')
    }

    const client = new Client()
    let needCode = false
    client.on('keyboard-interactive', (name, instructions, lang, prompts, finish) => {
      const list = Array.isArray(prompts) ? prompts : []
      const wantsOther = list.some((prompt) => !PASSWORD_PROMPT.test(String(prompt?.prompt ?? '')))
      if (wantsOther && !secret.code) {
        needCode = true
        try {
          finish(list.map(() => ''))
        } catch {
          /* ignore */
        }
        try {
          client.end()
        } catch {
          /* ignore */
        }
        return
      }
      finish(list.map((prompt) => {
        if (PASSWORD_PROMPT.test(String(prompt?.prompt ?? ''))) return secret.password ?? secret.passphrase ?? ''
        return String(secret.code ?? '')
      }))
    })

    await new Promise((resolve, reject) => {
      let settled = false
      const settle = (error) => {
        if (settled) return
        settled = true
        if (error) reject(error)
        else resolve()
      }
      client.once('ready', () => settle())
      client.once('error', (error) => {
        if (needCode) return settle(userError('NEED_CODE', '这台服务器还要一个动态验证码，填一下。'))
        if (mismatch) {
          return settle(userError('HOSTKEY_MISMATCH', '这台服务器和上次连的不一样，可能重装过。如果是你重装的，可以继续。'))
        }
        const classified = classifySshError(error, { host: machine.host, port: machine.port })
        const wrapped = userError(classified.code, classified.message)
        wrapped.detail = detailCode(error)
        settle(wrapped)
      })
      client.once('close', () => {
        if (entries.get(key)?.client === client) entries.delete(key)
        settle(userError('SSH_CLOSED', '连接断了，重新连接一下。'))
      })
      client.connect(config)
    })

    // The machine may have been deleted while the handshake was in flight.
    // Never publish that late client or it becomes an unreferenced, live SSH
    // session that disconnect() can no longer reach.
    if (generationOf(key) !== generation) {
      try {
        client.end()
      } catch {
        /* ignore */
      }
      throw userError('SSH_CLOSED', '连接已经取消，重新连接一下。')
    }

    const entry = { client, ready: true, machineId: machine.id, signature }
    entries.set(key, entry)
    client.once('close', () => {
      entry.ready = false
      if (entries.get(key) === entry) entries.delete(key)
    })
    logger?.debug?.(`[dsh-remote-ssh] connected ${machine.host}:${machine.port}`)
    return client
  }

  async function ensure(machine, secret) {
    return connect(machine, secret)
  }

  async function run(client, command, timeoutMs, signal) {
    const stdout = []
    const stderr = []
    const state = { bytes: 0, truncated: false, timedOut: false }

    return await new Promise((resolve, reject) => {
      let done = false
      let stream
      let timer

      const cleanup = () => {
        if (timer) clearTimeout(timer)
        signal?.removeEventListener?.('abort', onAbort)
      }
      const finish = (code) => {
        if (done) return
        done = true
        cleanup()
        resolve({
          stdout: stdout.join(''),
          stderr: stderr.join(''),
          code: code ?? null,
          truncated: state.truncated,
          timedOut: state.timedOut,
        })
      }
      const fail = (error) => {
        if (done) return
        done = true
        cleanup()
        reject(error)
      }
      const collect = (chunk, target) => {
        const text = chunk.toString('utf8')
        const room = MAX_OUTPUT_BYTES - state.bytes
        if (room <= 0) {
          state.truncated = true
          return
        }
        if (Buffer.byteLength(text, 'utf8') > room) {
          target.push(text.slice(0, room))
          state.bytes = MAX_OUTPUT_BYTES
          state.truncated = true
          return
        }
        target.push(text)
        state.bytes += Buffer.byteLength(text, 'utf8')
      }
      const stop = () => {
        state.timedOut = true
        try {
          stream?.signal?.('TERM')
        } catch {
          /* ignore */
        }
        setTimeout(() => finish(null), 120)
      }
      function onAbort() {
        stop()
      }

      client.exec(command, (error, nextStream) => {
        if (error) return fail(error)
        stream = nextStream
        stream.on('data', (chunk) => collect(chunk, stdout))
        stream.stderr?.on('data', (chunk) => collect(chunk, stderr))
        stream.once('close', (code) => finish(code))
        stream.once('error', fail)
      })

      timer = setTimeout(stop, timeoutMs)
      timer.unref?.()
      if (signal?.aborted) stop()
      else signal?.addEventListener?.('abort', onAbort, { once: true })
    })
  }

  return {
    ensure,
    async test(machine, secret) {
      const client = await ensure(machine, secret)
      const result = await run(client, 'printf \'%s\\n\' "$HOME"; hostname', 15_000)
      const lines = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      const home = lines.find((line) => line.startsWith('/')) ?? '/'
      const hostname = lines.find((line) => line !== home) ?? machine.host
      return { home, hostname, code: result.code }
    },
    async exec(machine, secret, command, options = {}) {
      const client = await ensure(machine, secret)
      const requested = Number(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Number.isFinite(requested) ? Math.round(requested) : DEFAULT_TIMEOUT_MS))
      return await run(client, command, timeoutMs, options.signal)
    },
    stateOf(machineId) {
      return entries.get(String(machineId))?.ready ? 'connected' : 'idle'
    },
    async disconnect(machineId) {
      const key = String(machineId)
      generations.set(key, generationOf(key) + 1)
      pending.delete(key)
      const entry = entries.get(key)
      if (!entry) return
      try {
        entry.client.end()
      } catch {
        /* ignore */
      }
      entry.ready = false
      entries.delete(key)
    },
    disposeAll() {
      for (const key of new Set([...entries.keys(), ...pending.keys()])) {
        generations.set(key, generationOf(key) + 1)
      }
      pending.clear()
      for (const entry of entries.values()) {
        try {
          entry.client.end()
        } catch {
          /* ignore */
        }
        entry.ready = false
      }
      entries.clear()
    },
  }
}
