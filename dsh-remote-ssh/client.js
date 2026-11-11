window.__ModuleLoader__.load({
  id: 'dsh-remote-ssh',

  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useState } = React
    const h = React.createElement

    const PANEL_ID = 'remote'
    const API = '/plugins/dsh-remote-ssh/api'
    const EXAMPLES = ['看看磁盘还剩多少空间', '网站为什么打不开', '最近有什么报错']
    const LOCAL_NOTE = '只保存在内存，DSH 重启后要再输一次。'

    let services = null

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

    function kb(bytes) {
      const value = Number(bytes || 0)
      if (!value) return ''
      return value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(value / 1024))} KB`
    }

    function statusText(machine) {
      if (machine.status === 'connected') return '已连接'
      if (machine.needs === 'password') return '需要密码'
      if (machine.needs === 'key') return '还没有密钥'
      return '未连接'
    }

    function copy(text) {
      try {
        navigator.clipboard?.writeText?.(text)
      } catch {
        /* clipboard unavailable */
      }
    }

    function Icon({ size = 18 }) {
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
        h('rect', { x: 2.5, y: 4, width: 19, height: 6.5, rx: 1.6 }),
        h('rect', { x: 2.5, y: 13.5, width: 19, height: 6.5, rx: 1.6 }),
        h('circle', { cx: 6.2, cy: 7.25, r: 0.9, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 6.2, cy: 16.75, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function Field({ label, hint, children }) {
      return h(
        'div',
        { className: 'dshr-field' },
        h('label', null, label),
        children,
        hint ? h('span', { className: 'dshr-hint' }, hint) : null,
      )
    }

    function MachineForm({ machine, onCancel, onSaved }) {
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
      }))
      const [port, setPort] = useState(machine?.port && machine.port !== 22 ? String(machine.port) : '')
      const [advanced, setAdvanced] = useState(false)
      const [showPassword, setShowPassword] = useState(false)
      const [keyUpload, setKeyUpload] = useState(null)
      const [dragging, setDragging] = useState(false)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [savedId, setSavedId] = useState(null)

      const set = (patch) => setForm((current) => ({ ...current, ...patch }))

      async function readFile(file) {
        if (!file) return
        if (file.size > 32 * 1024) {
          setError('密钥文件太大了，正常的 .pem 只有几 KB。')
          return
        }
        const text = await file.text()
        if (!text.includes('-----BEGIN')) {
          setError('这个文件读不出来，换成 .pem 或 id_rsa 这种文本密钥。')
          return
        }
        setKeyUpload({ name: file.name, text })
        set({ keyFileName: file.name, keyBytes: file.size })
        setError('')
      }

      async function submit(id) {
        setError('')
        setBusy(true)
        try {
          let machineId = id || savedId || form.id
          if (!machineId || !id) {
            const machineBody = {
              id: form.id,
              name: form.name,
              host: form.address,
              username: form.username,
              auth: form.auth,
              port: port ? Number(port) : undefined,
            }
            if (form.auth === 'key') {
              machineBody.keySource = form.keySource
              if (form.keySource === 'path') machineBody.keyPath = form.keyPath
              if (form.keyFileName) machineBody.keyFileName = form.keyFileName
              if (form.keyBytes) machineBody.keyBytes = form.keyBytes
            }
            if (form.password) machineBody.password = form.password
            if (keyUpload) machineBody.keyUpload = keyUpload
            const saved = await api('/machines', { method: 'POST', body: JSON.stringify({ action: 'save', machine: machineBody }) })
            machineId = saved.machine.id
            setSavedId(machineId)
          }

          const extra = {}
          if (form.auth === 'password') extra.password = form.password
          if (form.auth === 'key' && form.passphrase) extra.keyPassphrase = form.passphrase
          await api('/connect', { method: 'POST', body: JSON.stringify({ machineId, ...extra }) })
          onSaved()
        } catch (e) {
          setError(e.message)
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'dshr-form' },
        h('h2', null, machine ? '编辑服务器' : '添加服务器'),
        h(
          Field,
          { label: '名字', hint: '可留空，默认用地址' },
          h('input', {
            className: 'dshr-input',
            value: form.name,
            placeholder: '阿里云成都',
            onChange: (event) => set({ name: event.target.value }),
          }),
        ),
        h(
          Field,
          { label: '地址', hint: '在服务器控制台看到的 IP 或域名' },
          h('input', {
            className: 'dshr-input',
            value: form.address,
            placeholder: '47.108.204.29',
            autoFocus: true,
            onChange: (event) => set({ address: event.target.value }),
          }),
        ),
        h(
          Field,
          { label: '用户名', hint: '不确定就填 root（Ubuntu 服务器常是 ubuntu）' },
          h('input', {
            className: 'dshr-input',
            value: form.username,
            onChange: (event) => set({ username: event.target.value }),
          }),
        ),
        h(
          Field,
          { label: '怎么登录' },
          h(
            'div',
            { className: 'dshr-choice' },
            h(
              'button',
              {
                type: 'button',
                className: form.auth === 'password' ? 'dshr-choice-btn active' : 'dshr-choice-btn',
                onClick: () => set({ auth: 'password' }),
              },
              '密码',
            ),
            h(
              'button',
              {
                type: 'button',
                className: form.auth === 'key' ? 'dshr-choice-btn active' : 'dshr-choice-btn',
                onClick: () => set({ auth: 'key' }),
              },
              '密钥文件',
            ),
          ),
        ),
        form.auth === 'password'
          ? h(
              Field,
              { label: '登录密码', hint: LOCAL_NOTE },
              h(
                'div',
                { className: 'dshr-row' },
                h('input', {
                  className: 'dshr-input',
                  type: showPassword ? 'text' : 'password',
                  value: form.password,
                  onChange: (event) => set({ password: event.target.value }),
                }),
                h('button', { type: 'button', className: 'dshr-btn', onClick: () => setShowPassword(!showPassword) }, showPassword ? '隐藏' : '显示'),
              ),
            )
          : h(
              'div',
              { className: 'dshr-field' },
              h('label', null, '密钥文件'),
              form.keySource === 'path'
                ? h('input', {
                    className: 'dshr-input',
                    value: form.keyPath,
                    placeholder: '/root/.ssh/id_rsa',
                    onChange: (event) => set({ keyPath: event.target.value }),
                  })
                : h(
                    'div',
                    {
                      className: dragging ? 'dshr-drop dragging' : 'dshr-drop',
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
                      { className: 'dshr-btn primary' },
                      '选择文件',
                      h('input', {
                        type: 'file',
                        accept: '.pem,.key,.txt,text/plain',
                        style: { display: 'none' },
                        onChange: (event) => {
                          void readFile(event.target.files?.[0])
                          event.target.value = ''
                        },
                      }),
                    ),
                    h('span', { className: 'dshr-hint' }, '或把 .pem 拖进来'),
                    h('span', { className: 'dshr-hint' }, '阿里云/腾讯云下载的 .pem 就是这种，打开是一段以 -----BEGIN 开头的文字'),
                    form.keyFileName
                      ? h(
                          'div',
                          { className: 'dshr-key-row' },
                          h('b', null, `已保存 ${form.keyFileName}${form.keyBytes ? `（${kb(form.keyBytes)}）` : ''}`),
                          h('button', { type: 'button', className: 'dshr-link danger', onClick: () => onRemoveKey() }, '删除密钥'),
                        )
                      : null,
                  ),
              h(
                Field,
                { label: '密钥密码', hint: '密钥本身设了密码才填' },
                h('input', {
                  className: 'dshr-input',
                  type: 'password',
                  value: form.passphrase,
                  onChange: (event) => set({ passphrase: event.target.value }),
                }),
              ),
            ),
        h(
          'button',
          { type: 'button', className: 'dshr-link', onClick: () => setAdvanced(!advanced) },
          advanced ? '收起高级' : '高级',
        ),
        advanced
          ? h(
              'div',
              { className: 'dshr-advanced' },
              h(
                Field,
                { label: '端口', hint: '默认 22' },
                h('input', {
                  className: 'dshr-input',
                  value: port,
                  placeholder: '22',
                  onChange: (event) => setPort(event.target.value.replace(/[^0-9]/g, '')),
                }),
              ),
              form.auth === 'key'
                ? h(
                    'button',
                    { type: 'button', className: 'dshr-link', onClick: () => set({ keySource: form.keySource === 'path' ? 'stored' : 'path' }) },
                    form.keySource === 'path' ? '改成上传密钥文件' : '用本机已有的密钥路径',
                  )
                : null,
            )
          : null,
        error ? h('div', { className: 'dshr-error' }, error) : null,
        h(
          'div',
          { className: 'dshr-actions' },
          h('button', { type: 'button', className: 'dshr-btn primary', onClick: () => void submit(), disabled: busy }, busy ? '正在连接…' : savedId ? '再试一次' : '连接并保存'),
          h('button', { type: 'button', className: 'dshr-btn', onClick: onCancel, disabled: busy }, '取消'),
        ),
      )

      function onRemoveKey() {
        if (!form.id) {
          set({ keyFileName: '', keyBytes: 0 })
          setKeyUpload(null)
          return
        }
        api('/machines', { method: 'POST', body: JSON.stringify({ action: 'removeKey', id: form.id }) })
          .then(() => set({ keyFileName: '', keyBytes: 0 }))
          .catch((e) => setError(e.message))
      }
    }

    function Panel() {
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState('')
      const [view, setView] = useState({ kind: 'list' })
      const [authPrompt, setAuthPrompt] = useState(null)
      const [picker, setPicker] = useState(null)
      const [confirmDelete, setConfirmDelete] = useState(null)
      const [notice, setNotice] = useState(null)

      const load = useCallback(async () => {
        try {
          const data = await api('/state')
          setState(data)
        } catch (e) {
          setError(e.message)
        }
      }, [])

      useEffect(() => {
        void load()
      }, [load])

      const enter = useCallback(
        async (machineId, path) => {
          setBusy('enter')
          setError('')
          try {
            const data = await api('/enter', { method: 'POST', body: JSON.stringify({ machineId, path }) })
            setNotice({ title: data.title, remoteRoot: data.remoteRoot })
            const ui = services?.uiWorkspace
            if (ui?.connectWorkspace) {
              try {
                await ui.connectWorkspace(data.workspaceId)
              } catch {
                setNotice({ title: data.title, remoteRoot: data.remoteRoot, fallback: true })
              }
            }
            setPicker(null)
            await load()
          } catch (e) {
            setError(e.message)
          } finally {
            setBusy('')
          }
        },
        [load],
      )

      const connect = useCallback(
        async (machine, extra) => {
          setBusy(`connect:${machine.id}`)
          setError('')
          try {
            const data = await api('/connect', { method: 'POST', body: JSON.stringify({ machineId: machine.id, ...(extra || {}) }) })
            setAuthPrompt(null)
            await load()
            return data
          } catch (e) {
            if (e.code === 'NEED_PASSWORD') {
              setAuthPrompt({ machine, mode: 'password', value: '', trust: false })
            } else if (e.code === 'NEED_CODE') {
              setAuthPrompt({ machine, mode: 'code', value: '', trust: false })
            } else if (e.code === 'NEED_PASSPHRASE') {
              setAuthPrompt({ machine, mode: 'passphrase', value: '', trust: false })
            } else if (e.code === 'HOSTKEY_MISMATCH') {
              setAuthPrompt({ machine, mode: 'trust', value: '', trust: true })
            } else {
              setError(e.message)
            }
          } finally {
            setBusy('')
          }
        },
        [load],
      )

      const submitPrompt = useCallback(async () => {
        if (!authPrompt) return
        const { machine, mode, value, trust } = authPrompt
        if (trust || mode === 'trust') {
          setBusy(`connect:${machine.id}`)
          try {
            await api('/trust', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
            setAuthPrompt(null)
            await load()
          } catch (e) {
            setError(e.message)
          } finally {
            setBusy('')
          }
          return
        }
        const extra =
          mode === 'code' ? { code: value } : mode === 'password' ? { password: value } : { keyPassphrase: value }
        await connect(machine, extra)
      }, [authPrompt, connect, load])

      // Key and agent machines can connect without asking anything, so one
      // click still gets the user into the server after a DSH restart.
      const enterOrConnect = useCallback(
        async (machine, path) => {
          try {
            if (machine.status !== 'connected') {
              await api('/connect', { method: 'POST', body: JSON.stringify({ machineId: machine.id }) })
            }
            await enter(machine.id, path)
          } catch (e) {
            if (e.code === 'NEED_PASSWORD') {
              setAuthPrompt({ machine, mode: 'password', value: '', trust: false })
              return
            }
            setError(e.message)
            setBusy('')
          }
        },
        [enter],
      )

      const openPicker = useCallback(async (machine, path) => {
        setPicker({ machine, path: path || '', entries: [], truncated: false, loading: true, manual: '' })
        try {
          const query = `?machineId=${encodeURIComponent(machine.id)}${path ? `&path=${encodeURIComponent(path)}` : ''}`
          const data = await api(`/ls${query}`)
          setPicker({ machine, path: data.path, entries: data.entries, truncated: data.truncated, loading: false, manual: '' })
        } catch (e) {
          setPicker({ machine, path: path || '', entries: [], truncated: false, loading: false, error: e.message, manual: '' })
        }
      }, [])

      const removeWorkspace = useCallback(
        async (workspaceId) => {
          try {
            await api('/workspaces', { method: 'POST', body: JSON.stringify({ action: 'delete', workspaceId }) })
            await load()
          } catch (e) {
            setError(e.message)
          }
        },
        [load],
      )

      const removeMachine = useCallback(
        async (machine, deleteWorkspaces) => {
          try {
            await api('/machines', { method: 'POST', body: JSON.stringify({ action: 'delete', id: machine.id, deleteWorkspaces }) })
            setConfirmDelete(null)
            await load()
          } catch (e) {
            setError(e.message)
          }
        },
        [load],
      )

      if (view.kind === 'form') {
        return h(
          'div',
          { className: 'dshr-panel' },
          h(MachineForm, {
            machine: view.machine,
            onCancel: () => setView({ kind: 'list' }),
            onSaved: async () => {
              setView({ kind: 'list' })
              await load()
            },
          }),
        )
      }

      if (!state) {
        return h('div', { className: 'dshr-empty' }, '正在打开…')
      }

      const machines = state.machines || []

      return h(
        'div',
        { className: 'dshr-panel' },
        h(
          'div',
          { className: 'dshr-bar' },
          h('div', { className: 'dshr-brand' }, h(Icon, { size: 16 }), '远程服务器'),
          h('div', { className: 'dshr-spacer' }),
          h('button', { className: 'dshr-btn', onClick: () => void load() }, '刷新'),
          h('button', { className: 'dshr-btn primary', onClick: () => setView({ kind: 'form', machine: null }) }, '添加服务器'),
        ),
        state.localOnlyWarning
          ? h('div', { className: 'dshr-warn' }, '这台 DSH 没有设密码，和你在同一个网络的人可能打开它，并用你的服务器。')
          : null,
        error
          ? h(
              'div',
              { className: 'dshr-error' },
              error,
              h('button', { className: 'dshr-link', onClick: () => setError('') }, '知道了'),
            )
          : null,
        notice
          ? h(
              'div',
              { className: 'dshr-notice' },
              h('b', null, `已进入 ${notice.title}`),
              h('p', null, `直接在右边的对话里说要做什么，比如：`),
              ...EXAMPLES.map((example) =>
                h(
                  'div',
                  { className: 'dshr-example', key: example },
                  h('span', null, example),
                  h('button', { className: 'dshr-link', onClick: () => copy(example) }, '复制'),
                ),
              ),
              notice.fallback ? h('p', { className: 'dshr-hint' }, '已创建好，点左边栏「远程 · …」进入。') : null,
            )
          : null,
        machines.length === 0
          ? h(
              'div',
              { className: 'dshr-empty-card' },
              h('h1', null, '让你的 AI 连上你自己的服务器'),
              h('p', null, '在上面查东西、改配置、跑命令。'),
              h('button', { className: 'dshr-btn primary', onClick: () => setView({ kind: 'form', machine: null }) }, '添加服务器'),
            )
          : h(
              'div',
              { className: 'dshr-list' },
              ...machines.map((machine) =>
                h(
                  'div',
                  { className: 'dshr-card', key: machine.id },
                  h(
                    'div',
                    { className: 'dshr-card-head' },
                    h('b', null, machine.name),
                    h('span', { className: `dshr-status ${machine.status}` }, statusText(machine)),
                  ),
                  h('div', { className: 'dshr-meta' }, `${machine.username}@${machine.host}${machine.port !== 22 ? `:${machine.port}` : ''}`),
                  machine.keyFileName ? h('div', { className: 'dshr-meta' }, `密钥 ${machine.keyFileName}`) : null,
                  h(
                    'div',
                    { className: 'dshr-actions' },
                    machine.needs === 'key'
                      ? h('button', { className: 'dshr-btn primary', onClick: () => setView({ kind: 'form', machine }) }, '选择密钥')
                      : machine.status === 'connected' || machine.auth !== 'password'
                        ? h('button', { className: 'dshr-btn primary', onClick: () => void enterOrConnect(machine), disabled: busy !== '' }, busy === 'enter' ? '正在进入…' : '进入服务器')
                        : h('button', { className: 'dshr-btn primary', onClick: () => void connect(machine), disabled: busy !== '' }, busy === `connect:${machine.id}` ? '正在连接…' : '连接'),
                    machine.status === 'connected' || machine.auth !== 'password'
                      ? h('button', { className: 'dshr-btn', onClick: () => void openPicker(machine, machine.workspaces?.[0]?.remoteRoot) }, '换个目录…')
                      : null,
                    h('button', { className: 'dshr-btn', onClick: () => setView({ kind: 'form', machine }) }, '编辑'),
                    h('button', { className: 'dshr-btn danger', onClick: () => setConfirmDelete(machine) }, '删除'),
                  ),
                  machine.workspaces?.length
                    ? h(
                        'div',
                        { className: 'dshr-ws' },
                        ...machine.workspaces.map((workspace) =>
                          h(
                            'div',
                            { className: 'dshr-ws-row', key: workspace.workspaceId },
                            h('span', { className: 'dshr-ws-title' }, workspace.title),
                            h('span', { className: 'dshr-ws-path' }, workspace.remoteRoot),
                            h('button', { className: 'dshr-link', onClick: () => void enter(machine.id, workspace.remoteRoot) }, '进入'),
                            h('button', { className: 'dshr-link danger', onClick: () => void removeWorkspace(workspace.workspaceId) }, '删除'),
                          ),
                        ),
                      )
                    : null,
                ),
              ),
            ),
        authPrompt
          ? h(
              'div',
              { className: 'dshr-modal' },
              h(
                'div',
                { className: 'dshr-dialog' },
                h(
                  'h3',
                  null,
                  authPrompt.mode === 'code'
                    ? '还要一个动态验证码'
                    : authPrompt.mode === 'passphrase'
                      ? '这把密钥设了密码'
                      : authPrompt.mode === 'password'
                        ? '输入登录密码'
                        : '这台服务器和上次连的不一样',
                ),
                h(
                  'p',
                  null,
                  authPrompt.mode === 'code'
                    ? '输入手机上的 6 位数字。'
                    : authPrompt.mode === 'passphrase'
                      ? '输入密钥的密码。'
                      : authPrompt.mode === 'password'
                        ? '只保存在内存，DSH 重启后要再输一次。'
                        : '可能重装过。如果是你重装的，可以继续；不确定就先别连。',
                ),
                authPrompt.mode === 'trust'
                  ? null
                  : h('input', {
                      className: 'dshr-input',
                      type: authPrompt.mode === 'code' ? 'text' : 'password',
                      inputMode: authPrompt.mode === 'code' ? 'numeric' : undefined,
                      autoFocus: true,
                      value: authPrompt.value,
                      onChange: (event) => setAuthPrompt({ ...authPrompt, value: event.target.value }),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter') void submitPrompt()
                      },
                    }),
                h(
                  'div',
                  { className: 'dshr-actions' },
                  h('button', { className: 'dshr-btn primary', onClick: () => void submitPrompt(), disabled: busy !== '' }, authPrompt.mode === 'trust' ? '继续连接' : '继续'),
                  h('button', { className: 'dshr-btn', onClick: () => setAuthPrompt(null) }, '取消'),
                ),
              ),
            )
          : null,
        confirmDelete
          ? h(
              'div',
              { className: 'dshr-modal' },
              h(
                'div',
                { className: 'dshr-dialog' },
                h('h3', null, `删掉「${confirmDelete.name}」？`),
                (confirmDelete.workspaces?.length || 0) > 0
                  ? h('p', null, `它下面还有 ${confirmDelete.workspaces.length} 个远程工作区，删掉后打不开。聊天记录会留着。`)
                  : h('p', null, '删掉后要重新添加才能再用。'),
                h(
                  'div',
                  { className: 'dshr-actions' },
                  confirmDelete.workspaces?.length
                    ? h('button', { className: 'dshr-btn danger', onClick: () => void removeMachine(confirmDelete, true) }, '删除服务器和它的工作区')
                    : null,
                  h('button', { className: 'dshr-btn', onClick: () => void removeMachine(confirmDelete, false) }, '只删服务器'),
                  h('button', { className: 'dshr-btn', onClick: () => setConfirmDelete(null), autoFocus: true }, '取消'),
                ),
              ),
            )
          : null,
        picker
          ? h(
              'div',
              { className: 'dshr-modal' },
              h(
                'div',
                { className: 'dshr-dialog' },
                h('h3', null, '选一个目录'),
                h('div', { className: 'dshr-path' }, picker.path || '主目录'),
                picker.loading
                  ? h('p', null, '正在读取…')
                  : picker.error
                    ? h('p', { className: 'dshr-error-text' }, picker.error)
                    : h(
                        'div',
                        { className: 'dshr-dirs' },
                        picker.path && picker.path !== '/'
                          ? h(
                              'button',
                              {
                                className: 'dshr-dir',
                                onClick: () => {
                                  const parent = picker.path.replace(/\/[^/]+$/, '') || '/'
                                  void openPicker(picker.machine, parent)
                                },
                              },
                              '..',
                            )
                          : null,
                        ...(picker.entries || []).map((name) =>
                          h(
                            'button',
                            {
                              className: 'dshr-dir',
                              key: name,
                              onClick: () => void openPicker(picker.machine, `${picker.path === '/' ? '' : picker.path}/${name}`),
                            },
                            name,
                          ),
                        ),
                      ),
                picker.truncated ? h('p', { className: 'dshr-hint' }, '目录太多，直接输入路径。') : null,
                h(
                  'div',
                  { className: 'dshr-row' },
                  h('input', {
                    className: 'dshr-input',
                    placeholder: '或直接输入路径',
                    value: picker.manual || '',
                    onChange: (event) => setPicker({ ...picker, manual: event.target.value }),
                  }),
                  h(
                    'button',
                    {
                      className: 'dshr-btn',
                      onClick: () => void enter(picker.machine.id, picker.manual || picker.path),
                      disabled: busy !== '',
                    },
                    picker.manual ? '到这里' : '在这里进入',
                  ),
                ),
                h(
                  'div',
                  { className: 'dshr-actions' },
                  h('button', { className: 'dshr-btn', onClick: () => setPicker(null) }, '取消'),
                ),
              ),
            )
          : null,
      )
    }

    const CSS = `
