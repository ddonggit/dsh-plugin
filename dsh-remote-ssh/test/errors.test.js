import assert from 'node:assert/strict'
import test from 'node:test'
import { classifySshError } from '../lib/errors.js'

function err(message, code) {
  const error = new Error(message)
  if (code) error.code = code
  return error
}

test('maps DNS failures to a readable sentence', () => {
  const result = classifySshError(err('getaddrinfo ENOTFOUND nope', 'ENOTFOUND'), { host: 'nope', port: 22 })
  assert.equal(result.code, 'DNS_FAILED')
  assert.match(result.message, /找不到/)
})

test('maps refused and timeout to the port sentence', () => {
  for (const code of ['ECONNREFUSED', 'ETIMEDOUT']) {
    const result = classifySshError(err(code, code), { host: '1.2.3.4', port: 22 })
    assert.match(result.message, /连不上 1\.2\.3\.4:22/)
    assert.doesNotMatch(result.message, /ECONNREFUSED|ETIMEDOUT|Error:/)
  }
})

test('maps auth, passphrase and key failures', () => {
  assert.equal(classifySshError(err('All configured authentication methods failed')).code, 'AUTH_FAILED')
  assert.equal(classifySshError(err('Encrypted private OpenSSH key detected, but no passphrase given')).code, 'NEED_PASSPHRASE')
  assert.equal(classifySshError(err('Cannot parse privateKey: Unsupported key format')).code, 'KEY_INVALID')
})

test('maps host key rejection even when the message is generic', () => {
  assert.equal(classifySshError(err('Host denied (verification failed)')).code, 'HOSTKEY_MISMATCH')
  assert.equal(classifySshError(err('boom'), { stage: 'hostkey' }).code, 'HOSTKEY_MISMATCH')
})

test('unknown failures stay vague and never leak internals', () => {
  const result = classifySshError(err('weird internal thing'))
  assert.equal(result.code, 'SSH_FAILED')
  assert.doesNotMatch(result.message, /weird|internal/)
})
