import fs from 'node:fs/promises'
import path from 'node:path'
import { MAX_KEY_BYTES, paths } from './config.js'

export class KeyError extends Error {
  constructor(message, code = 'KEY_INVALID') {
    super(message)
    this.name = 'KeyError'
    this.code = code
  }
}

const BEGIN_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const END_RE = /-----END [A-Z0-9 ]*PRIVATE KEY-----/

export function looksLikePrivateKey(text) {
  return typeof text === 'string' && BEGIN_RE.test(text) && END_RE.test(text)
}

export function sanitizeFileName(name) {
  const base = String(name ?? '').split(/[\\/]/).pop() || 'key.pem'
  const cleaned = base.replace(/[^\w.\-]/g, '_').slice(0, 80)
  return cleaned || 'key.pem'
}

/** Store an uploaded private key as a 0600 file next to the plugin data. */
export async function saveKey(dataDir, machineId, upload = {}) {
  const text = String(upload.text ?? '')
  if (!looksLikePrivateKey(text)) {
    throw new KeyError('这个文件读不出来，换成 .pem 或 id_rsa 这种文本密钥。')
  }
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > MAX_KEY_BYTES) {
    throw new KeyError('密钥文件太大了，正常的 .pem 只有几 KB。', 'KEY_TOO_LARGE')
  }
  await fs.mkdir(paths.keysDir(dataDir), { recursive: true, mode: 0o700 })
  const target = paths.keyFile(dataDir, machineId)
  await fs.writeFile(target, text, { mode: 0o600 })
  try {
    await fs.chmod(target, 0o600)
  } catch {
    /* best effort */
  }
  return { keyFileName: sanitizeFileName(upload.name), keyBytes: bytes }
}

export async function readKey(dataDir, machineId) {
  const target = paths.keyFile(dataDir, machineId)
  try {
    const buffer = await fs.readFile(target)
    return buffer
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new KeyError('这台服务器还没有可用的密钥文件。', 'KEY_MISSING')
    }
    throw new KeyError('密钥文件读不出来。', 'KEY_UNREADABLE')
  }
}

export async function removeKey(dataDir, machineId) {
  try {
    await fs.unlink(paths.keyFile(dataDir, machineId))
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw new KeyError('密钥文件删除失败，检查一下数据目录权限。', 'KEY_DELETE_FAILED')
  }
}

export function keyPath(dataDir, machineId) {
  return path.join(dataDir, 'keys', `${machineId}.pem`)
}
