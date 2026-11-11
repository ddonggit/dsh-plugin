import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { paths } from './config.js'
import { ensureDir, readJson, writeJsonAtomic } from './settings.js'

const ALGORITHM = 'aes-256-gcm'
const KEY_BYTES = 32
const IV_BYTES = 12

export class PasswordStoreError extends Error {
  constructor(message, code = 'PASSWORD_STORE_FAILED') {
    super(message)
    this.name = 'PasswordStoreError'
    this.code = code
  }
}

function aadFor(machineId) {
  return Buffer.from(`dsh-remote-ssh:password:${machineId}`, 'utf8')
}

/**
 * Optional remembered SSH passwords. The master key stays on the same host with
 * mode 0600; encrypting at rest protects backups and accidental file reads, but
 * cannot protect against a host that is already fully compromised.
 */
export function createPasswordStore(dataDir) {
  const keyFile = paths.masterKey(dataDir)
  const dataFile = paths.passwords(dataDir)
  let masterKey = null
  let entries = {}

  async function ensureMasterKey() {
    if (masterKey) return masterKey
    await ensureDir(dataDir, 0o700)
    try {
      const existing = await fs.readFile(keyFile)
      if (existing.length !== KEY_BYTES) {
        throw new PasswordStoreError('本机密码存储的密钥损坏了，重新保存一次密码。', 'PASSWORD_KEY_INVALID')
      }
      masterKey = existing
      return masterKey
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }

    const generated = randomBytes(KEY_BYTES)
    try {
      await fs.writeFile(keyFile, generated, { mode: 0o600, flag: 'wx' })
      await fs.chmod(keyFile, 0o600).catch(() => {})
      masterKey = generated
      return masterKey
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      const existing = await fs.readFile(keyFile)
      if (existing.length !== KEY_BYTES) {
        throw new PasswordStoreError('本机密码存储的密钥损坏了，重新保存一次密码。', 'PASSWORD_KEY_INVALID')
      }
      masterKey = existing
      return masterKey
    }
  }

  async function persist() {
    await writeJsonAtomic(dataFile, { version: 1, entries }, 0o600)
  }

  function decrypt(machineId, record) {
    const key = masterKey
    if (!key) throw new PasswordStoreError('密码存储还没有准备好。', 'PASSWORD_STORE_NOT_LOADED')
    try {
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(record.iv, 'base64'))
      decipher.setAAD(aadFor(machineId))
      decipher.setAuthTag(Buffer.from(record.tag, 'base64'))
      const plain = Buffer.concat([decipher.update(Buffer.from(record.ciphertext, 'base64')), decipher.final()])
      return plain.toString('utf8')
    } catch {
      throw new PasswordStoreError('保存的密码读不出来，请在面板里重新输入。', 'PASSWORD_DECRYPT_FAILED')
    }
  }

  return {
    async load() {
      await ensureMasterKey()
      const raw = await readJson(dataFile, null)
      entries = raw && raw.version === 1 && raw.entries && typeof raw.entries === 'object' ? raw.entries : {}
      return this
    },
    async get(machineId) {
      const record = entries[String(machineId)]
      if (!record) return undefined
      return decrypt(machineId, record)
    },
    async set(machineId, password) {
      const key = await ensureMasterKey()
      const id = String(machineId)
      const iv = randomBytes(IV_BYTES)
      const cipher = createCipheriv(ALGORITHM, key, iv)
      cipher.setAAD(aadFor(id))
      const ciphertext = Buffer.concat([cipher.update(String(password), 'utf8'), cipher.final()])
      entries[id] = {
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
      }
      await persist()
      return true
    },
    async remove(machineId) {
      const id = String(machineId)
      if (!Object.hasOwn(entries, id)) return false
      delete entries[id]
      await persist()
      return true
    },
  }
}
