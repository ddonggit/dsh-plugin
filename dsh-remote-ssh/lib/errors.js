/** Map SSH failures to one plain sentence plus one next action (section 2.3). */

export function userError(code, message) {
  const error = new Error(message)
  error.code = code
  error.userMessage = message
  return error
}

function textOf(error) {
  return String(error?.message ?? error?.code ?? error ?? '')
}

export function classifySshError(error, context = {}) {
  const raw = textOf(error)
  const lower = raw.toLowerCase()
  const host = context.host ?? '这台服务器'
  const port = context.port ?? 22

  if (context.stage === 'hostkey' || lower.includes('host denied') || lower.includes('host key verification failed')) {
    return {
      code: 'HOSTKEY_MISMATCH',
      message: '这台服务器和上次连的不一样，可能重装过。如果是你重装的，可以继续。',
    }
  }
  if (error?.code === 'ENOTFOUND' || error?.code === 'EAI_AGAIN' || lower.includes('getaddrinfo')) {
    return { code: 'DNS_FAILED', message: `找不到「${host}」这个地址。检查有没有多打或少打字符。` }
  }
  if (error?.code === 'ECONNREFUSED') {
    return {
      code: 'CONNECT_REFUSED',
      message: `连不上 ${host}:${port}。服务器可能没开机，或者安全组没放行这个端口。`,
    }
  }
  if (error?.code === 'ETIMEDOUT' || error?.code === 'EHOSTUNREACH' || lower.includes('timed out') || lower.includes('timeout')) {
    return {
      code: 'CONNECT_TIMEOUT',
      message: `连不上 ${host}:${port}。服务器可能没开机，或者安全组没放行这个端口。`,
    }
  }
  if (lower.includes('encrypted private') || lower.includes('passphrase') || lower.includes('integrity check failed')) {
    return { code: 'NEED_PASSPHRASE', message: '这把密钥设了密码，填一下就能继续。' }
  }
  if (lower.includes('cannot parse privatekey') || lower.includes('unsupported key') || lower.includes('malformed')) {
    return { code: 'KEY_INVALID', message: '这把密钥读不出来，换一把试试。' }
  }
  if (lower.includes('all configured authentication methods failed') || lower.includes('authentication failed') || lower.includes('permission denied')) {
    return {
      code: 'AUTH_FAILED',
      message: '登录被拒了。检查用户名和密码（Ubuntu 服务器用户名常是 ubuntu）。',
    }
  }
  return { code: 'SSH_FAILED', message: '登录没成功，再试一次；还不行就检查地址和登录方式。' }
}

/** Short, non-secret technical detail for the audit log only. */
export function detailCode(error) {
  const code = error?.code ?? error?.level ?? 'UNKNOWN'
  return String(code).slice(0, 40)
}