.dshr-panel{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsh-bg,#0f1115);color:var(--dsh-fg,#e7e9ee);font:13px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:auto}
.dshr-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(127,127,127,.22);position:sticky;top:0;background:var(--dsh-bg,#0f1115);z-index:2}
.dshr-brand{display:flex;align-items:center;gap:7px;font-weight:700}
.dshr-spacer{flex:1}
.dshr-btn{appearance:none;border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.10);color:inherit;border-radius:7px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.dshr-btn:hover{background:rgba(127,127,127,.18)}
.dshr-btn:disabled{opacity:.45;cursor:default}
.dshr-btn.primary{background:#2f81f7;border-color:#2f81f7;color:#fff}
.dshr-btn.danger{color:#ffb4ae;border-color:rgba(248,81,73,.35)}
.dshr-link{appearance:none;border:0;background:none;color:#6cb6ff;font:inherit;font-size:12px;cursor:pointer;padding:0}
.dshr-link.danger{color:#ffb4ae}
.dshr-list{display:flex;flex-direction:column;gap:10px;padding:12px}
.dshr-card{border:1px solid rgba(127,127,127,.22);background:rgba(127,127,127,.06);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px}
.dshr-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dshr-status{font-size:12px;color:var(--dsh-muted,#9aa4b2)}
.dshr-status.connected{color:#3fb950}
.dshr-meta{font-size:12px;color:var(--dsh-muted,#9aa4b2);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.dshr-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px}
.dshr-ws{border-top:1px dashed rgba(127,127,127,.22);margin-top:6px;padding-top:6px;display:flex;flex-direction:column;gap:4px}
.dshr-ws-row{display:flex;gap:8px;align-items:center;font-size:12px}
.dshr-ws-title{font-weight:600}
.dshr-ws-path{color:var(--dsh-muted,#9aa4b2);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.dshr-empty{display:flex;align-items:center;justify-content:center;height:100%;color:var(--dsh-muted,#9aa4b2)}
.dshr-empty-card{margin:32px 12px;padding:28px;border:1px solid rgba(127,127,127,.22);border-radius:14px;background:rgba(127,127,127,.05);display:flex;flex-direction:column;gap:10px;align-items:flex-start}
.dshr-empty-card h1{font-size:20px;margin:0}
.dshr-empty-card p{margin:0;color:var(--dsh-muted,#9aa4b2)}
.dshr-form{display:flex;flex-direction:column;gap:12px;padding:16px;max-width:620px}
.dshr-form h2{font-size:18px;margin:0}
.dshr-field{display:flex;flex-direction:column;gap:5px}
.dshr-field label{font-size:12px;color:var(--dsh-muted,#9aa4b2)}
.dshr-input{border:1px solid rgba(127,127,127,.28);background:rgba(0,0,0,.16);color:inherit;border-radius:7px;padding:7px 9px;font:inherit;font-size:13px;min-width:0}
.dshr-hint{font-size:11.5px;color:var(--dsh-muted,#9aa4b2)}
.dshr-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.dshr-choice{display:flex;gap:8px}
.dshr-choice-btn{border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.08);color:inherit;border-radius:7px;padding:6px 12px;font:inherit;font-size:12px;cursor:pointer}
.dshr-choice-btn.active{border-color:#2f81f7;background:rgba(47,129,247,.16)}
.dshr-drop{display:flex;flex-direction:column;gap:6px;align-items:flex-start;border:1px dashed rgba(127,127,127,.35);border-radius:10px;padding:12px}
.dshr-drop.dragging{border-color:#2f81f7;background:rgba(47,129,247,.08)}
.dshr-key-row{display:flex;gap:10px;align-items:center;font-size:12px}
.dshr-advanced{display:flex;flex-direction:column;gap:10px;padding:10px;border:1px dashed rgba(127,127,127,.25);border-radius:10px}
.dshr-error{max-width:620px;margin:8px 12px;padding:9px 12px;border:1px solid rgba(248,81,73,.35);background:rgba(248,81,73,.08);border-radius:9px;color:#ffb4ae;font-size:12.5px;display:flex;gap:10px;justify-content:space-between;align-items:center}
.dshr-warn{margin:8px 12px;padding:8px 12px;border:1px solid rgba(210,153,34,.35);background:rgba(210,153,34,.08);border-radius:9px;color:#e3b341;font-size:12px}
.dshr-notice{margin:8px 12px;padding:10px 12px;border:1px solid rgba(63,185,80,.3);background:rgba(63,185,80,.07);border-radius:10px;font-size:12.5px;display:flex;flex-direction:column;gap:4px}
.dshr-notice p{margin:4px 0 0;color:var(--dsh-muted,#9aa4b2)}
.dshr-example{display:flex;gap:10px;align-items:center;justify-content:space-between}
.dshr-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:20;padding:16px}
.dshr-dialog{width:min(520px,100%);max-height:80vh;overflow:auto;background:var(--dsh-bg,#0f1115);border:1px solid rgba(127,127,127,.3);border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:10px}
.dshr-dialog h3{margin:0;font-size:15px}
.dshr-dialog p{margin:0;color:var(--dsh-muted,#9aa4b2);font-size:12.5px}
.dshr-path{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#9ecbff;word-break:break-all}
.dshr-dirs{display:flex;flex-wrap:wrap;gap:6px;max-height:260px;overflow:auto}
.dshr-dir{border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.08);color:inherit;border-radius:7px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}
.dshr-dir:hover{background:rgba(127,127,127,.18)}
.dshr-error-text{color:#ffb4ae;font-size:12px}
`

    return {
      inject: ['slots'],
      apply(ctx) {
        services = { uiWorkspace: ctx.uiWorkspace, layout: ctx.layout }

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshRemoteSsh = '1'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        })

        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel)))

        ctx.effect(() =>
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 8, label: () => '远程' }, Icon),
          ),
        )
      },
    }
  },
})
