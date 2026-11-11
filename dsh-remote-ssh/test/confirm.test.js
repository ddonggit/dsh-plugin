import assert from 'node:assert/strict'
import test from 'node:test'
import { assessCommand, confirmRiskyCommand } from '../lib/confirm.js'

test('risky commands are recognised', () => {
  for (const command of [
    'rm -rf /var/www/old',
    'rm -fr /tmp/x',
    'mkfs.ext4 /dev/sdb1',
    'dd if=/dev/zero of=/dev/sda',
    'shutdown -h now',
    'sudo systemctl stop nginx',
    'echo "" > /etc/passwd',
    'git reset --hard HEAD~3',
    'chmod -R 777 /',
  ]) {
    assert.equal(assessCommand(command).risky, true, command)
  }
})

test('ordinary commands are not blocked', () => {
  for (const command of ['ls -la', 'cat /etc/hostname', 'systemctl restart nginx', 'systemctl status nginx', 'df -h', 'tail -n 50 app.log']) {
    assert.equal(assessCommand(command).risky, false, command)
  }
})

function fakeCtx(answer) {
  return {
    get(name) {
      if (name !== 'userQuestions') return undefined
      return {
        async ask() {
          if (answer instanceof Error) throw answer
          return { answers: [{ id: 'dsh-remote-ssh-confirm', selected: [answer] }] }
        },
      }
    },
  }
}

test('confirmation accepts only an explicit 执行', async () => {
  const base = { agent: {}, command: 'rm -rf /x', reason: '会删掉文件或目录，删了找不回来。' }
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx('执行') })).status, 'yes')
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx('不要执行') })).status, 'no')
  assert.equal((await confirmRiskyCommand({ ...base, ctx: { get: () => undefined } })).status, 'unavailable')

  const aborted = Object.assign(new Error('aborted'), { code: 'ASK_ABORTED' })
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(aborted) })).status, 'no')

  const broken = Object.assign(new Error('boom'), { code: 'WHATEVER' })
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(broken) })).status, 'unavailable')
})
