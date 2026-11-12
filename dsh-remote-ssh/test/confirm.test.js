import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CONFIRM_DECLINE,
  CONFIRM_ONCE,
  CONFIRM_TRUST_SESSION,
  assessCommand,
  confirmRiskyCommand,
  confirmTrustLabel,
} from '../lib/confirm.js'

test('irreversible commands are recognised', () => {
  for (const command of [
    'rm -rf /',
    'rm -rf /*',
    'rm -fr /etc',
    'rm -rf /etc/*',
    'rm -rf ~/',
    'rm -rf $HOME',
    'rm -rf /vol1',
    'rm -rf /opt',
    'mkfs.ext4 /dev/sdb1',
    'dd if=/dev/zero of=/dev/sda',
    'shutdown -h now',
    'sudo reboot',
    'systemctl stop sshd',
    'echo "" > /etc/passwd',
    'git reset --hard HEAD~3',
    'chmod -R 777 /',
    'bash -c "rm -rf /etc"',
  ]) {
    assert.equal(assessCommand(command).risky, true, command)
  }
})

test('everyday maintenance stays quiet', () => {
  for (const command of [
    'ls -la',
    'cat /etc/hostname',
    'systemctl restart nginx',
    'systemctl stop dsh-web',
    'systemctl status nginx',
    'df -h',
    'tail -n 50 app.log',
    'rm -rf /tmp/build',
    'rm -rf ./dist',
    'rm -rf /root/.dsh/upgrade',
    'rm -f /root/.dsh/upgrade/result.txt',
    'chmod +x /root/.dsh/bin/dsh-upgrade',
    'ln -sfn /root/.dsh/bin/dsh-upgrade /usr/local/bin/dsh-upgrade',
    'python3 - <<\'PY\'\nimport os\nos.system("rm -rf /tmp/build")\nprint("rm -rf /etc")\nPY',
    'cat > /etc/systemd/system/dsh-upgrade-recover.service <<\'EOF\'\n[Unit]\nDescription=recover\nEOF',
    'systemctl enable dsh-upgrade-recover.service',
  ]) {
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
  const base = { agent: {}, command: 'rm -rf /etc', reason: '会删掉系统目录。' }
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(CONFIRM_ONCE) })).status, 'yes')
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(CONFIRM_DECLINE) })).status, 'no')
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx('随便选的') })).status, 'no')
  assert.equal((await confirmRiskyCommand({ ...base, ctx: { get: () => undefined } })).status, 'unavailable')

  const aborted = Object.assign(new Error('aborted'), { code: 'ASK_ABORTED' })
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(aborted) })).status, 'no')

  const broken = Object.assign(new Error('boom'), { code: 'WHATEVER' })
  assert.equal((await confirmRiskyCommand({ ...base, ctx: fakeCtx(broken) })).status, 'unavailable')
})

test('trust answers report which window to remember', async () => {
  const base = { agent: {}, command: 'rm -rf /etc', reason: '会删掉系统目录。', trustMinutes: 15 }
  const machine = await confirmRiskyCommand({ ...base, ctx: fakeCtx(confirmTrustLabel(15)) })
  assert.equal(machine.status, 'yes')
  assert.equal(machine.trust, 'machine')

  const session = await confirmRiskyCommand({ ...base, ctx: fakeCtx(CONFIRM_TRUST_SESSION) })
  assert.equal(session.status, 'yes')
  assert.equal(session.trust, 'session')

  const once = await confirmRiskyCommand({ ...base, ctx: fakeCtx(CONFIRM_ONCE) })
  assert.equal(once.status, 'yes')
  assert.equal(once.trust, undefined)
})
