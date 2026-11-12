import { API_PREFIX, MAX_BODY_BYTES } from './config.js'
import { listDirectories, normalizeRemotePath } from './dirs.js'
import { removeKey } from './keys.js'

function sendJson(res, code, body) {
  const text = JSON.stringify(body)
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

function methodNotAllowed(res, allowed) {
  res.writeHead(405, { allow: allowed.join(', '), 'content-type': 'text/plain; charset=utf-8' })
  res.end('Method Not Allowed')
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function isLoopbackHost(hostHeader) {
  const value = String(hostHeader ?? '').trim().toLowerCase()
  if (!value) return false
  const host = value.startsWith('[') ? value.slice(1, value.indexOf(']')) : value.split(':')[0]
  return host === '127.0.0.1' || host === '::1' || host === 'localhost'
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { code: 'BODY_TOO_LARGE' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { code: 'BAD_JSON' }))
      }
    })
    req.on('error', reject)
  })
}

export function guard(ctx, req, res) {
  const connection = ctx.get('connection')
  let rejection
  if (typeof connection?.requestRejection === 'function') {
    try {
      rejection = connection.requestRejection({ headers: req.headers })
    } catch {
      rejection = 403
    }
  } else if (
    req.headers['sec-fetch-site'] === 'cross-site' ||
    !sameOrigin(req) ||
    !isLoopbackHost(req.headers.host)
  ) {
    rejection = 403
  }
  if (rejection !== undefined) {
    res.writeHead(rejection, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(rejection === 401 ? 'unauthorized' : 'forbidden')
    return false
  }
  return true
}

function statusFor(error) {
  switch (error?.code) {
    case 'HOSTKEY_MISMATCH':
    case 'NEED_PASSWORD':
    case 'NEED_CODE':
    case 'NEED_PASSPHRASE':
    case 'AUTH_FAILED':
      return 409
    case 'NOT_A_DIRECTORY':
    case 'PERMISSION_DENIED':
    case 'INVALID_ADDRESS':
    case 'INVALID_PORT':
    case 'INVALID_INPUT':
    case 'INVALID_KEY_PATH':
    case 'INVALID_USERNAME':
    case 'KEY_INVALID':
    case 'KEY_TOO_LARGE':
    case 'BAD_JSON':
    case 'BODY_TOO_LARGE':
      return 400
    case 'NOT_FOUND':
    case 'MACHINE_MISSING':
      return 404
    case 'KEY_MISSING':
    case 'KEY_UNREADABLE':
    case 'NO_AGENT':
      return 400
    case 'KEY_DELETE_FAILED':
    case 'PASSWORD_KEY_INVALID':
    case 'PASSWORD_STORE_FAILED':
    case 'PASSWORD_STORE_NOT_LOADED':
    case 'PASSWORD_DECRYPT_FAILED':
      return 500
    case 'SSH_CLOSED':
      return 409
    case 'WORKSPACE_UNAVAILABLE':
    case 'WORKSPACE_CREATE_FAILED':
      return 503
    default:
      return 502
  }
}

const USER_CODES = new Set([
  'HOSTKEY_MISMATCH',
  'NEED_PASSWORD',
  'NEED_CODE',
  'NEED_PASSPHRASE',
  'NOT_A_DIRECTORY',
  'PERMISSION_DENIED',
  'INVALID_ADDRESS',
  'INVALID_PORT',
  'INVALID_INPUT',
  'INVALID_KEY_PATH',
  'INVALID_USERNAME',
  'KEY_INVALID',
  'KEY_TOO_LARGE',
  'KEY_MISSING',
  'KEY_UNREADABLE',
  'KEY_DELETE_FAILED',
  'PASSWORD_KEY_INVALID',
  'PASSWORD_STORE_FAILED',
  'PASSWORD_STORE_NOT_LOADED',
  'PASSWORD_DECRYPT_FAILED',
  'BAD_JSON',
  'BODY_TOO_LARGE',
  'NOT_FOUND',
  'MACHINE_MISSING',
  'SSH_CLOSED',
  'NO_AGENT',
  'AUTH_FAILED',
  'CONNECT_REFUSED',
  'CONNECT_TIMEOUT',
  'DNS_FAILED',
  'SSH_FAILED',
  'WORKSPACE_UNAVAILABLE',
  'WORKSPACE_CREATE_FAILED',
])

function sendError(res, error) {
  const known = USER_CODES.has(error?.code)
  const message = known
    ? error?.userMessage ?? error?.message
    : '这台服务器没有响应，再试一次；还不行就检查地址和登录方式。'
  sendJson(res, statusFor(error), { ok: false, code: error?.code ?? 'INTERNAL', error: String(message ?? '出错了，再试一次。') })
}

function publicMachine(machine, { workspaces, pool, secrets }) {
  const status = pool.stateOf(machine.id)
  const secret = secrets.get(machine.id)
  let needs = 'none'
  if (status !== 'connected') {
    if (machine.auth === 'password' && !secret?.password) needs = 'password'
    else if (machine.auth === 'key' && machine.keySource === 'stored' && !machine.keyFileName) needs = 'key'
  }
  return {
    id: machine.id,
    name: machine.name,
    host: machine.host,
    port: machine.port,
    username: machine.username,
    auth: machine.auth,
    keySource: machine.keySource,
    keyPath: machine.keyPath,
    keyFileName: machine.keyFileName,
    keyBytes: machine.keyBytes,
    rememberPassword: machine.rememberPassword === true,
    createdAt: machine.createdAt,
    updatedAt: machine.updatedAt,
    status,
    needs,
    workspaces: workspaces.list(machine.id).map((binding) => ({
      workspaceId: binding.workspaceId,
      title: binding.title,
      remoteRoot: binding.remoteRoot,
      localDir: binding.localDir,
    })),
  }
}

export function registerRoutes(ctx, { dataDir, store, secrets, passwords, pool, workspaces, hostkey, audit, config }) {
  const disposers = []
  const pendingTrust = new Set()
  const homes = new Map()
  const storedPasswords = passwords ?? { async set() {}, async remove() {} }

  const origin = ctx.get('webServer')?.getOrigin?.()
  let loopbackOnly = true
  if (typeof origin === 'string' && origin) {
    try {
      let host = new URL(origin).hostname
      host = host.replace(/^\[|\]$/g, '')
      loopbackOnly = host === '127.0.0.1' || host === '::1' || host === 'localhost'
    } catch {
      loopbackOnly = false
    }
  }

  function secretFor(machine) {
    return secrets.get(machine.id) ?? {}
  }

  async function requireMachine(id) {
    const machine = store.get(String(id ?? ''))
    if (!machine) throw Object.assign(new Error('没有这台服务器了，刷新一下页面。'), { code: 'NOT_FOUND' })
    return machine
  }

  async function homeOf(machine) {
    const cached = homes.get(machine.id)
    if (cached) return cached
    const info = await pool.test(machine, secretFor(machine))
    homes.set(machine.id, info.home)
    return info.home
  }

  function requireUsableSecret(machine, action) {
    const secret = secretFor(machine)
    if (machine.auth === 'password' && !secret.password) {
      throw Object.assign(new Error(`先点「连接」，再${action}。`), { code: 'NEED_PASSWORD' })
    }
    return secret
  }

  const add = (method, suffix, handler) => {
    disposers.push(
      ctx.webServer.register({
        kind: 'exact',
        path: `${API_PREFIX}${suffix}`,
        handler: (req, res) => {
          if (req.method !== method) return methodNotAllowed(res, [method])
          if (!guard(ctx, req, res)) return undefined
          return handler(req, res)
        },
      }),
    )
  }

  add('GET', '/state', async (req, res) => {
    try {
      sendJson(res, 200, {
        ok: true,
        version: 1,
        localOnlyWarning: !loopbackOnly,
        machines: store.list().map((machine) => publicMachine(machine, { workspaces, pool, secrets })),
      })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('POST', '/machines', async (req, res) => {
    try {
      const body = await readJson(req)
      if (body.action === 'delete') {
        const machine = await requireMachine(body.id)
        if (body.deleteWorkspaces === true) {
          for (const binding of workspaces.list(machine.id)) await workspaces.remove(binding.workspaceId)
        }
        await pool.disconnect(machine.id)
        secrets.delete(machine.id)
        homes.delete(machine.id)
        await storedPasswords.remove(machine.id)
        await store.removeMachine(machine.id)
        return sendJson(res, 200, { ok: true, removed: true })
      }

      if (body.action === 'removeKey') {
        const target = await requireMachine(body.id)
        await removeKey(dataDir, target.id)
        await store.saveMachine({ id: target.id, keyFileName: '', keyBytes: 0 })
        return sendJson(res, 200, { ok: true })
      }

      const machine = await store.saveMachine({
        ...(body.machine ?? {}),
        keyUpload: body.machine?.keyUpload,
      })
      if (body.machine?.password) {
        secrets.set(machine.id, { ...secretFor(machine), password: String(body.machine.password) })
      }
      if (machine.auth !== 'password' || machine.rememberPassword !== true) {
        await storedPasswords.remove(machine.id)
      }
      homes.delete(machine.id)
      return sendJson(res, 200, { ok: true, machine: publicMachine(machine, { workspaces, pool, secrets }) })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('POST', '/connect', async (req, res) => {
    const startedAt = Date.now()
    let enteredPassword = null
    try {
      const body = await readJson(req)
      const machine = await requireMachine(body.machineId)
      enteredPassword = typeof body.password === 'string' ? body.password : null
      const secret = { ...secretFor(machine) }
      if (enteredPassword !== null) secret.password = enteredPassword
      if (typeof body.code === 'string') secret.code = body.code
      if (typeof body.keyPassphrase === 'string') secret.passphrase = body.keyPassphrase
      if (body.trustHostKey === true || pendingTrust.has(machine.id)) secret.trustHostKey = true
      if (machine.auth === 'password' && !secret.password) {
        throw Object.assign(new Error('这台服务器需要密码。'), { code: 'NEED_PASSWORD' })
      }

      let info
      try {
        info = await pool.test(machine, secret)
      } catch (error) {
        // Keep only the intermediate state that the follow-up dialog needs
        // (code / passphrase / host-key trust). A rejected password must not
        // stay in memory, otherwise /state stops advertising "needs password"
        // and the UI can never open the password prompt again.
        if (['NEED_CODE', 'NEED_PASSPHRASE', 'HOSTKEY_MISMATCH'].includes(error?.code)) {
          secrets.set(machine.id, secret)
        } else {
          secrets.delete(machine.id)
        }
        if (error?.code === 'AUTH_FAILED' && machine.auth === 'password' && enteredPassword) {
          await storedPasswords.remove(machine.id).catch(() => {})
        }
        audit.record({
          action: 'connect',
          machineId: machine.id,
          host: machine.host,
          outcome: 'error',
          code: error?.code ?? 'UNKNOWN',
          durationMs: Date.now() - startedAt,
        })
        throw error
      }

      secrets.set(machine.id, secret)
      let passwordWarning = ''
      if (machine.auth === 'password') {
        try {
          if (machine.rememberPassword === true) {
            if (enteredPassword) await storedPasswords.set(machine.id, enteredPassword)
          } else {
            await storedPasswords.remove(machine.id)
          }
        } catch {
          // Authentication succeeded. Do not turn a password-save failure into
          // a failed connection; the user can retry saving from the editor.
          passwordWarning = '连接成功，但密码没能保存到本机；下次启动后需要重新输入。'
        }
      }
      pendingTrust.delete(machine.id)
      homes.set(machine.id, info.home)
      audit.record({
        action: 'connect',
        machineId: machine.id,
        host: machine.host,
        outcome: 'ok',
        code: info.code,
        durationMs: Date.now() - startedAt,
      })
      sendJson(res, 200, { ok: true, status: 'connected', home: info.home, hostname: info.hostname, warning: passwordWarning || undefined })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('POST', '/enter', async (req, res) => {
    try {
      const body = await readJson(req)
      const machine = await requireMachine(body.machineId)
      const secret = requireUsableSecret(machine, '进入服务器')
      const home = await homeOf(machine)
      // One workspace per server: the remote root is always the login home, so
      // the sidebar shows a single group named after the machine. The model can
      // still `cd` anywhere through remote_exec's cwd.
      const selectedPath = typeof body.path === 'string' ? body.path.trim() : ''
      const binding = await workspaces.enter({
        machine,
        secret,
        pool,
        home,
        remoteRoot: selectedPath || undefined,
      })
      sendJson(res, 200, {
        ok: true,
        workspaceId: binding.workspaceId,
        title: binding.title,
        remoteRoot: binding.remoteRoot,
        created: binding.created,
      })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('GET', '/ls', async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const machine = await requireMachine(url.searchParams.get('machineId'))
      const secret = requireUsableSecret(machine, '选目录')
      const home = await homeOf(machine)
      const target = normalizeRemotePath(url.searchParams.get('path'), home)
      const listing = await listDirectories(pool, machine, secret, target)
      sendJson(res, 200, { ok: true, ...listing })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('POST', '/workspaces', async (req, res) => {
    try {
      const body = await readJson(req)
      if (body.action !== 'delete') {
        throw Object.assign(new Error('不认识的操作。'), { code: 'INVALID_INPUT' })
      }
      const removed = await workspaces.remove(String(body.workspaceId ?? ''))
      sendJson(res, 200, { ok: true, removed })
    } catch (error) {
      sendError(res, error)
    }
  })

  add('POST', '/trust', async (req, res) => {
    let trustId = ''
    try {
      const body = await readJson(req)
      trustId = String(body.machineId ?? '')
      const machine = await requireMachine(trustId)
      if (!secrets.has(machine.id)) {
        throw Object.assign(new Error('先点「连接」，再确认这台服务器。'), { code: 'NEED_PASSWORD' })
      }
      pendingTrust.add(machine.id)
      const info = await pool.test(machine, { ...secretFor(machine), trustHostKey: true })
      pendingTrust.delete(machine.id)
      homes.set(machine.id, info.home)
      sendJson(res, 200, { ok: true, status: 'connected' })
    } catch (error) {
      pendingTrust.delete(trustId)
      sendError(res, error)
    }
  })

  add('GET', '/audit', async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const limit = Number(url.searchParams.get('limit') ?? 50)
      sendJson(res, 200, { ok: true, entries: await audit.recent(Number.isFinite(limit) ? limit : 50) })
    } catch (error) {
      sendError(res, error)
    }
  })

  return {
    dispose() {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* already removed */
        }
      }
    },
    config,
    dataDir,
    hostkey,
  }
}
