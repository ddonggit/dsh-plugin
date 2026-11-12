window.__ModuleLoader__.load({
  id: 'dsh-remote-ssh',

  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const PANEL_ID = 'remote'
    const NS = 'dsh-remote-ssh'
    const API = '/plugins/dsh-remote-ssh/api'
    const EXAMPLES = ['看看磁盘还剩多少空间', '网站为什么打不开', '最近有什么报错']
    const AUTH_CODES = ['NEED_PASSWORD', 'NEED_CODE', 'NEED_PASSPHRASE', 'HOSTKEY_MISMATCH']

    let services = null

    // ---------------------------------------------------------------- locale
    const ZH = {
      'panel.title': '远程服务器',
      'panel.subtitle': '连上你自己的服务器，让 AI 在上面干活',
      'panel.add': '添加服务器',
      'panel.refresh': '刷新',
      'panel.empty.title': '还没有服务器',
      'panel.empty.desc': '添加一台之后，这里会显示它的连接状态，对话里也能让 AI 在上面跑命令。',
      'panel.status.connected': '已连接',
      'panel.status.idle': '未连接',
      'panel.status.password': '需要密码',
      'panel.status.key': '需要密钥文件',
      'panel.action.enter': '进入',
      'panel.action.directory': '选择目录',
      'panel.action.connect': '连接',
      'panel.action.chooseKey': '选择密钥',
      'panel.action.edit': '编辑',
      'panel.action.delete': '删除',
      'panel.action.open': '打开',
      'panel.workspaces': '远程工作区',
      'panel.recent': '最近操作',
      'panel.recent.empty': '还没有操作记录。进入服务器后让 AI 跑命令，这里会出现记录。',
      'panel.localOnly': '这台 DSH 没有设密码，和你在同一个网络的人可能打开它，并用你的服务器。',
      'panel.loadError': '读不到服务器列表，点重试。',
      'panel.audit.ok': '成功',
      'panel.audit.error': '失败',
      'panel.audit.cancelled': '已取消',
      'panel.audit.exec': '执行命令',
      'panel.audit.connect': '连接',
      'form.add.title': '添加服务器',
      'form.edit.title': '编辑服务器',
      'form.name': '名字',
      'form.name.hint': '可留空，默认用地址',
      'form.address': '地址',
      'form.address.hint': '域名或 IP，不带空格',
      'form.username': '用户名',
      'form.auth': '登录方式',
      'form.auth.password': '密码',
      'form.auth.key': '密钥文件',
      'form.password': '登录密码',
      'form.password.hint': '默认只保存在内存；勾选下面选项后加密保存在本机。',
      'form.rememberPassword': '记住密码',
      'form.rememberPassword.hint': '加密保存在本机，DSH 重启后不用再输。',
      'form.key': '密钥文件',
      'form.key.choose': '选择文件',
      'form.key.drop': '或把 .pem 拖进来',
      'form.key.hint': '阿里云、腾讯云下载的 .pem 就是这种，打开是一段以 -----BEGIN 开头的文字。',
      'form.key.remove': '删除',
      'form.passphrase': '密钥密码',
      'form.passphrase.hint': '密钥没设密码就留空',
      'form.advanced': '高级',
      'form.advanced.hide': '收起高级',
      'form.port': '端口',
      'form.port.hint': '默认 22',
      'form.keyPath': '密钥路径',
      'form.keyPath.hint': '用这台电脑上已有的密钥文件',
      'form.keySource.toPath': '用本机已有的密钥路径',
      'form.keySource.toUpload': '改成上传密钥文件',
      'form.submit': '保存并连接',
      'form.submit.busy': '正在连接…',
      'form.cancel': '取消',
      'form.required': '地址和用户名要填。',
      'form.bigKey': '密钥文件太大了，正常的 .pem 只有几 KB。',
      'form.badKey': '这个文件读不出来，换成 .pem 或 id_rsa 这种文本密钥。',
      'dir.title': '选择远程目录',
      'dir.desc': '在哪个目录进入，就会为它创建一个独立的远程工作区。',
      'dir.path': '目录',
      'dir.up': '上一级',
      'dir.enter': '在这里进入',
      'dir.loading': '正在读取目录…',
      'dir.empty': '这里没有子目录。',
      'dir.truncated': '目录太多，只显示前 200 个。',
      'dir.refresh': '重新读取',
      'auth.password.title': '输入登录密码',
      'auth.password.desc': '只保存在内存，DSH 重启后要再输一次。',
      'auth.code.title': '还要一个动态验证码',
      'auth.code.desc': '输入手机上的 6 位数字。',
      'auth.passphrase.title': '这把密钥设了密码',
      'auth.passphrase.desc': '输入密钥的密码。',
      'auth.trust.title': '这台服务器和上次连的不一样',
      'auth.trust.desc': '可能是重装过。如果是你重装的，可以继续；不确定就先别连。',
      'auth.continue': '继续',
      'auth.trust.continue': '继续连接',
      'auth.cancel': '取消',
      'confirm.delete.title': '删掉这台服务器？',
      'confirm.delete.desc': '删掉后要重新添加才能再用，聊天记录会留着。',
      'confirm.delete.withWorkspaces': '它下面还有远程工作区，删掉后打不开。',
      'confirm.delete.only': '只删服务器',
      'confirm.delete.all': '删除服务器和它的工作区',
      'confirm.cancel': '取消',
      'notice.entered': '已进入',
      'notice.hint': '直接在右边的对话里说要做什么，比如：',
      'notice.copy': '复制',
      'notice.copied': '已复制',
      'error.retry': '重试',
      'error.dismiss': '知道了',
      'tool.title': '远程命令',
      'tool.running': '运行中…',
      'tool.ok': '成功',
      'tool.fail': '失败',
      'tool.exit': '退出码',
      'tool.copy': '复制命令',
      'tool.empty': '这条命令没有输出。',
      'tool.truncated': '输出已截断',
      'tool.expand': '展开输出',
      'tool.collapse': '收起输出',
      'badge.remote': '远程服务器',
      'common.loading': '正在打开…',
    }

    const EN = {
      'panel.title': 'Remote servers',
      'panel.subtitle': 'Connect your own servers and let the agent work on them',
      'panel.add': 'Add server',
      'panel.refresh': 'Refresh',
      'panel.empty.title': 'No servers yet',
      'panel.empty.desc': 'Add one and this page shows its connection state; the conversation can run commands on it.',
      'panel.status.connected': 'Connected',
      'panel.status.idle': 'Disconnected',
      'panel.status.password': 'Password needed',
      'panel.status.key': 'Key file needed',
      'panel.action.enter': 'Open',
      'panel.action.directory': 'Choose folder',
      'panel.action.connect': 'Connect',
      'panel.action.chooseKey': 'Choose key',
      'panel.action.edit': 'Edit',
      'panel.action.delete': 'Delete',
      'panel.action.open': 'Open',
      'panel.workspaces': 'Remote workspaces',
      'panel.recent': 'Recent activity',
      'panel.recent.empty': 'Nothing yet. Run a command from a remote session and it shows up here.',
      'panel.localOnly': 'This DSH has no password; anyone on your network may open it and use your servers.',
      'panel.loadError': 'Could not load servers. Retry.',
      'panel.audit.ok': 'Succeeded',
      'panel.audit.error': 'Failed',
      'panel.audit.cancelled': 'Cancelled',
      'panel.audit.exec': 'Command',
      'panel.audit.connect': 'Connect',
      'form.add.title': 'Add server',
      'form.edit.title': 'Edit server',
      'form.name': 'Name',
      'form.name.hint': 'Optional; the address is used when empty',
      'form.address': 'Address',
      'form.address.hint': 'Hostname or IP',
      'form.username': 'User',
      'form.auth': 'Sign in with',
      'form.auth.password': 'Password',
      'form.auth.key': 'Key file',
      'form.password': 'Password',
      'form.password.hint': 'Kept in memory by default; check the option below to encrypt it on this machine.',
      'form.rememberPassword': 'Remember password',
      'form.rememberPassword.hint': 'Encrypted on this machine; no need to re-enter after DSH restarts.',
      'form.key': 'Key file',
      'form.key.choose': 'Choose file',
      'form.key.drop': 'or drop a .pem here',
      'form.key.hint': 'The .pem you downloaded from a cloud console: text starting with -----BEGIN.',
      'form.key.remove': 'Remove',
      'form.passphrase': 'Key passphrase',
      'form.passphrase.hint': 'Leave empty when the key has none',
      'form.advanced': 'Advanced',
      'form.advanced.hide': 'Hide advanced',
      'form.port': 'Port',
      'form.port.hint': 'Defaults to 22',
      'form.keyPath': 'Key path',
      'form.keyPath.hint': 'Use a key file already on this computer',
      'form.keySource.toPath': 'Use a local key path instead',
      'form.keySource.toUpload': 'Upload a key file instead',
      'form.submit': 'Save and connect',
      'form.submit.busy': 'Connecting…',
      'form.cancel': 'Cancel',
      'form.required': 'Address and user are required.',
      'form.bigKey': 'That key file is too large; a normal .pem is a few KB.',
      'form.badKey': 'Cannot read that file; use a text key such as .pem or id_rsa.',
      'dir.title': 'Choose a remote folder',
      'dir.desc': 'Opening a folder creates a separate remote workspace for it.',
      'dir.path': 'Folder',
      'dir.up': 'Parent folder',
      'dir.enter': 'Open this folder',
      'dir.loading': 'Reading folders…',
      'dir.empty': 'No subfolders here.',
      'dir.truncated': 'Too many folders; only the first 200 are shown.',
      'dir.refresh': 'Reload',
      'auth.password.title': 'Enter the login password',
      'auth.password.desc': 'Kept in memory only; asked again after DSH restarts.',
      'auth.code.title': 'One more code',
      'auth.code.desc': 'Enter the 6-digit code from your phone.',
      'auth.passphrase.title': 'This key has a passphrase',
      'auth.passphrase.desc': 'Enter the passphrase for the key.',
      'auth.trust.title': 'This server is not the one from last time',
      'auth.trust.desc': 'It may have been reinstalled. Continue only if you did that.',
      'auth.continue': 'Continue',
      'auth.trust.continue': 'Connect anyway',
      'auth.cancel': 'Cancel',
      'confirm.delete.title': 'Delete this server?',
      'confirm.delete.desc': 'You will need to add it again. Chats are kept.',
      'confirm.delete.withWorkspaces': 'Its remote workspaces will stop opening.',
      'confirm.delete.only': 'Delete server only',
      'confirm.delete.all': 'Delete server and workspaces',
      'confirm.cancel': 'Cancel',
      'notice.entered': 'Opened',
      'notice.hint': 'Ask in the conversation, for example:',
      'notice.copy': 'Copy',
      'notice.copied': 'Copied',
      'error.retry': 'Retry',
      'error.dismiss': 'Dismiss',
      'tool.title': 'Remote command',
      'tool.running': 'Running…',
      'tool.ok': 'Succeeded',
      'tool.fail': 'Failed',
      'tool.exit': 'exit',
      'tool.copy': 'Copy command',
      'tool.empty': 'No output.',
      'tool.truncated': 'Output truncated',
      'tool.expand': 'Show output',
      'tool.collapse': 'Hide output',
      'badge.remote': 'Remote server',
      'common.loading': 'Opening…',
    }

    // ------------------------------------------------------------- utilities
    async function api(path, options = {}) {
      const res = await fetch(API + path, {
        ...options,
        headers: { 'content-type': 'application/json', ...(options.headers || {}) },
      })
      let data = null
      try {
        data = await res.json()
      } catch {
        data = null
      }
      if (!res.ok || data?.ok === false) {
        const error = new Error(data?.error || '出错了，再试一次。')
        error.code = data?.code
        throw error
      }
      return data || {}
    }

    function text(t, key) {
      return typeof t === 'function' ? t(key) : key
    }

    function statusKey(machine) {
      if (machine.status === 'connected') return 'panel.status.connected'
      if (machine.needs === 'password') return 'panel.status.password'
      if (machine.needs === 'key') return 'panel.status.key'
      return 'panel.status.idle'
    }

    function dotState(machine) {
      if (machine.status === 'connected') return 'connected'
      if (machine.needs === 'password' || machine.needs === 'key') return 'warn'
      return 'idle'
    }

    function clock(value) {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function seconds(ms) {
      if (!Number.isFinite(ms) || ms < 0) return ''
      if (ms < 1000) return `${Math.round(ms)}ms`
      return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`
    }

    function copy(textValue) {
      try {
        return Promise.resolve(navigator.clipboard?.writeText?.(textValue)).catch(() => {})
      } catch {
        return Promise.resolve()
      }
    }

    function commandOf(block) {
      try {
        if (block?.phase === 'start') return String(JSON.parse(block.argsRaw || '{}').command || '')
        if (block?.call?.argsRaw) return String(JSON.parse(block.call.argsRaw).command || '')
      } catch {
        /* args may be incomplete */
      }
      return ''
    }

    function outputOf(block) {
      if (!block || !Array.isArray(block.content)) return ''
      const parts = []
      for (const item of block.content) {
        if (item && item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
      }
      return parts.join('\n')
    }

    function exitOf(output) {
      const match = /\[exit code: (\d+|unknown)\]/i.exec(output)
      if (!match) return null
      return match[1] === 'unknown' ? null : Number(match[1])
    }

    function cleanOutput(output) {
      return output
        .replace(/\[exit code: (\d+|unknown)\]\n?/gi, '')
        .replace(/\[输出已截断\]\n?/g, '')
        .trimEnd()
    }

    // --------------------------------------------------------- shared state
    // One poller feeds the panel, the sidebar badge and the tool card. It only
    // runs while something is mounted and pauses when the page is hidden.
    const store = {
      snapshot: null,
      listeners: new Set(),
      timer: null,
      inflight: null,
      key: '',
      subscribe(listener) {
        this.listeners.add(listener)
        if (this.listeners.size === 1) this.start()
        return () => {
          this.listeners.delete(listener)
          if (!this.listeners.size) this.stop()
        }
      },
      emit() {
        for (const listener of this.listeners) listener(this.snapshot)
      },
      start() {
        if (this.timer) return
        void this.refresh()
        this.timer = setInterval(() => {
          if (document.visibilityState === 'visible') void this.refresh()
        }, 5000)
      },
      stop() {
        if (this.timer) clearInterval(this.timer)
        this.timer = null
      },
      async refresh() {
        if (this.inflight) return this.inflight
        this.inflight = api('/state')
          .then((data) => {
            const next = JSON.stringify(data)
            this.snapshot = data
            if (next !== this.key) {
              this.key = next
              this.emit()
            }
            return data
          })
          .catch(() => {
            if (!this.snapshot) {
              this.snapshot = { machines: [], loadError: true }
              this.emit()
            }
            return null
          })
          .finally(() => {
            this.inflight = null
          })
        return this.inflight
      },
    }

    function useRemoteState() {
      const [snapshot, setSnapshot] = useState(store.snapshot)
      useEffect(() => store.subscribe(setSnapshot), [])
      return snapshot
    }

    function bindingForWorkspace(snapshot, workspaceId) {
      if (!snapshot || !workspaceId) return null
      for (const machine of snapshot.machines || []) {
        for (const workspace of machine.workspaces || []) {
          if (workspace.workspaceId === workspaceId) return { machine, workspace }
        }
      }
      return null
    }

    function machineForCwd(snapshot, cwd) {
      if (!snapshot || !cwd) return null
      for (const machine of snapshot.machines || []) {
        for (const workspace of machine.workspaces || []) {
          if (workspace.localDir === cwd) return machine
        }
      }
      return null
    }

    // ------------------------------------------------------------- dialogs
    const dialogStore = {
      current: null,
      listeners: new Set(),
      set(next) {
        this.current = next
        for (const listener of this.listeners) listener(next)
      },
      close() {
        this.set(null)
      },
      subscribe(listener) {
        this.listeners.add(listener)
        listener(this.current)
        return () => this.listeners.delete(listener)
      },
    }

    function useDialog() {
      const [dialog, setDialog] = useState(dialogStore.current)
      useEffect(() => dialogStore.subscribe(setDialog), [])
      return dialog
    }

    // ---------------------------------------------------------------- icons
    function IconServer({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }),
        h('rect', { x: 3, y: 14, width: 18, height: 6, rx: 2 }),
        h('circle', { cx: 6.6, cy: 7.5, r: 0.8, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 6.6, cy: 17, r: 0.8, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function IconPlus({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M12 5v14M5 12h14' }),
      )
    }

    function IconRefresh({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M20 11a8 8 0 1 0-2.3 5.7' }),
        h('path', { d: 'M20 5v6h-6' }),
      )
    }

    function IconEdit({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M4 20h4l10-10-4-4L4 16v4z' }),
        h('path', { d: 'M13.5 6.5 17.5 10.5' }),
      )
    }

    function IconTrash({ size = 16 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M4 7h16M10 4h4M6 7l1 13h10l1-13' }),
      )
    }

    function IconChevron({ size = 14 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'm6 9 6 6 6-6' }),
      )
    }

    function IconCheck({ size = 12 }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'm5 13 4 4L19 7' }),
      )
    }

    // --------------------------------------------------------------- atoms
    function Btn({ kind = 'secondary', busy = false, children, ...rest }) {
      return h(
        'button',
        {
          type: 'button',
          className: `dsh-remote-ssh-btn dsh-remote-ssh-btn-${kind}`,
          ...rest,
        },
        busy ? h('span', { className: 'dsh-remote-ssh-spinner', 'aria-hidden': 'true' }) : null,
        children,
      )
    }

    function IconBtn({ label, children, ...rest }) {
      return h('button', { type: 'button', className: 'dsh-remote-ssh-icon-btn', 'aria-label': label, title: label, ...rest }, children)
    }

    function Field({ label, hint, children }) {
      return h(
        'div',
        { className: 'dsh-remote-ssh-field' },
        h('span', { className: 'dsh-remote-ssh-field-label' }, label),
        children,
        hint ? h('span', { className: 'dsh-remote-ssh-field-hint' }, hint) : null,
      )
    }

    function Empty({ title, desc, action }) {
      return h(
        'div',
        { className: 'dsh-remote-ssh-empty' },
        h('div', { className: 'dsh-remote-ssh-empty-icon' }, h(IconServer, { size: 24 })),
        h('h2', { className: 'dsh-remote-ssh-empty-title' }, title),
        h('p', { className: 'dsh-remote-ssh-empty-desc' }, desc),
        action || null,
      )
    }

    // --------------------------------------------------------------- panel
    function Panel({ t }) {
      const state = useRemoteState()
      const [error, setError] = useState('')
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [audit, setAudit] = useState(null)
      const machines = state?.machines || []
      const connected = machines.filter((machine) => machine.status === 'connected').length

      useEffect(() => {
        let alive = true
        api('/audit?limit=8')
          .then((data) => {
            if (alive) setAudit(Array.isArray(data.entries) ? data.entries : [])
          })
          .catch(() => {})
        return () => {
          alive = false
        }
      }, [state])

      const openForm = useCallback((machine) => {
        dialogStore.set({ kind: 'form', machine: machine || null, onDone: () => void store.refresh() })
      }, [])

      const openAuth = useCallback((machine, code, after) => {
        dialogStore.set({ kind: 'auth', machine, code, after })
      }, [])

      const enter = useCallback(
        async (machine, path) => {
          setBusy(machine.id)
          setError('')
          try {
            if (machine.status !== 'connected') {
              await api('/connect', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
            }
            const payload = { machineId: machine.id }
            if (path) payload.path = path
            const data = await api('/enter', { method: 'POST', body: JSON.stringify(payload) })
            setNotice({ title: data.title })
            const ui = services?.uiWorkspace
            if (ui?.connectWorkspace) {
              try {
                await ui.connectWorkspace(data.workspaceId)
              } catch {
                setNotice({ title: data.title, fallback: true })
              }
            }
            await store.refresh()
          } catch (e) {
            if (AUTH_CODES.includes(e.code)) openAuth(machine, e.code, () => enter(machine, path))
            else if (e.code === 'AUTH_FAILED' && machine.auth === 'password') openAuth(machine, 'NEED_PASSWORD', () => enter(machine, path))
            else if (['KEY_MISSING', 'KEY_UNREADABLE', 'KEY_INVALID'].includes(e.code)) openForm(machine)
            else setError(e.message)
          } finally {
            setBusy('')
          }
        },
        [openAuth],
      )

      const connect = useCallback(
        async (machine) => {
          setBusy(machine.id)
          setError('')
          try {
            await api('/connect', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
            await store.refresh()
          } catch (e) {
            if (AUTH_CODES.includes(e.code)) openAuth(machine, e.code, () => connect(machine))
            else if (e.code === 'AUTH_FAILED' && machine.auth === 'password') openAuth(machine, 'NEED_PASSWORD', () => connect(machine))
            else if (['KEY_MISSING', 'KEY_UNREADABLE', 'KEY_INVALID'].includes(e.code)) openForm(machine)
            else setError(e.message)
          } finally {
            setBusy('')
          }
        },
        [openAuth, openForm],
      )

      const openDirectory = useCallback(
        async (machine) => {
          setBusy(machine.id)
          setError('')
          try {
            if (machine.status !== 'connected') {
              await api('/connect', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
              await store.refresh()
            }
            dialogStore.set({
              kind: 'directory',
              machine,
              onPick: (path) => {
                dialogStore.close()
                void enter(machine, path)
              },
            })
          } catch (e) {
            if (AUTH_CODES.includes(e.code)) openAuth(machine, e.code, () => openDirectory(machine))
            else if (e.code === 'AUTH_FAILED' && machine.auth === 'password') openAuth(machine, 'NEED_PASSWORD', () => openDirectory(machine))
            else if (['KEY_MISSING', 'KEY_UNREADABLE', 'KEY_INVALID'].includes(e.code)) openForm(machine)
            else setError(e.message)
          } finally {
            setBusy('')
          }
        },
        [enter, openAuth, openForm],
      )

      const primary = (machine) => {
        if (machine.needs === 'key') {
          return h(Btn, { kind: 'primary', onClick: () => openForm(machine) }, text(t, 'panel.action.chooseKey'))
        }
        if (machine.status === 'connected') {
          return h(
            Btn,
            { kind: 'primary', onClick: () => void enter(machine), disabled: busy === machine.id, busy: busy === machine.id },
            text(t, 'panel.action.enter'),
          )
        }
        if (machine.auth === 'password') {
          return h(
            Btn,
            { kind: 'primary', onClick: () => void connect(machine), disabled: busy === machine.id, busy: busy === machine.id },
            text(t, 'panel.action.connect'),
          )
        }
        return h(
          Btn,
          { kind: 'primary', onClick: () => void enter(machine), disabled: busy === machine.id, busy: busy === machine.id },
          text(t, 'panel.action.enter'),
        )
      }

      const renderMachine = (machine) =>
        h(
          'div',
          { className: 'dsh-remote-ssh-item', key: machine.id },
          h(
            'div',
            { className: 'dsh-remote-ssh-item-main' },
            h('span', { className: 'dsh-remote-ssh-dot', 'data-state': dotState(machine), 'aria-hidden': 'true' }),
            h(
              'div',
              { className: 'dsh-remote-ssh-item-text' },
              h('div', { className: 'dsh-remote-ssh-item-title' }, machine.name || machine.host),
              h(
                'div',
                { className: 'dsh-remote-ssh-item-meta' },
                `${machine.username}@${machine.host}${machine.port && machine.port !== 22 ? `:${machine.port}` : ''}`,
                h('span', { className: 'dsh-remote-ssh-sep' }, '·'),
                text(t, statusKey(machine)),
              ),
            ),
            h(
              'div',
              { className: 'dsh-remote-ssh-item-actions' },
              primary(machine),
              h(
                Btn,
                { kind: 'secondary', onClick: () => void openDirectory(machine), disabled: busy === machine.id },
                text(t, 'panel.action.directory'),
              ),
              h(IconBtn, { label: text(t, 'panel.action.edit'), onClick: () => openForm(machine) }, h(IconEdit, { size: 15 })),
              h(
                IconBtn,
                {
                  label: text(t, 'panel.action.delete'),
                  className: 'dsh-remote-ssh-icon-btn dsh-remote-ssh-icon-btn-danger',
                  onClick: () => dialogStore.set({ kind: 'confirm', machine, onDone: () => void store.refresh() }),
                },
                h(IconTrash, { size: 15 }),
              ),
            ),
          ),
          (machine.workspaces || []).length
            ? h(
                'div',
                { className: 'dsh-remote-ssh-sub-list' },
                ...(machine.workspaces || []).map((workspace) =>
                  h(
                    'div',
                    { className: 'dsh-remote-ssh-sub', key: workspace.workspaceId || workspace.title },
                    h('span', { className: 'dsh-remote-ssh-sub-title' }, workspace.title),
                    h('span', { className: 'dsh-remote-ssh-sub-path' }, workspace.remoteRoot),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-remote-ssh-link',
                        onClick: () => {
                          const ui = services?.uiWorkspace
                          if (workspace.workspaceId && ui?.connectWorkspace) void ui.connectWorkspace(workspace.workspaceId)
                        },
                      },
                      text(t, 'panel.action.open'),
                    ),
                  ),
                ),
              )
            : null,
        )

      return h(
        'div',
        { className: 'dsh-remote-ssh-root' },
        h(
          'div',
          { className: 'dsh-remote-ssh-page' },
          h(
            'div',
            { className: 'dsh-remote-ssh-inner' },
            h(
              'div',
              { className: 'dsh-remote-ssh-head' },
              h(
                'div',
                null,
                h('h1', { className: 'dsh-remote-ssh-title' }, text(t, 'panel.title')),
                h(
                  'p',
                  { className: 'dsh-remote-ssh-sub' },
                  machines.length
                    ? `${text(t, 'panel.subtitle')} · ${connected}/${machines.length}`
                    : text(t, 'panel.subtitle'),
                ),
              ),
              h(
                'div',
                { className: 'dsh-remote-ssh-head-actions' },
                h(IconBtn, { label: text(t, 'panel.refresh'), onClick: () => void store.refresh() }, h(IconRefresh, { size: 15 })),
                h(Btn, { kind: 'primary', onClick: () => openForm(null) }, h(IconPlus, { size: 14 }), text(t, 'panel.add')),
              ),
            ),
            state?.localOnlyWarning ? h('div', { className: 'dsh-remote-ssh-banner', 'data-kind': 'warn' }, text(t, 'panel.localOnly')) : null,
            state?.loadError
              ? h(
                  'div',
                  { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' },
                  h('span', { className: 'dsh-remote-ssh-banner-text' }, text(t, 'panel.loadError')),
                  h('button', { type: 'button', className: 'dsh-remote-ssh-link', onClick: () => void store.refresh() }, text(t, 'error.retry')),
                )
              : null,
            error
              ? h(
                  'div',
                  { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' },
                  h('span', { className: 'dsh-remote-ssh-banner-text' }, error),
                  h(
                    'button',
                    { type: 'button', className: 'dsh-remote-ssh-link', onClick: () => setError('') },
                    text(t, 'error.dismiss'),
                  ),
                )
              : null,
            notice
              ? h(
                  'div',
                  { className: 'dsh-remote-ssh-notice' },
                  h('div', { className: 'dsh-remote-ssh-notice-title' }, `${text(t, 'notice.entered')} ${notice.title}`),
                  h('div', { className: 'dsh-remote-ssh-notice-desc' }, text(t, 'notice.hint')),
                  h(
                    'div',
                    { className: 'dsh-remote-ssh-examples' },
                    ...EXAMPLES.map((example) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-remote-ssh-example',
                          key: example,
                          onClick: () => void copy(example),
                          title: text(t, 'notice.copy'),
                        },
                        h('span', null, example),
                        h('span', { className: 'dsh-remote-ssh-example-copy' }, text(t, 'notice.copy')),
                      ),
                    ),
                  ),
                  notice.fallback ? h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'common.loading')) : null,
                )
              : null,
            !state
              ? h('div', { className: 'dsh-remote-ssh-loading' }, text(t, 'common.loading'))
              : machines.length === 0
                ? h(Empty, {
                    title: text(t, 'panel.empty.title'),
                    desc: text(t, 'panel.empty.desc'),
                    action: h(Btn, { kind: 'primary', onClick: () => openForm(null) }, h(IconPlus, { size: 14 }), text(t, 'panel.add')),
                  })
                : h('div', { className: 'dsh-remote-ssh-list' }, ...machines.map(renderMachine)),
            machines.length
              ? h(
                  'section',
                  { className: 'dsh-remote-ssh-history' },
                  h('h2', { className: 'dsh-remote-ssh-section' }, text(t, 'panel.recent')),
                  audit && audit.length
                    ? h(
                        'div',
                        { className: 'dsh-remote-ssh-history-list' },
                        ...audit.map((entry, index) =>
                          h(
                            'div',
                            { className: 'dsh-remote-ssh-history-row', key: `${entry.at || ''}-${index}` },
                            h('span', { className: 'dsh-remote-ssh-history-time' }, clock(entry.at)),
                            h('span', { className: 'dsh-remote-ssh-history-name' }, nameOf(machines, entry)),
                            h('span', { className: 'dsh-remote-ssh-history-action' }, entry.action === 'remote_exec' ? text(t, 'panel.audit.exec') : text(t, 'panel.audit.connect')),
                            h(
                              'span',
                              {
                                className: 'dsh-remote-ssh-history-state',
                                'data-state': entry.outcome === 'ok' ? 'ok' : entry.outcome === 'cancelled' ? 'idle' : 'error',
                              },
                              entry.outcome === 'ok' ? text(t, 'panel.audit.ok') : entry.outcome === 'cancelled' ? text(t, 'panel.audit.cancelled') : text(t, 'panel.audit.error'),
                            ),
                          ),
                        ),
                      )
                    : h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'panel.recent.empty')),
                )
              : null,
          ),
        ),
      )
    }

    function nameOf(machines, entry) {
      const machine = machines.find((item) => item.id === entry.machineId)
      if (machine) return machine.name || machine.host
      return entry.host || ''
    }

    // ---------------------------------------------------------------- form
    function MachineForm({ machine, onDone, t }) {
      const [form, setForm] = useState(() => ({
        id: machine?.id,
        name: machine?.name || '',
        address: machine ? `${machine.host}${machine.port && machine.port !== 22 ? `:${machine.port}` : ''}` : '',
        username: machine?.username || 'root',
        auth: machine?.auth === 'key' ? 'key' : 'password',
        keySource: machine?.keySource || 'stored',
        keyFileName: machine?.keyFileName || '',
        keyBytes: machine?.keyBytes || 0,
        keyPath: machine?.keyPath || '',
        password: '',
        passphrase: '',
        rememberPassword: machine?.rememberPassword === true,
      }))
      const [port, setPort] = useState(machine?.port && machine.port !== 22 ? String(machine.port) : '')
      const [advanced, setAdvanced] = useState(false)
      const [showPassword, setShowPassword] = useState(false)
      const [keyUpload, setKeyUpload] = useState(null)
      const [dragging, setDragging] = useState(false)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const firstField = useRef(null)

      useEffect(() => {
        firstField.current?.focus?.()
      }, [])

      const set = (patch) => setForm((current) => ({ ...current, ...patch }))

      async function readFile(file) {
        if (!file) return
        if (file.size > 32 * 1024) {
          setError(text(t, 'form.bigKey'))
          return
        }
        const content = await file.text()
        if (!content.includes('-----BEGIN')) {
          setError(text(t, 'form.badKey'))
          return
        }
        setKeyUpload({ name: file.name, text: content })
        set({ keyFileName: file.name, keyBytes: file.size })
        setError('')
      }

      async function submit(event) {
        event?.preventDefault?.()
        if (!form.address.trim() || !form.username.trim()) {
          setError(text(t, 'form.required'))
          return
        }
        setError('')
        setBusy(true)
        try {
          const machineBody = {
            id: form.id,
            name: form.name,
            host: form.address,
            username: form.username,
            auth: form.auth,
            port: port ? Number(port) : undefined,
            rememberPassword: form.auth === 'password' ? form.rememberPassword : false,
          }
          if (form.auth === 'key') {
            machineBody.keySource = form.keySource
            if (form.keySource === 'path') machineBody.keyPath = form.keyPath
            // Send empty values too: clearing the key in the editor must tell
            // the host to delete the stored private-key file.
            machineBody.keyFileName = form.keyFileName
            machineBody.keyBytes = form.keyBytes
          }
          if (form.password) machineBody.password = form.password
          if (keyUpload) machineBody.keyUpload = keyUpload
          const saved = await api('/machines', { method: 'POST', body: JSON.stringify({ action: 'save', machine: machineBody }) })
          const machineId = saved.machine.id
          // A password machine saved without a password is still a useful row:
          // the panel then offers "连接" and asks for the password once.
          if (form.auth === 'password' && !form.password) {
            dialogStore.close()
            onDone?.()
            return
          }
          const extra = {}
          if (form.auth === 'password') extra.password = form.password
          if (form.auth === 'key' && form.passphrase) extra.keyPassphrase = form.passphrase
          await api('/connect', { method: 'POST', body: JSON.stringify({ machineId, ...extra }) })
          dialogStore.close()
          onDone?.()
        } catch (e) {
          setError(e.message)
        } finally {
          setBusy(false)
        }
      }

      return h(
        'form',
        { className: 'dsh-remote-ssh-form', onSubmit: (event) => void submit(event) },
        h('h2', { className: 'dsh-remote-ssh-sheet-title' }, machine ? text(t, 'form.edit.title') : text(t, 'form.add.title')),
        h(
          Field,
          { label: text(t, 'form.name'), hint: text(t, 'form.name.hint') },
          h('input', {
            className: 'dsh-remote-ssh-input',
            ref: firstField,
            value: form.name,
            ['place' + 'holder']: form.address || '47.108.204.29',
            onChange: (event) => set({ name: event.target.value }),
          }),
        ),
        h(
          Field,
          { label: text(t, 'form.address'), hint: text(t, 'form.address.hint') },
          h('input', {
            className: 'dsh-remote-ssh-input',
            value: form.address,
            ['place' + 'holder']: '47.108.204.29',
            autoCapitalize: 'none',
            autoCorrect: 'off',
            spellCheck: false,
            onChange: (event) => set({ address: event.target.value.trim() }),
          }),
        ),
        h(
          Field,
          { label: text(t, 'form.username') },
          h('input', {
            className: 'dsh-remote-ssh-input',
            value: form.username,
            ['place' + 'holder']: 'root',
            autoCapitalize: 'none',
            autoCorrect: 'off',
            spellCheck: false,
            onChange: (event) => set({ username: event.target.value.trim() }),
          }),
        ),
        h(
          Field,
          { label: text(t, 'form.auth') },
          h(
            'div',
            { className: 'dsh-remote-ssh-segmented', role: 'group' },
            h(
              'button',
              {
                type: 'button',
                className: form.auth === 'password' ? 'dsh-remote-ssh-segment dsh-remote-ssh-active' : 'dsh-remote-ssh-segment',
                'aria-pressed': form.auth === 'password',
                onClick: () => set({ auth: 'password' }),
              },
              text(t, 'form.auth.password'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: form.auth === 'key' ? 'dsh-remote-ssh-segment dsh-remote-ssh-active' : 'dsh-remote-ssh-segment',
                'aria-pressed': form.auth === 'key',
                onClick: () => set({ auth: 'key' }),
              },
              text(t, 'form.auth.key'),
            ),
          ),
        ),
        form.auth === 'password'
          ? h(
              Field,
              { label: text(t, 'form.password'), hint: text(t, 'form.password.hint') },
              h(
                'div',
                { className: 'dsh-remote-ssh-password-block' },
                h(
                  'div',
                  { className: 'dsh-remote-ssh-input-row' },
                  h('input', {
                    className: 'dsh-remote-ssh-input',
                    type: showPassword ? 'text' : 'password',
                    value: form.password,
                    autoComplete: 'new-password',
                    onChange: (event) => set({ password: event.target.value }),
                  }),
                  h(
                    'button',
                    { type: 'button', className: 'dsh-remote-ssh-link', onClick: () => setShowPassword(!showPassword) },
                    showPassword ? '隐藏' : '显示',
                  ),
                ),
                h(
                  'label',
                  { className: 'dsh-remote-ssh-check' },
                  h('input', {
                    type: 'checkbox',
                    checked: form.rememberPassword,
                    onChange: (event) => set({ rememberPassword: event.target.checked }),
                  }),
                  h('span', null, text(t, 'form.rememberPassword')),
                  h('span', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'form.rememberPassword.hint')),
                ),
              ),
            )
          : h(
              Field,
              { label: text(t, 'form.key'), hint: text(t, 'form.key.hint') },
              form.keyFileName
                ? h(
                    'div',
                    { className: 'dsh-remote-ssh-key-row' },
                    h('span', { className: 'dsh-remote-ssh-key-name' }, form.keyFileName),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-remote-ssh-link dsh-remote-ssh-link-danger',
                        onClick: () => {
                          set({ keyFileName: '', keyBytes: 0 })
                          setKeyUpload(null)
                        },
                      },
                      text(t, 'form.key.remove'),
                    ),
                  )
                : h(
                    'div',
                    {
                      className: dragging ? 'dsh-remote-ssh-drop dsh-remote-ssh-dragging' : 'dsh-remote-ssh-drop',
                      onDragOver: (event) => {
                        event.preventDefault()
                        setDragging(true)
                      },
                      onDragLeave: () => setDragging(false),
                      onDrop: (event) => {
                        event.preventDefault()
                        setDragging(false)
                        void readFile(event.dataTransfer?.files?.[0])
                      },
                    },
                    h(
                      'label',
                      { className: 'dsh-remote-ssh-btn dsh-remote-ssh-btn-secondary' },
                      text(t, 'form.key.choose'),
                      h('input', {
                        type: 'file',
                        accept: '.pem,.key,.txt,text/plain',
                        className: 'dsh-remote-ssh-visually-hidden',
                        onChange: (event) => void readFile(event.target.files?.[0]),
                      }),
                    ),
                    h('span', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'form.key.drop')),
                  ),
            ),
        form.auth === 'key'
          ? h(
              Field,
              { label: text(t, 'form.passphrase'), hint: text(t, 'form.passphrase.hint') },
              h('input', {
                className: 'dsh-remote-ssh-input',
                type: 'password',
                value: form.passphrase,
                autoComplete: 'new-password',
                onChange: (event) => set({ passphrase: event.target.value }),
              }),
            )
          : null,
        h(
          'button',
          { type: 'button', className: 'dsh-remote-ssh-link', onClick: () => setAdvanced(!advanced) },
          advanced ? text(t, 'form.advanced.hide') : text(t, 'form.advanced'),
        ),
        advanced
          ? h(
              'div',
              { className: 'dsh-remote-ssh-advanced' },
              h(
                Field,
                { label: text(t, 'form.port'), hint: text(t, 'form.port.hint') },
                h('input', {
                  className: 'dsh-remote-ssh-input',
                  value: port,
                  inputMode: 'numeric',
                  ['place' + 'holder']: '22',
                  onChange: (event) => setPort(event.target.value.replace(/[^0-9]/g, '')),
                }),
              ),
              form.auth === 'key'
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-remote-ssh-link',
                      onClick: () => {
                        const next = form.keySource === 'path' ? 'stored' : 'path'
                        set(next === 'stored' ? { keySource: next, keyFileName: '', keyBytes: 0 } : { keySource: next })
                      },
                    },
                    form.keySource === 'path' ? text(t, 'form.keySource.toUpload') : text(t, 'form.keySource.toPath'),
                  )
                : null,
              form.auth === 'key' && form.keySource === 'path'
                ? h(
                    Field,
                    { label: text(t, 'form.keyPath'), hint: text(t, 'form.keyPath.hint') },
                    h('input', {
                      className: 'dsh-remote-ssh-input',
                      value: form.keyPath,
                      ['place' + 'holder']: '/root/.ssh/id_rsa',
                      onChange: (event) => set({ keyPath: event.target.value }),
                    }),
                  )
                : null,
            )
          : null,
        error ? h('div', { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' }, error) : null,
        h(
          'div',
          { className: 'dsh-remote-ssh-sheet-actions' },
          h(Btn, { kind: 'secondary', onClick: () => dialogStore.close(), disabled: busy }, text(t, 'form.cancel')),
          h('button', { type: 'submit', className: 'dsh-remote-ssh-btn dsh-remote-ssh-btn-primary', disabled: busy }, busy ? text(t, 'form.submit.busy') : text(t, 'form.submit')),
        ),
      )
    }

    // ---------------------------------------------------------------- auth
    function AuthDialog({ machine, code, after, t }) {
      const [mode, setMode] = useState(modeOf(code))
      const [value, setValue] = useState('')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const input = useRef(null)

      useEffect(() => {
        input.current?.focus?.()
      }, [mode])

      const title = {
        password: text(t, 'auth.password.title'),
        code: text(t, 'auth.code.title'),
        passphrase: text(t, 'auth.passphrase.title'),
        trust: text(t, 'auth.trust.title'),
      }[mode]
      const desc = {
        password: text(t, 'auth.password.desc'),
        code: text(t, 'auth.code.desc'),
        passphrase: text(t, 'auth.passphrase.desc'),
        trust: text(t, 'auth.trust.desc'),
      }[mode]

      async function submit(event) {
        event?.preventDefault?.()
        setBusy(true)
        setError('')
        try {
          if (mode === 'trust') await api('/trust', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
          else {
            const body = { machineId: machine.id }
            if (mode === 'password') body.password = value
            if (mode === 'code') body.code = value
            if (mode === 'passphrase') body.keyPassphrase = value
            await api('/connect', { method: 'POST', body: JSON.stringify(body) })
          }
          dialogStore.close()
          after?.()
        } catch (e) {
          if (AUTH_CODES.includes(e.code) && modeOf(e.code) !== mode) {
            setMode(modeOf(e.code))
            setValue('')
            setError('')
          } else {
            setError(e.message)
          }
        } finally {
          setBusy(false)
        }
      }

      return h(
        'form',
        { className: 'dsh-remote-ssh-form', onSubmit: (event) => void submit(event) },
        h('h2', { className: 'dsh-remote-ssh-sheet-title' }, title),
        h('p', { className: 'dsh-remote-ssh-sheet-desc' }, desc),
        mode === 'trust'
          ? null
          : h('input', {
              className: 'dsh-remote-ssh-input',
              ref: input,
              type: mode === 'password' || mode === 'passphrase' ? 'password' : 'text',
              inputMode: mode === 'code' ? 'numeric' : undefined,
              autoComplete: 'off',
              value,
              onChange: (event) => setValue(event.target.value),
            }),
        error ? h('div', { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' }, error) : null,
        h(
          'div',
          { className: 'dsh-remote-ssh-sheet-actions' },
          h(Btn, { kind: 'secondary', onClick: () => dialogStore.close(), disabled: busy }, text(t, 'auth.cancel')),
          h(
            'button',
            { type: 'submit', className: 'dsh-remote-ssh-btn dsh-remote-ssh-btn-primary', disabled: busy || (mode !== 'trust' && !value) },
            mode === 'trust' ? text(t, 'auth.trust.continue') : text(t, 'auth.continue'),
          ),
        ),
      )
    }

    function DirectoryDialog({ machine, onPick, t }) {
      const [listing, setListing] = useState(null)
      const [path, setPath] = useState('')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)

      const load = useCallback(
        async (target) => {
          setBusy(true)
          setError('')
          try {
            const query = new URLSearchParams({ machineId: machine.id, path: target || '' })
            const data = await api(`/ls?${query.toString()}`)
            setListing(data)
            setPath(data.path || target || '')
          } catch (e) {
            setError(e.message)
          } finally {
            setBusy(false)
          }
        },
        [machine.id],
      )

      useEffect(() => {
        void load('')
      }, [load])

      const current = String(listing?.path || path || '')
      const parent = (() => {
        if (!current || current === '/') return '/'
        const index = current.lastIndexOf('/')
        return index <= 0 ? '/' : current.slice(0, index)
      })()
      const childPath = (name) => (current.endsWith('/') ? `${current}${name}` : `${current}/${name}`)

      return h(
        'form',
        {
          className: 'dsh-remote-ssh-form',
          onSubmit: (event) => {
            event.preventDefault()
            const chosen = path.trim() || current
            if (chosen) onPick?.(chosen)
          },
        },
        h('h2', { className: 'dsh-remote-ssh-sheet-title' }, text(t, 'dir.title')),
        h('p', { className: 'dsh-remote-ssh-sheet-desc' }, text(t, 'dir.desc')),
        h(
          Field,
          { label: text(t, 'dir.path') },
          h(
            'div',
            { className: 'dsh-remote-ssh-dir-path-row' },
            h('input', {
              className: 'dsh-remote-ssh-input',
              value: path,
              autoCapitalize: 'none',
              autoCorrect: 'off',
              spellCheck: false,
              onChange: (event) => setPath(event.target.value),
            }),
            h(Btn, { kind: 'secondary', onClick: () => void load(parent), disabled: busy || current === '/' }, text(t, 'dir.up')),
            h(Btn, { kind: 'secondary', onClick: () => void load(path), disabled: busy }, text(t, 'dir.refresh')),
          ),
        ),
        busy
          ? h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'dir.loading'))
          : listing
            ? h(
                'div',
                { className: 'dsh-remote-ssh-dir-list' },
                listing.entries?.length
                  ? listing.entries.map((entry) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-remote-ssh-dir-item',
                          key: entry,
                          onClick: () => void load(childPath(entry)),
                        },
                        h(IconChevron, { size: 13 }),
                        h('span', null, entry),
                      ),
                    )
                  : h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'dir.empty')),
              )
            : null,
        listing?.truncated ? h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'dir.truncated')) : null,
        error ? h('div', { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' }, error) : null,
        h(
          'div',
          { className: 'dsh-remote-ssh-sheet-actions' },
          h(Btn, { kind: 'secondary', onClick: () => dialogStore.close(), disabled: busy }, text(t, 'auth.cancel')),
          h(
            'button',
            { type: 'submit', className: 'dsh-remote-ssh-btn dsh-remote-ssh-btn-primary', disabled: busy || !path.trim() },
            text(t, 'dir.enter'),
          ),
        ),
      )
    }

    function modeOf(code) {
      if (code === 'NEED_CODE') return 'code'
      if (code === 'NEED_PASSPHRASE') return 'passphrase'
      if (code === 'HOSTKEY_MISMATCH') return 'trust'
      return 'password'
    }

    // ------------------------------------------------------------- confirm
    function ConfirmDialog({ machine, onDone, t }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const count = (machine.workspaces || []).length

      async function remove(deleteWorkspaces) {
        setBusy(true)
        setError('')
        try {
          await api('/machines', {
            method: 'POST',
            body: JSON.stringify({ action: 'delete', id: machine.id, deleteWorkspaces }),
          })
          dialogStore.close()
          onDone?.()
        } catch (e) {
          setError(e.message)
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'dsh-remote-ssh-form' },
        h('h2', { className: 'dsh-remote-ssh-sheet-title' }, text(t, 'confirm.delete.title')),
        h('p', { className: 'dsh-remote-ssh-sheet-desc' }, machine.name || machine.host),
        h('p', { className: 'dsh-remote-ssh-sheet-desc' }, text(t, 'confirm.delete.desc')),
        count ? h('p', { className: 'dsh-remote-ssh-sheet-desc' }, `${text(t, 'confirm.delete.withWorkspaces')} (${count})`) : null,
        error ? h('div', { className: 'dsh-remote-ssh-banner', 'data-kind': 'error', role: 'alert' }, error) : null,
        h(
          'div',
          { className: 'dsh-remote-ssh-sheet-actions' },
          h(Btn, { kind: 'secondary', onClick: () => dialogStore.close(), disabled: busy }, text(t, 'confirm.cancel')),
          count
            ? h(Btn, { kind: 'secondary', onClick: () => void remove(false), disabled: busy }, text(t, 'confirm.delete.only'))
            : null,
          h(
            'button',
            { type: 'button', className: 'dsh-remote-ssh-btn dsh-remote-ssh-btn-danger', disabled: busy, onClick: () => void remove(count > 0) },
            count ? text(t, 'confirm.delete.all') : text(t, 'panel.action.delete'),
          ),
        ),
      )
    }

    // ------------------------------------------------------------- overlay
    function Overlay({ t }) {
      const dialog = useDialog()

      useEffect(() => {
        if (!dialog) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') dialogStore.close()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [dialog])

      if (!dialog) return null

      return h(
        'div',
        {
          className: 'dsh-remote-ssh-mask',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) dialogStore.close()
          },
        },
        h(
          'div',
          { className: 'dsh-remote-ssh-sheet', role: 'dialog', 'aria-modal': 'true' },
          dialog.kind === 'form'
            ? h(MachineForm, { machine: dialog.machine, onDone: dialog.onDone, t })
            : dialog.kind === 'auth'
              ? h(AuthDialog, { machine: dialog.machine, code: dialog.code, after: dialog.after, t })
              : dialog.kind === 'directory'
                ? h(DirectoryDialog, { machine: dialog.machine, onPick: dialog.onPick, t })
                : h(ConfirmDialog, { machine: dialog.machine, onDone: dialog.onDone, t }),
        ),
      )
    }

    // --------------------------------------------------------------- badge
    function RemoteBadge({ sessionId, t, useWorkspaces }) {
      const state = useRemoteState()
      const workspace = useWorkspaces((snapshot) => (snapshot?.items || []).find((item) => item.sessionIds.includes(sessionId)))
      if (!workspace) return null
      const binding = bindingForWorkspace(state, workspace.workspaceId)
      if (!binding) return null
      const { machine } = binding
      const status = machine.status === 'connected' ? 'connected' : machine.needs ? 'warn' : 'idle'
      const label = `${text(t, 'badge.remote')} · ${machine.name || machine.host} · ${text(t, statusKey(machine))}`
      return h(
        'span',
        { className: 'dsh-remote-ssh-badge', title: label, 'aria-label': label, role: 'img' },
        h(IconServer, { size: 13 }),
        h('span', { className: 'dsh-remote-ssh-badge-dot', 'data-state': status, 'aria-hidden': 'true' }),
      )
    }

    // ------------------------------------------------------------ tool card
    function RemoteExecView({ block, phase, useDisclosure, cwd, t, home }) {
      const state = useRemoteState()
      const { expanded, toggle } = useDisclosure()
      const machine = machineForCwd(state, cwd)
      const host = machine ? machine.name || machine.host : ''
      const command = commandOf(block)
      const output = phase === 'result' ? outputOf(block) : ''
      const exit = phase === 'result' ? exitOf(output) : null
      const duration = phase === 'result' && block.callTime ? block.time - block.callTime : null
      const failed = phase === 'result' ? Boolean(block.isError) || (exit !== null && exit !== 0) : false
      const stateName = phase === 'result' ? (failed ? 'error' : 'ok') : 'running'

      const summary =
        phase === 'result'
          ? failed
            ? [text(t, 'tool.fail'), exit !== null ? `${text(t, 'tool.exit')} ${exit}` : '', seconds(duration)].filter(Boolean).join(' · ')
            : [text(t, 'tool.ok'), seconds(duration), exit === 0 ? 'exit 0' : ''].filter(Boolean).join(' · ')
          : text(t, 'tool.running')

      return h(
        'div',
        { className: 'dsh-remote-ssh-tool' },
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-remote-ssh-tool-head',
            onClick: () => toggle(),
            'aria-expanded': Boolean(expanded),
            'aria-label': expanded ? text(t, 'tool.collapse') : text(t, 'tool.expand'),
          },
          h('span', { className: 'dsh-remote-ssh-tool-icon' }, h(IconServer, { size: 14 })),
          h('span', { className: 'dsh-remote-ssh-tool-host' }, host || text(t, 'tool.title')),
          h('code', { className: 'dsh-remote-ssh-tool-cmd' }, command || 'remote_exec'),
          h('span', { className: 'dsh-remote-ssh-tool-state', 'data-state': stateName }, summary),
          h('span', { className: expanded ? 'dsh-remote-ssh-tool-chev dsh-remote-ssh-open' : 'dsh-remote-ssh-tool-chev' }, h(IconChevron, { size: 14 })),
        ),
        expanded
          ? h(
              'div',
              { className: 'dsh-remote-ssh-tool-body' },
              h(
                'div',
                { className: 'dsh-remote-ssh-tool-body-head' },
                command ? h('button', { type: 'button', className: 'dsh-remote-ssh-link', onClick: () => void copy(command) }, text(t, 'tool.copy')) : null,
              ),
              output || phase === 'result'
                ? h('pre', { className: 'dsh-remote-ssh-code' }, cleanOutput(output) || text(t, 'tool.empty'))
                : h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'tool.running')),
              /\[输出已截断\]/.test(output) ? h('p', { className: 'dsh-remote-ssh-field-hint' }, text(t, 'tool.truncated')) : null,
            )
          : null,
      )
    }

    // ---------------------------------------------------------------- styles
    const CSS = `
.dsh-remote-ssh-root{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-12);overflow:auto}
.dsh-remote-ssh-page{flex:1;min-height:0;overflow:auto;padding:calc(28px + var(--dsh-frame-top-clearance,0px)) 24px 40px}
.dsh-remote-ssh-inner{max-width:960px;margin:0 auto}
.dsh-remote-ssh-head{display:flex;align-items:flex-start;gap:12px;margin-bottom:20px}
.dsh-remote-ssh-title{margin:0;font:var(--dsw-font-s-strong-14);color:var(--dsw-alias-label-primary)}
.dsh-remote-ssh-sub{margin:4px 0 0;font:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-head-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex:none}
.dsh-remote-ssh-btn{height:28px;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;padding:0 12px;border-radius:var(--dsw-radius-sm);border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-strong-12);cursor:pointer;white-space:nowrap}
.dsh-remote-ssh-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-remote-ssh-btn:disabled{opacity:.4;cursor:default}
.dsh-remote-ssh-btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.dsh-remote-ssh-btn-primary:hover{background:var(--dsw-alias-button-primary-hover)}
.dsh-remote-ssh-btn-danger{background:transparent;border-color:transparent;color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-btn-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-remote-ssh-icon-btn{width:28px;height:28px;flex:none;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsh-remote-ssh-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-remote-ssh-icon-btn-danger:hover{color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-remote-ssh-list{display:flex;flex-direction:column;gap:2px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);padding:6px;background:var(--dsw-alias-bg-layer-1)}
.dsh-remote-ssh-item{border-radius:var(--dsw-radius-md)}
.dsh-remote-ssh-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-remote-ssh-item-main{display:flex;align-items:center;gap:10px;min-height:48px;padding:6px 10px;box-sizing:border-box}
.dsh-remote-ssh-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-state-idle-primary)}
.dsh-remote-ssh-dot[data-state=connected]{background:var(--dsw-alias-state-success-primary)}
.dsh-remote-ssh-dot[data-state=warn]{background:var(--dsw-alias-state-warn-primary)}
.dsh-remote-ssh-item-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.dsh-remote-ssh-item-title{font:var(--dsw-font-xs-strong-13);color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-remote-ssh-item-meta{font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-remote-ssh-sep{opacity:.6}
.dsh-remote-ssh-item-actions{display:flex;align-items:center;gap:4px;flex:none}
.dsh-remote-ssh-sub-list{padding:0 10px 8px 27px;display:flex;flex-direction:column;gap:2px}
.dsh-remote-ssh-sub{display:flex;align-items:center;gap:8px;min-height:26px;font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-secondary)}
.dsh-remote-ssh-sub-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-remote-ssh-sub-path{color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}
.dsh-remote-ssh-link{border:0;background:transparent;padding:0 2px;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-strong-11);cursor:pointer;border-radius:var(--dsw-radius-xs)}
.dsh-remote-ssh-link:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-remote-ssh-link-danger{color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-link-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-banner{display:flex;align-items:center;gap:10px;margin:8px 0;padding:8px 12px;border-radius:var(--dsw-radius-md);font:var(--dsw-font-xxs-12)}
.dsh-remote-ssh-banner[data-kind=warn]{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label)}
.dsh-remote-ssh-banner[data-kind=error]{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-banner-text{flex:1;min-width:0}
.dsh-remote-ssh-banner .dsh-remote-ssh-link{color:inherit}
.dsh-remote-ssh-notice{margin:12px 0;padding:12px 14px;border-radius:var(--dsw-radius-lg);border:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:6px}
.dsh-remote-ssh-notice-title{font:var(--dsw-font-xs-strong-13)}
.dsh-remote-ssh-notice-desc{font:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-examples{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}
.dsh-remote-ssh-example{display:inline-flex;align-items:center;gap:8px;height:26px;padding:0 10px;border-radius:var(--dsw-radius-sm);border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);cursor:pointer}
.dsh-remote-ssh-example:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-remote-ssh-example-copy{color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding:56px 24px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1)}
.dsh-remote-ssh-empty-icon{width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);margin-bottom:4px}
.dsh-remote-ssh-empty-title{margin:0;font:var(--dsw-font-m-18);font-weight:500}
.dsh-remote-ssh-empty-desc{margin:0 0 6px;max-width:420px;font:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-loading{padding:40px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dsh-remote-ssh-history{margin-top:28px}
.dsh-remote-ssh-section{margin:0 0 8px;font:var(--dsw-font-xxxs-strong-11);color:var(--dsw-alias-label-tertiary);font-weight:500}
.dsh-remote-ssh-history-list{display:flex;flex-direction:column;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);padding:4px 6px;background:var(--dsw-alias-bg-layer-1)}
.dsh-remote-ssh-history-row{display:flex;align-items:center;gap:10px;min-height:28px;padding:0 6px;font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-history-time{font-family:var(--ds-font-family-code);flex:none;width:38px}
.dsh-remote-ssh-history-name{color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
.dsh-remote-ssh-history-action{flex:none}
.dsh-remote-ssh-history-state[data-state=ok]{color:var(--dsw-alias-state-success-primary)}
.dsh-remote-ssh-history-state[data-state=error]{color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-mask{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--dsw-alias-bg-mask-1)}
.dsh-remote-ssh-sheet{width:min(480px,100%);max-height:min(82vh,760px);overflow:auto;box-sizing:border-box;padding:20px;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary)}
.dsh-remote-ssh-sheet-title{margin:0 0 4px;font:var(--dsw-font-s-strong-14)}
.dsh-remote-ssh-sheet-desc{margin:0;font:var(--dsw-font-xxs-12);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-form{display:flex;flex-direction:column;gap:12px}
.dsh-remote-ssh-form .dsh-remote-ssh-sheet-desc{margin-top:-4px}
.dsh-remote-ssh-field{display:flex;flex-direction:column;gap:5px}
.dsh-remote-ssh-field-label{font:var(--dsw-font-xxxs-strong-11);color:var(--dsw-alias-label-secondary)}
.dsh-remote-ssh-field-hint{font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-input{height:32px;box-sizing:border-box;width:100%;padding:0 10px;border-radius:var(--dsw-radius-sm);border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-specific-input-major);color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13)}
.dsh-remote-ssh-input:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-1px;border-color:transparent}
.dsh-remote-ssh-input-row{display:flex;align-items:center;gap:8px}
.dsh-remote-ssh-password-block{display:flex;flex-direction:column;gap:7px}
.dsh-remote-ssh-check{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);cursor:pointer}
.dsh-remote-ssh-check input{width:13px;height:13px;margin:0}
.dsh-remote-ssh-check .dsh-remote-ssh-field-hint{flex-basis:100%;margin-left:19px;font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary)}
.dsh-remote-ssh-dir-path-row{display:flex;align-items:center;gap:6px}
.dsh-remote-ssh-dir-path-row .dsh-remote-ssh-input{flex:1;min-width:0}
.dsh-remote-ssh-dir-list{display:flex;flex-direction:column;gap:1px;max-height:230px;overflow:auto;padding:4px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}
.dsh-remote-ssh-dir-item{display:flex;align-items:center;gap:6px;width:100%;min-height:27px;padding:0 8px;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-12);text-align:left;cursor:pointer}
.dsh-remote-ssh-dir-item:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-remote-ssh-dir-item svg{flex:none;transform:rotate(-90deg);opacity:.7}
.dsh-remote-ssh-segmented{display:inline-flex;gap:2px;padding:2px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2)}
.dsh-remote-ssh-segment{height:26px;padding:0 12px;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-strong-12);cursor:pointer}
.dsh-remote-ssh-segment.dsh-remote-ssh-active{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-soft)}
.dsh-remote-ssh-drop{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:12px;border:.5px dashed var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md)}
.dsh-remote-ssh-drop.dsh-remote-ssh-dragging{border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-remote-ssh-key-row{display:flex;align-items:center;gap:10px;min-height:28px}
.dsh-remote-ssh-key-name{font-family:var(--ds-font-family-code);font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
.dsh-remote-ssh-advanced{display:flex;flex-direction:column;gap:12px;padding:12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}
.dsh-remote-ssh-sheet-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:6px}
.dsh-remote-ssh-visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.dsh-remote-ssh-spinner{width:10px;height:10px;border-radius:50%;border:1.5px solid currentColor;border-right-color:transparent;animation:dsh-remote-ssh-spin .7s linear infinite;flex:none}
@keyframes dsh-remote-ssh-spin{to{transform:rotate(360deg)}}
.dsh-remote-ssh-badge{display:inline-flex;align-items:center;gap:4px;height:16px;margin-left:6px;color:var(--dsw-alias-label-tertiary);flex:none}
.dsh-remote-ssh-badge-dot{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.dsh-remote-ssh-badge-dot[data-state=connected]{background:var(--dsw-alias-state-success-primary)}
.dsh-remote-ssh-badge-dot[data-state=warn]{background:var(--dsw-alias-state-warn-primary)}
.dsh-remote-ssh-tool{margin:6px 0;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.dsh-remote-ssh-tool-head{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:8px 12px;box-sizing:border-box;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsh-remote-ssh-tool-head:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-remote-ssh-tool-icon{display:inline-flex;flex:none;color:var(--dsw-alias-label-secondary)}
.dsh-remote-ssh-tool-host{flex:none;font:var(--dsw-font-xs-strong-13);color:var(--dsw-alias-label-primary);max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-remote-ssh-tool-cmd{flex:1;min-width:0;font-family:var(--ds-font-family-code);font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-remote-ssh-tool-state{flex:none;font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary);display:inline-flex;align-items:center;gap:4px}
.dsh-remote-ssh-tool-state[data-state=ok]{color:var(--dsw-alias-state-success-primary)}
.dsh-remote-ssh-tool-state[data-state=error]{color:var(--dsw-alias-state-error-primary)}
.dsh-remote-ssh-tool-chev{display:inline-flex;flex:none;color:var(--dsw-alias-label-tertiary);transition:transform var(--ds-transition-duration-fast) var(--ds-ease-in-out)}
.dsh-remote-ssh-tool-chev.dsh-remote-ssh-open{transform:rotate(180deg)}
.dsh-remote-ssh-tool-body{border-top:.5px solid var(--dsw-alias-border-l1);padding:8px 12px 12px;display:flex;flex-direction:column;gap:6px}
.dsh-remote-ssh-tool-body-head{display:flex;justify-content:flex-end}
.dsh-remote-ssh-code{margin:0;max-height:320px;overflow:auto;padding:10px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code);font-size:11px;line-height:19px;white-space:pre-wrap;word-break:break-word}
@media (max-width:560px){.dsh-remote-ssh-head{flex-direction:column;align-items:stretch;gap:10px}.dsh-remote-ssh-head-actions{margin-left:0}.dsh-remote-ssh-item-main{flex-wrap:wrap}.dsh-remote-ssh-item-actions{margin-left:27px}}
@media (prefers-reduced-motion:reduce){.dsh-remote-ssh-spinner{animation:none}.dsh-remote-ssh-tool-chev{transition:none}}
`

    // ------------------------------------------------------------------ apply
    return {
      inject: ['slots', 'uiWorkspace', 'locale'],
      apply(ctx) {
        services = { uiWorkspace: ctx.uiWorkspace }
        const t = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(NS) : (key) => key

        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-remote-ssh: dictionaries')

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.pluginCss = 'dsh-remote-ssh'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'dsh-remote-ssh: styles')

        ctx.effect(() => () => store.stop(), 'dsh-remote-ssh: poller')

        ctx.effect(() =>
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, Panel)),
        )

        ctx.effect(() =>
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: 8, locale: NS, label: () => text(t, 'panel.title') },
              function PanelIcon({ size = 18, active }) {
                return h(
                  'span',
                  { className: active ? 'dsh-remote-ssh-panel-icon dsh-remote-ssh-active' : 'dsh-remote-ssh-panel-icon', style: { color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)' } },
                  h(IconServer, { size }),
                )
              },
            ),
          ),
        )

        ctx.effect(() =>
          ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register({ name: 'shell.overlay', id: 'dsh-remote-ssh.dialog', locale: NS }, Overlay),
          ),
        )

        ctx.effect(() =>
          ctx.slots.inject('sidebar.session.row.trailing', () =>
            ctx.slots.register({ name: 'sidebar.session.row.trailing', id: 'dsh-remote-ssh', order: 4, locale: NS }, RemoteBadge),
          ),
        )

        ctx.effect(() =>
          ctx.slots.inject('tool.call.toolview', () =>
            ctx.slots.register({ name: 'tool.call.toolview', key: 'remote_exec', locale: NS }, RemoteExecView),
          ),
        )
      },
    }
  },
})
