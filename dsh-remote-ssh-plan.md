# ~~dsh-remote-ssh 实施方案（新会话交接）~~

> **当前状态**：本文是历史实施交接方案，项目已经落地并经过后续迭代。
> ~~这份文档只写方案，**还没有写代码**。~~
> 当前实际行为以 [`dsh-remote-ssh/README.md`](./dsh-remote-ssh/README.md) 为准；下文已确认过期的内容用删除线标出。
>
> **2026-11-11 修订**：按「一个完全不懂技术的用户，不读手册，能不能自己走完」重写了第 0.1、2 节和交互相关实现（密钥上传、目录点选、一键进入、破坏性命令确认、重启后重连）。架构、安全基线、已核实事实不变。

---

## 0. 一句话目标

在本机 DSH Web 里，通过 SSH 操作多台服务器；~~**每台主机一个独立的「远程 · 主机名」工作区**~~ 现在**每台主机的主目录和每个自定义远端目录都可以有独立工作区**，远程会话和本机会话分开，模型用远程命令工具干活。

### 本次明确不做

- 不做远端 DSH 网页、隧道、token、端口转发。
- 不做交互式终端（xterm/PTY）。
- 不做 SFTP 专用文件工具、文件同步、批量上传下载。
- 不做 ProxyJump / 跳板机、`~/.ssh/config` 自动导入、系统钥匙串、Windows 远端、TUI/桌面端。
- **不依赖 `dsh-remote`**。这是独立插件，自己连 SSH、自己提供工具。

### 允许做、且必须做（原方案漏了）

- **通过表单上传一个密钥文件**（`<input type="file">` 读成文本，POST 给插件）。这不是「文件工具」，是登录凭据输入，普通用户手里只有下载下来的 `.pem`。
- **列远程目录供点选**（`ls -1p` 一次调用），不是文件同步。

### 关键限制（已确认）

DSH 的工作区成员规则是：**一个会话的 cwd 必须等于工作区目录**（`WorkspaceRegistry.attachSession` 会 realpath 后严格比较）。

所以：

- 不能把所有远端主机塞进同一个「远程」工作区；
- 可行的是**每台主机 / 每个远端目录一个工作区**，标题「远程 · 主机名 · 目录名」；
- 这些工作区各自成为独立分组，靠「远程 · 」前缀排在一起，本机工作区不受影响。

---

## 0.1 普通用户走查：原来会卡在哪，现在怎么改

结论：原方案能跑通，但一个不懂技术的用户会在这 12 处停下。每一条都已在第 2 节改成具体界面和文案。

| # | 用户在哪一步卡住 | 原方案会怎样 | 现在怎么改 |
|---|---|---|---|
| 1 | 左栏冒出「远程」，不知道是什么 | 空状态只有「还没有远程主机」 | 第一句用用户的话：「让你的 AI 连上你自己的服务器」，一个按钮「添加服务器」 |
| 2 | 表单第一格就是「地址 / 端口 / 用户名 / 认证方式」 | 全是术语，端口和认证方式无法回答 | 只问三样：地址、用户名、密码（或选密钥）；端口收进「高级」，默认 22 |
| 3 | 手里只有从阿里云下载的 `.pem`，不知道「密钥路径」是什么 | 只支持 `keyPath`，等于不可用 | 支持选择/拖入 `.pem`，内容存本机 0600，界面只显示文件名和大小，可删 |
| 4 | 连上之后不知道下一步 | 「连接」和「新建工作区」是两件事 | 连上后按钮直接变「进入服务器」，一下进到主目录 |
| 5 | 远端目录要手打，打错就「目录不存在」，`~` 还被拒绝 | 必须输入 POSIX 绝对路径 | 默认进登录用户主目录；要别处就点目录列表，手打只是备选；`~` 自动展开 |
| 6 | 「检查地址、端口和防火墙」——用户不会查 | 所有失败一句话 | 按原因分开：找不到地址 / 端口不通 / 用户名密码错 / 密钥不对 / 要验证码 / 目录不存在；每条只给一个下一步按钮 |
| 7 | 重启 DSH 后全变「未连接」，以为要重新配 | 只写「密码需重输」 | 卡片就地变成「需要密码 + 连接」，只问密码；密钥自动连；不出现「重新配置」 |
| 8 | 删除服务器/工作区会发生什么，没写 | 只有删除按钮 | 删除前一句后果说明 + 三个按钮，默认不删工作区 |
| 9 | 进入会话后文件面板是空的，以为文件丢了 | 只在模型提示里解释 | 工作区里放一份说明文件；面板写一句「文件在服务器上」 |
| 10 | 怕 AI 把服务器删坏，不敢用 | 没有任何确认环节 | 命中删除/重启/覆盖这类命令时，先弹一次人话确认；不确认不执行 |
| 11 | 服务器要 6 位动态验证码（2FA） | 只回「登录失败」 | 当场出现「验证码」一格，填一次继续 |
| 12 | 同一服务器同一目录多点两次，多出 `· 2` 的工作区 | 重名追加 `· 2` | 直接回到已有工作区，不再新建 |

**交互原则（写代码时按这个判）**

1. 能用默认值就不问：主目录、22 端口、`root`、名字默认用地址。
2. 能点选就不打字：认证方式点选、目录点选。
3. 一个错误 = 一句原因 + 一个按钮；按钮就是那一步的动作。
4. 说明只出现在用户**第一次**遇到它的地方，且只一句；不放教程段落。
5. 界面词表（必须统一）：服务器、登录密码、密钥文件、目录、连接、进入、工作区。
6. 界面禁用词：主机、端口（除「高级」）、认证方式、密钥路径、指纹、TOFU、agent、cwd、远端根、隧道、token、反向代理、ssh2。

---

## 1. 当前环境与已核实事实

| 项 | 值 |
|---|---|
| DSH | 0.2.2-rc.1 |
| Node | 24 |
| 工作目录 | `/opt/dsh-plugins` |
| 当前 Web 入口 | `https://api.comptar.cn:3000`（`dsh-https` 反代到 `127.0.0.1:3001`） |
| DSH 启动参数 | `--host 127.0.0.1 --port 3001 --public-url https://api.comptar.cn:3000/ --trusted-host api.comptar.cn` |
| 插件形态参考 | `dsh-penpot`：宿主半 + `client.js` + `cordis.patch.yml` + `node --test` |
| SSH 依赖 | `ssh2` 1.17.0（本机 `dsh-remote` 的嵌套依赖里已有，但新插件要自己声明并安装） |

### 已核实的 DSH 接口

- 工具执行上下文能拿到调用会话的 cwd：
  `exec.agent.session.header.cwd`
- 工具注册：
  `ctx.tools.register(defineTool({...}), { when: (context) => ... })`
  `when` 的 `context.agent.session.header.cwd` 可以决定本步是否暴露这个工具。
  `ToolDefinition` 本身**没有**审批/确认钩子，确认只能自己做（见 3.7）。
- 工具拦截（任何工具调用前同步判断，返回字符串即拒绝）：
  `ctx.tools.guard((exec) => string | undefined)`
- 系统提示按会话注入：
  `ctx.systemPrompt.section({ name, order, text: (promptContext) => ... })`
- 工作区：
  `ctx.workspaceRegistry.create(path, title)`、`resolveByPath(path)`、`list()`、`delete(id)`；
  客户端 `ctx.get('uiWorkspace').connectWorkspace(workspaceId)` 打开会话。
- 会话内原生提问（用于破坏性命令确认）：
  `ctx.userQuestions.ask({ questions: [...] })`，字段与 `ask_user_question` 工具一致。
- 重命名工作区：`ctx.workspaceController.rename(request: WorkspaceRenameRequest)`（`@Remote`，Host 侧能否直接调用实现时确认；不行就只改面板）。
- 插件路由不在 DSH 核心登录鉴权里，必须自己套：
  `ctx.get('connection')?.requestRejection(req)`；
  没有 `connection` 时用「同源 + 回环 Host」兜底。
- 当前 HTTPS 入口已有 `--trusted-host api.comptar.cn`，所以经 3000 访问时 Host 栅栏能通过；换域名/换机器部署时要保留 `--trusted-host`。
- **本 profile 的审批提示是关闭的**（`approval: never` / danger-full-access）。因此 `ctx.approval.request` 不会真的问用户，**不要用它做安全确认**。

### 现有 SSH 凭据的状态（重要）

本机 `dsh-remote` 保存的唯一主机：

- 名称：`阿里云成都`
- 地址：`47.108.204.29`，端口 22，用户 `root`
- 认证：私钥 `/root/.ssh/alycd`
- **没有保存密码**
- 工作区记录：`/opt`

但该私钥目前是坏的：

```text
ssh-keygen -y -f /root/.ssh/alycd
Load key "/root/.ssh/alycd": error in libcrypto
ssh-keygen -l -f /root/.ssh/alycd
/root/.ssh/alycd is not a key file.
```

备份 `/root/.ssh/alycd.broken-20261031-185918` 也同样损坏。
`ssh root@47.108.204.29` 的结果是 `Permission denied (publickey)`。

**结论：**

- 真机 E2E 目前被这把坏钥匙阻塞；不要尝试读取、打印、修复或重建它。
- 实现阶段先用**本地 SSH 测试服务器**验证 SSH 层、指纹、工具、工作区。
- 等用户提供可用的私钥/密码后，再补 47.108.204.29 的真机验收；没有真机就写「部分完成」。
- 不要把坏钥匙复制进新插件，也不要在日志/测试输出里出现它的内容。

### 工作区状态

`git status` 里目前有用户早先删除的 `dsh-running-sessions/`、`dsh-usage-query/` 未提交删除，以及未跟踪的 `out/`。

**新会话不要恢复这些删除，也不要提交 `out/`；本功能只新增 `dsh-remote-ssh/` 和根 README 一行。**

---

## 2. 用户看到的样子（不用手册走完）

### 2.1 入口与空状态

- 左栏入口：`远程`。面板标题：`远程服务器`。
- 空状态（第一屏，就这几句）：

```text
让你的 AI 连上你自己的服务器
在上面查东西、改配置、跑命令。

[ 添加服务器 ]
```

- 装好第一次打开就在左栏能看到；不需要刷新页面，不需要重启浏览器。

### 2.2 添加服务器

表单只有三行 + 一个折叠的「高级」：

```text
名字    [ 阿里云成都          ]   可留空，默认用地址
地址    [ 47.108.204.29      ]   在服务器控制台看到的 IP 或域名
怎么登录  ( ) 密码   ( ) 密钥文件

~~密码    [ •••••••••          ]   只保存在内存，DSH 重启后要再输一次~~
密码    [ •••••••••          ]   默认只在内存；可勾选「记住密码」加密保存

[ 连接并保存 ]   [ 取消 ]
```

规则：

- **地址框必须容错**，统一规范化后再校验：
  - 去掉首尾空格；
  - 去掉 `ssh://`、`https://`、`http://`、前缀 `ssh `；
  - `user@host` → 拆出用户名，地址留 host；
  - `host:2222` / `[::1]:22` → 拆出端口；
  - 去掉尾随 `/`；
  - 规范化后必须像 IPv4 / IPv6 / 域名，否则报「地址好像不对」。
- 用户名默认 `root`，下面一行小字：`不确定就填 root（Ubuntu 服务器用户名常是 ubuntu）`。
- 端口默认 22，**只在「高级」里出现**；只有一次连接因端口失败后，才自动展开「高级」。
- 密码：可显示/隐藏；不 trim 空格（密码可能有空格）。
- 密钥文件：

```text
怎么登录  ( ) 密码   (•) 密钥文件
密钥文件  [ 选择文件 ]   或把 .pem 拖进来
          阿里云/腾讯云下载的 .pem 就是这种，打开是一段以 -----BEGIN 开头的文字
```

- 上传后显示 `已保存 alycd.pem（1.7 KB）` + `[删除密钥]`，**不回显内容**；第一次保存时一行提示：`密钥存在这台机器上，只有本机的 DSH 能读。`
- 密钥带密码时：内联出现 `密钥密码 [      ]` + `[继续]`，不另报错。
- 密钥上限 32KB（PEM 一般 2–5KB）；不是文本密钥（比如 `.ppk`）时提示 `这个文件读不出来，换成 .pem 或 id_rsa 这种文本密钥。`
- 「高级」里只有两项：`端口`、`用本机已有的密钥路径`（给会 ssh 的人，默认折叠）。
- 保存即连接，**不需要先保存再点连接**。
- 失败时表单不关、不清空，错误显示在对应那行下面，按钮变 `重试`。
- 提交中：按钮显示 `正在连接…` 且不可重复点。

### 2.3 连不上时看到什么（每条只有一句原因 + 一个动作）

| 远端实际原因 | 界面文案 | 按钮 |
|---|---|---|
| 域名/IP 解析失败 | 找不到「47.108.204.29」这个地址 | [改地址] |
| 端口拒绝 / 超时 / 主机不可达 | 连不上 47.108.204.29:22。服务器可能没开机，或安全组没放行这个端口 | [重试] [改端口] |
| 用户名或密码错 | 登录被拒了。检查用户名和密码（Ubuntu 服务器用户名常是 ubuntu） | [重填密码] |
| 密钥不被接受 | 这台服务器不认这把密钥 | [换一把] [改用密码] |
| 密钥有密码 | （不报错）内联 `密钥密码` 输入框 | [继续] |
| 需要动态验证码 | 这台服务器还要一个动态验证码 | `[ 6 位数字 ]` [继续] |
| 指纹变了（见 3.5） | 这台服务器和上次连的不一样，可能重装过。如果是你重装的，可以继续 | [继续连接] [取消] |
| 目录不存在 | 这台服务器上没有 /xxx 这个目录 | [回到主目录] [换一个目录] |
| 没权限 | 这个操作需要更高权限（root） | （由模型用人话说，不弹原始报错） |
| 连接断了 | 连接断了 | [重新连接] |

- 错误里不出现 `ECONNREFUSED`、`Error:`、`ssh2`、堆栈；原始信息只进 `audit.jsonl` 的 `detailCode` 字段。
- 验证码/密钥密码只再试**一次**，避免用户被无限弹窗。

### 2.4 连上之后：一步进入

- 主机卡片：

```text
阿里云成都
root@47.108.204.29          ● 已连接
[ 进入服务器 ]   [ ⋯ ]
```

- `进入服务器` = 用登录用户的**主目录**（远端执行 `printf '%s\n' "$HOME"` 得到）建/复用工作区，并直接打开会话。
- 进入后面板留在这一页，显示：

```text
已进入 阿里云成都（/root）
直接在右边的对话里说要做什么，比如：
 · 看看磁盘还剩多少空间   [复制]
 · 网站为什么打不开       [复制]
 · 最近有什么报错         [复制]
```

- 工作区标题：
  - 主目录 → `远程 · 阿里云成都`
  - 其它目录 → `远程 · 阿里云成都 · /var/www`（**写完整路径**，不要只写 `www` / `opt`）
- 再次点「进入服务器」= 回到同一个工作区，历史对话还在；**不新建、不出现 `· 2`**。
- 想开第二个：`[⋯] → 换个目录…`。
- 卡片显示 `工作区 2` 可展开，列出这个服务器下的远程工作区和「进入 / 删除」。

### 2.5 换个目录（不用打字）

```text
目录  /var/www
[ .. ] [ html ] [ blog ] [ logs ]
或直接输入：/var/www/blog
[ 在这里进入 ]
```

- 打开时停在登录用户主目录；只列目录，最多 200 项；超了提示 `目录太多，直接输入路径`。
- 用户不用知道 `~` 是什么；想回主目录点面包屑第一格。
- 打不开（没权限）→ `这个目录打不开（没权限）` + [上一级]。
- 手打路径仍然支持，但只作为备选；`~`、`~/xxx`、相对 `www` 都要先展开成绝对路径再校验。

### 2.6 进入后的第一屏（会话里）

- 工作区本地目录里放一份 `说明-这是远程工作区.md`（文件面板能看到）：

```text
这个工作区对应服务器 47.108.204.29 上的 /var/www。
对话里让 AI 做的事都在那台服务器上执行，不在这台电脑上。
这里显示的文件是空的，这是正常的。
要换个目录，回到「远程服务器」面板点「换个目录」。
```

- 模型侧由 3.8 的系统提示保证：问服务器的事只用远程命令回答，不用本机工具。

### 2.7 DSH 重启之后

- 密钥 / agent：卡片自动恢复 `● 已连接`，用户什么都不用做。
- 密码：卡片显示 `● 需要密码` + `[连接]`；点开**只有一个密码框**，地址和用户名不再问；输完回到原会话。
- 不出现「配置丢失」「请重新添加服务器」这类词。

### 2.8 改名 / 删除

- 改名：`[⋯] → 改名`。工作区标题尽量跟着改（`workspaceController.rename`）；改不动就只改面板，不提示、不报错。
- 删除服务器（有工作区时）：

```text
删掉「阿里云成都」？
它下面还有 2 个远程工作区，删掉后打不开。聊天记录会留着。
[ 删除服务器和它的工作区 ]   [ 只删服务器 ]   [ 取消 ]
```

默认焦点在「取消」。

- 删除工作区：`[⋯] → 删除工作区` → `这个工作区会从左边栏消失，聊天记录还在。` `[删除] [取消]`。
- 删除工作区**只删注册和元数据，不删本地目录**（目录里有说明文件和会话 cwd，删了会话会打不开）。

### 2.9 安全提醒（只在这一种情况下出现）

本机 DSH 监听在非回环地址时，面板顶部一条：

```text
这台 DSH 没有设密码，和你在同一个网络的人可能打开它，并用你的服务器。
[ 我知道了 ]
```

不出现「反向代理」「token」「设访问密码的教程」。当前部署 `127.0.0.1:3001` 不会触发。

### 2.10 文案禁区

- 界面不出现：主机、端口（除「高级」）、认证方式、密钥路径、指纹、TOFU、agent、cwd、远端根、工作区元数据、隧道、token、反向代理、ssh2。
- 错误不出现：堆栈、错误码、`Error:`。
- 不放教程段落；说明只放在第一次用到它的地方，一句。

---

## 3. 架构

### 3.1 目录

```text
/opt/dsh-plugins/dsh-remote-ssh/
  package.json
  cordis.patch.yml
  index.js                 # re-export lib/index.js
  icon.svg
  client.js                # 浏览器半
  README.md
  lib/
    index.js               # 入口：组装、生命周期
    config.js              # DSH_HOME、数据目录、常量
    settings.js            # machines 的 JSON 存储 + 地址规范化
    keys.js                # 上传密钥的存取（0600，不回显）
    hostkey.js             # TOFU 指纹
    errors.js              # SSH 错误 -> 第 2.3 节文案
    ssh.js                 # ssh2 连接池 / exec / 2FA
    dirs.js                # 远端目录列表
    workspaces.js          # 本地目录、元数据、注册/列出/删除/复用
    tools.js               # remote_exec + 本机工具拦截
    confirm.js             # 破坏性命令识别 + 一次确认
    prompt.js              # 条件系统提示
    routes.js              # HTTP API + guard
    audit.js               # 脱敏 JSONL
  test/
    settings.test.js
    keys.test.js
    hostkey.test.js
    errors.test.js
    dirs.test.js
    workspaces.test.js
    tools.test.js
    confirm.test.js
    guard.test.js
    ssh.integration.test.js
```

### 3.2 数据目录

`$DSH_HOME/dsh-remote-ssh/`：

```text
settings.json                                主机清单（不含密码、不含密钥内容）
known_hosts.json                             主机指纹
keys/<machineId>.pem                         用户上传的密钥（0600），可删
workspaces/<id>/                             本地目录，同时是会话 cwd / 工作区路径
workspaces/<id>/.dsh-remote-ssh.json         该工作区的远端信息
workspaces/<id>/说明-这是远程工作区.md        给用户和模型看的四行说明
audit.jsonl                                  操作记录（脱敏、轮转）
```

`DSH_HOME` 解析顺序：

1. `ctx.get('dshHomePath')()`（如果存在）；
2. `process.env.DSH_HOME`；
3. `~/.dsh`。

测试可用 `DSH_REMOTE_SSH_DIR` 覆盖整个数据目录，避免碰真实数据。

### 3.3 `settings.json`

```json
{
  "version": 1,
  "machines": [
    {
      "id": "uuid",
      "name": "阿里云成都",
      "host": "47.108.204.29",
      "port": 22,
      "username": "root",
      "auth": "key",
      "keySource": "stored",
      "keyFileName": "alycd.pem",
      "keyBytes": 1732,
      "createdAt": "2026-11-11T00:00:00.000Z",
      "updatedAt": "2026-11-11T00:00:00.000Z"
    }
  ]
}
```

- `auth`: `password` | `key` | `agent`（`agent` 只在「高级」里）。
- `keySource`: `stored`（上传的，内容在 `keys/<id>.pem`）| `path`（用户填的本机路径，只在高级里）。
- **不存** `password`、`passphrase`、密钥内容到 `settings.json`。
- 密钥内容**只**存 `keys/<machineId>.pem`，0600；接口只返回 `keyFileName` / `keyBytes` / `hasPassphrase`，永不回显内容；删除时连文件一起删。
- ~~密码/口令只放宿主内存 `Map<machineId, {password?, passphrase?, code?}>`；断开或 DSH 重启即清空。~~ 密码默认只在内存；勾选「记住密码」后会加密写入 `passwords.json`，DSH 重启时加载。口令和验证码仍只在内存。
- 文件 0600；目录 0700；原子写（临时文件 + rename）。
- 地址规范化在 `settings.js` 里做，写入前完成（规则见 2.2）。

### 3.4 工作区元数据

`workspaces/<id>/.dsh-remote-ssh.json`：

```json
{
  "version": 1,
  "machineId": "uuid",
  "host": "47.108.204.29",
  "port": 22,
  "username": "root",
  "remoteRoot": "/var/www",
  "title": "远程 · 阿里云成都 · /var/www",
  "createdAt": "2026-11-11T00:00:00.000Z"
}
```

- 不含密码/密钥内容。
- 本地目录里除了说明文件不放别的；模型通过远程工具读写远端，不依赖本地文件。
- 元数据损坏/缺失时，该工作区不参与远程路由（工具拒绝），不要猜主机。
- 删除工作区时：`workspaceRegistry.delete(id)`，meta 改名 `.removed`（防止再次被当成远程工作区），**本地目录保留**。

### 3.5 SSH 池

`lib/ssh.js`：

- `ssh2.Client`；
- key：`host:port:username`；
- 同一主机多个工作区复用连接；
- 连接参数：
  - `readyTimeout: 15000`
  - `keepaliveInterval: 15000`
  - `keepaliveCountMax: 3`
  - `tryKeyboard: true`
  - `hostVerifier: (key) => hostkey.verify(host, port, key)`
- 认证：
  - `password`：`password` + keyboard-interactive 应答；
  - `key`：`keySource === 'stored'` 时读 `keys/<id>.pem`；`path` 时 `readFileSync(expandHome(keyPath))`；可选 `passphrase`；
  - `agent`：`process.env.SSH_AUTH_SOCK`，Windows 用 `\\.\pipe\openssh-ssh-agent`。
- **keyboard-interactive 多轮**（2FA 必需）：
  - prompt 命中 `/password|passphrase|密码/i` → 回密码；
  - 其它 prompt → 回本次请求带的 `code`；
  - 没有 `code` 且需要 → 抛 `NEED_CODE`，UI 出验证码框，最多再试一次；
  - 已尝试过验证码仍失败 → 走普通「登录被拒」文案，不再弹。
- **`test(machine, secret)`**：执行 `printf '%s\n' "$HOME"; hostname`，返回 `{ home, hostname }`；不暴露任意命令接口。`home` 用于 2.4 的默认目录。
- 不自动重连；连接断开时从池里移除，工具报「连接断开」并让 UI 出「重新连接」。
- `exec(machine, secret, command, { timeoutMs, signal })`：
  - 收集 stdout/stderr；
  - 200KB 截断；
  - 超时/取消时 `stream.signal('TERM')` 并结束；
  - 返回 `{ stdout, stderr, code, truncated, timedOut }`。
- 错误归类（`errors.js`，映射到 2.3 的文案）：
  `ENOTFOUND`/`EAI_AGAIN` → 地址；`ECONNREFUSED`/`ETIMEDOUT`/`EHOSTUNREACH` → 端口/网络；
  认证失败 → 用户名/密码/密钥；密钥加密 → 密钥密码；hostVerifier 拒绝 → 指纹。
  ssh2 的原始 message 只进 `detailCode`，**不进界面**；实现时用真实报错校准这组映射。

### 3.6 工作区创建

`lib/workspaces.js`：

1. `remoteRoot` 规范化：`~`、`~/xxx`、相对路径先按登录用户主目录展开，再去掉尾随 `/`；必须是绝对路径。
2. 通过 SSH 执行 `cd <quoted path> 2>/dev/null && pwd -P`：成功拿到真实绝对路径；失败报「目录不存在」。
3. **复用优先**：同 `machineId + remoteRoot` 已有工作区 → 直接返回它，不新建、不加 `· 2`。
4. 新建时创建 `workspaces/<uuid>/`（0700），写说明文件（0644）。
5. 写入 `.dsh-remote-ssh.json`（0600）。
6. 标题：
   - 主目录 → `远程 · ${machine.name || machine.host}`；
   - 其它 → `远程 · ${name} · ${realPath}`。
7. `workspaceRegistry.create(localDir, title)`；
   - `resolveByPath(localDir)` 已存在则复用，不重复注册。
8. 返回 `{ workspaceId, title, localDir, remoteRoot, created }`。

客户端收到后等待 Workspace 快照出现，再 `uiWorkspace.connectWorkspace(workspaceId)`；失败就指数退避重试最多 5 秒，仍失败才显示一句「已创建好，点左边栏『远程 · …』进入」。

`lib/dirs.js`：

- `list(machine, path)`：`ls -1pA <quoted path> 2>&1`，只保留以 `/` 结尾的项，去掉 `./` `../`，最多 200；
- 路径必须先规范化（同 3.6 第 1 步）；
- 失败按错误文案返回，不抛原始栈。

### 3.7 工具与路由

`lib/tools.js` 只注册一个工具：

```text
remote_exec
  description: 在远程工作区对应的主机上执行 shell 命令；仅远程工作区会话可用。
  parameters:
    command: string, required
    cwd: string, optional（默认远端根）
    timeoutMs: integer, optional（1000..600000，默认 120000）
    confirm: boolean, optional（只在命令被判定为破坏性且无法向用户确认时使用）
```

执行：

1. `const cwd = exec.agent.session.header.cwd`
2. `const binding = workspaces.resolveByCwd(cwd)`
3. 没有 binding → 抛错「这个会话不是远程工作区，不能用远程工具。」
4. `machine = store.getMachine(binding.machineId)`；找不到 → 抛错。
5. `secret = store.getSecret(machine.id)`；缺密码/口令 → 抛错，提示去面板连接。
6. **破坏性命令确认（新增，见 `confirm.js`）**：
   - 命中规则（可配置，默认这几条）：

     ```js
     /\brm\s+(-[A-Za-z]*[rf]|--recursive|--force)/
     /\bmkfs(\.|\s)/
     /\bdd\s+[^\n]*\bof=\/dev\//
     /\b(shutdown|reboot|poweroff|halt)\b/
     /\bsystemctl\s+(stop|disable|mask)\b/
     /\btruncate\s+-s\s*0\b/
     /(^|\s)>\s*\/(etc|boot|usr|var\/lib)\//
     /\bchmod\s+-R\s+777\s+\//
     ```

   - 命中且 `confirm !== true` → 调 `ctx.userQuestions.ask`，只问一次、60 秒超时：

     ```text
     header:   确认
     question: AI 想在这台服务器上执行一条会改动东西的命令。
               <命令原文>
               <一句人话后果，例如：会删掉这个目录，删了找不回来。>
     options:  [不要执行]  [执行]
     ```

     默认选中「不要执行」。
   - 用户选「执行」→ 继续执行；选「不要执行」/超时/`ask` 不可用 → 不执行，返回给模型：
     `用户没有确认这条命令，没有执行。换一种不破坏的做法，或者先问清楚。`
   - `confirm: true` 只是给「`ask` 不可用但用户在聊天里已经明确说过要删」留的出口；提示里写死规则（见 3.8）。
7. 计算远端 cwd：
   - 无 `args.cwd` → `binding.remoteRoot`；
   - 相对路径 → `posix.join(binding.remoteRoot, cwd)`；
   - 绝对路径 → 原样。
8. 完整命令：`cd <shellQuote(cwd)> && <command>`；`cwd === '/'` 时 `cd /`。
9. `pool.exec(...)`，返回文本：

```text
<stdout>
<stderr>
[exit code: N]
[输出已截断]
[命令超过 N 秒，已经停止。如果是在看日志，改成 tail -n 100 这种一次性命令。]
[这台服务器当前用户没有权限，可能是 root 才能做。]
```

- 最后两行只在 `timedOut` / `stderr` 命中 `Permission denied` 且 `code !== 0` 时追加。
- 输出 schema 用 `textOut` 形状：

  ```js
  {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string', required: true } }
    },
    render: (_args, value) => [{ type: 'text', text: value.text }]
  }
  ```

- 通过 `ctx.tools.register(definition, { when })` 注册；
  `when: (context) => Boolean(workspaces.resolveByCwd(context.agent?.session?.header?.cwd))`
  这样本机会话不会看到这个工具。
- 工具执行时仍然再校验一次 cwd，不能只靠 `when`。

**本机工具拦截（新增，防止「连错机器」）**

`lib/index.js` 里注册一次：

```js
ctx.tools.guard((exec) => {
  const cwd = exec.agent?.session?.header?.cwd
  if (!cwd || !workspaces.resolveByCwd(cwd)) return undefined
  if (!localToolNames.includes(exec.name)) return undefined
  return '这个会话是远程工作区，本机工具不能用；请用 remote_exec。'
})
```

- `localToolNames` 走 Config，默认 `bash`、`shell`、`exec`、`run_command`、`read`、`write`、`edit`、`glob`、`grep`、`apply_patch`。
- 不同 profile 的本机工具名不同，**用配置覆盖**；漏网的靠 3.8 的提示兜底（已列入风险）。

### 3.8 系统提示

`lib/prompt.js`：

```js
ctx.systemPrompt.section({
  name: 'dsh-remote-ssh',
  order: 88,
  text: (promptContext) => {
    const cwd = promptContext?.agent?.session?.header?.cwd
    const binding = workspaces.resolveByCwd(cwd)
    if (!binding) return ''
    return [
      '## Remote workspace',
      `This session is bound to the server ${binding.username}@${binding.host}:${binding.port}, remote root ${binding.remoteRoot}.`,
      'The local directory of this session is empty and is NOT the server. Local file tools and any local shell tool run on the DSH host, a different machine. Never use them to answer questions about the server, and never run local commands as a substitute.',
      'Do everything on the server through remote_exec: reading files (cat / head / tail), listing (ls), searching (grep), editing (sed / tee), services (systemctl / docker).',
      'Never use follow or streaming forms (tail -f, journalctl -f, watch, top, docker logs -f); they hang until the timeout. Use one-shot forms: tail -n 50, journalctl -n 50 --no-pager.',
      'Check the exit code in the tool result before claiming success. If output was truncated, say so and offer a narrower command.',
      'If a command times out, say it was stopped and offer a smaller one. If it fails with Permission denied, say the server needs a higher-privilege user (usually root) and give the exact command; do not guess passwords or retry with sudo -S.',
      'Destructive commands (rm -rf, mkfs, systemctl stop, overwriting /etc, ...) show the user a confirmation dialog automatically. Do not try to bypass it, and do not re-ask the same question yourself.',
      'If the user asks about a different server or about this computer, tell them to open that server\'s remote workspace instead.',
      'The user is not technical: explain in plain Chinese what you are about to change before changing it.',
    ].join('\n')
  },
})
```

### 3.9 HTTP API

全部在 `/plugins/dsh-remote-ssh/api/...`，每个请求先过 guard。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/state` | 主机、工作区、连接状态、`homeDir`、`needs`（`password`/`code`/`none`）、`hostKeyChanged`、`workspaceCount`、非回环提醒；不含密码和密钥内容 |
| POST | `/machines` | 新增/修改/删除主机；可带本次密码（只进内存）、`keyFile`（文件名+文本内容，≤32KB，存 `keys/`） |
| POST | `/connect` | `{ machineId, password?, code?, keyPassphrase? }`；成功返回 `{ home, hostname }` |
| POST | `/enter` | `{ machineId, path? }` → 建/复用工作区，返回 `workspaceId / title / created` |
| GET | `/ls?machineId=&path=` | 列远端目录（只目录，≤200） |
| DELETE | `/workspaces/:id` | 删工作区（保留本地目录） |
| POST | `/trust` | 指纹变更后明确信任 |
| GET | `/audit` | 最近操作记录，已脱敏 |

错误统一：

```json
{ "ok": false, "code": "NEED_PASSWORD", "error": "一句话中文" }
```

- `NEED_PASSWORD` / `NEED_CODE` / `NEED_PASSPHRASE` / `HOSTKEY_MISMATCH` / `NOT_A_DIRECTORY` / `PERMISSION_DENIED` 用 409 或 400。
- 请求体上限 64KB；POST 必须 `content-type: application/json`。
- 所有接口加 `cache-control: no-store`。
- `/state` 只回 `keyFileName`、`keyBytes`、`hasPassphrase`，**永不回密钥内容**。

### 3.10 Guard

```js
function guard(ctx, req, res) {
  const connection = ctx.get('connection')
  const rejection = typeof connection?.requestRejection === 'function'
    ? connection.requestRejection(req)
    : fallbackRejection(req)
  if (rejection !== undefined) {
    res.writeHead(rejection, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(rejection === 401 ? 'unauthorized' : 'forbidden')
    return false
  }
  return true
}
```

`fallbackRejection`：

- `sec-fetch-site: cross-site` → 403；
- `Origin` 与 `Host` 不一致 → 403；
- `Host` 不是回环 → 403。

当前部署有 `--trusted-host api.comptar.cn`，所以 `connection.requestRejection` 能通过；换域名时要保留。

---

## 4. 安全

- 每个接口都过 guard；不能因为「本机用」就省。
- ~~密码/口令/验证码只存内存；不写 settings、meta、audit、日志、错误。~~ 密码默认只在内存；只有用户勾选「记住密码」才用 AES-256-GCM 加密写入 `passwords.json`。口令、验证码、密码明文都不写 settings、meta、audit、日志、错误。
- 私钥：
  - 默认只存路径；
  - **用户上传时，内容存 `keys/<id>.pem`（0600），接口不回显、不进日志/审计、可一键删除。**
  - 这是对原「私钥只存路径」的有意放宽：普通用户手里只有下载下来的 `.pem`，给路径等于不给用。
- 主机指纹 TOFU：
  - 首次记录 SHA256；
  - 变更时阻断，`/trust` 明确信任后才更新；
  - 指纹文件 0600；
  - 变更提示用 2.3 的人话，不出现「指纹」二字。
- 破坏性命令必须先问一次；问不到就不执行（fail closed）。
- 远程工具只对远程工作区会话开放；本机会话在 `when` 阶段就看不到，执行时再拒绝一次。
- 远程会话里拦本机 shell/文件工具（3.7），防止模型在错的机器上执行。
- 不在本机/远端开任何监听端口。
- 本机 DSH 非回环监听时，面板显示 2.9 的提醒；不自动改配置。
- 审计只记时间、动作、主机、结果、退出码、是否触发确认；**不记命令原文**（命令里可能有密码），只记长度和前 8 位哈希。

---

## 5. 执行顺序（新会话照这个做）

### 阶段 0：准备

1. 读 `/root/.dsh/AGENTS.md`、`/opt/dsh-plugins/README.md`、本文件。
2. `cd /opt/dsh-plugins && git status`；确认不要恢复已删除的旧插件，不要提交 `out/`。
3. 建目录 `dsh-remote-ssh/`，按 `dsh-penpot` 的包形态写 `package.json`、`cordis.patch.yml`、`index.js`。
4. 在插件目录安装 `ssh2@1.17.0`，生成 `pnpm-lock.yaml` 或 `package-lock.json`。
5. 先跑一个空的 `node --test`，确认测试环境正常。

### 阶段 1：设置 + 地址规范化 + 密钥 + 指纹 + 错误

- `settings.js`（含 2.2 的地址规范化）、`keys.js`、`hostkey.js`、`errors.js`。
- 单测：字段校验、地址规范化各形态、原子写、0600、密钥存取不回显、首次/相同/变更指纹、错误映射到 2.3 文案、脱敏。
- 验收：`node --test` 全过。

### 阶段 2：SSH 池 + 本地集成测试

- `ssh.js`：连接、密码/密钥/agent、keyboard-interactive（含验证码两轮）、exec、超时、截断、`test()` 返回 home/hostname。
- 本地测试服务器 `test/ssh.integration.test.js`：
  - 用 `crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })` 生成 host key；
  - `ssh2.Server` 监听 `127.0.0.1:0`；
  - 密码认证 `test`；
  - 再加一个要求验证码的 keyboard-interactive 分支；
  - `exec` 用 `spawn('/bin/sh', ['-c', command])` 执行；
  - 测试 `echo ok`、`$HOME`、错误密码、指纹 TOFU。
- 不使用坏掉的 `/root/.ssh/alycd`。
- 验收：`node --test` 全过；本地服务器上 `remote_exec` 能返回输出。

### 阶段 3：工作区 + remote_exec + 确认 + 提示 + 路由

- `workspaces.js`：默认主目录、`cd && pwd -P` 校验、复用去重、标题、说明文件、删除、`resolveByCwd`。
- `dirs.js`：目录列表。
- `tools.js`：`remote_exec`、`when`、执行时二次校验、输出格式、超时/无权限追加行。
- `confirm.js` + `ctx.userQuestions.ask`：破坏性命令确认；`ask` 不可用时 fail closed。
- 本机工具 guard。
- `prompt.js`：3.8 的条件注入。
- `routes.js`：state / machines / connect / enter / ls / workspaces / trust / audit。
- 单测：cwd 路由、根外拒绝、命令 quoting、超时/截断、确认拒绝、本机会话拒绝、本机工具拦截、路由 guard。
- 验收：本地 SSH 测试服务器上建工作区（远端根用临时目录），注册成功；模拟 cwd 调用工具返回正确；本机 cwd 调用被拒；破坏性命令被确认框挡住。

### 阶段 4：客户端面板

- `client.js`：侧栏「远程」入口 + 「远程服务器」面板。
- 空状态、主机表单（地址容错、密钥上传/拖入、高级折叠）、内联错误、`正在连接…`。
- 连上后「进入服务器」；`换个目录…` 目录选择器；第一次进入提示 + 三条示例（复制到剪贴板）。
- 重连只问密码；删除服务器三按钮；删除工作区。
- 文案按第 2 节，逐条对照 2.10 的禁用词自查。
- 验收：临时 profile 里能看到面板、能建主机/工作区、能点选目录；不要求真机。

### 阶段 4.5：陌生用户走查（必须做，见 6.2）

按 6.2 的 10 步自己走一遍（最好隔一天，或用没看过方案的人）。任何一步需要打开 README、需要猜、需要别人解释 → 算失败，回去改文案或改流程，改完再走一遍。

### 阶段 5：安装、验收、文档、提交

- 插件 `README.md`：安装、第一次使用、远端要求、安全、限制、常见问题、回滚。
- 根 `README.md` 表格加一行：`dsh-remote-ssh` 0.1.0，描述「每台主机一个远程工作区，模型用 remote_exec 操作远端」。
- 装进 web profile：
  ```bash
  plugin_manager action=install_bundle target=/opt/dsh-plugins/dsh-remote-ssh
  # 或
  dsh plugin --profile web add /opt/dsh-plugins/dsh-remote-ssh
  ```
- 确认 `dsh.profile.bundles` 含包名：
  ```bash
  dsh --profile web --dump-config | grep -A4 'id: dsh-remote-ssh'
  ```
- **确认与 `dsh-remote` 的关系**：两个插件同时启用时，会话里会同时出现 `rw_*` 和 `remote_exec`，模型可能选错。至少确认新插件在远程会话里只暴露 `remote_exec`（提示已写）；如仍串线，在 web profile 里停用 `dsh-remote` 并在交付说明里写一句。不要动它已有的会话数据。
- 重启：`systemctl restart dsh-web` 或 dsh-restart；会中断当前会话。
- 打开 `https://api.comptar.cn:3000`，登录后看左侧栏「远程」，按 6.2 再走一遍。
- 真机 E2E：见第 6 节；没有可用凭据就写「部分完成」。
- 本地提交，不 push；提交信息用中文 Conventional Commits，例如：
  `feat(dsh-remote-ssh): 增加远程 SSH 工作区与 remote_exec`

---

## 6. 测试清单

### 6.1 自动测试

- `settings`：主机字段校验、端口范围、auth 枚举、地址规范化（`ssh://`、`user@host:2222`、`https://`、空格、尾斜杠）、原子写、0600。
- `keys`：上传/读取/删除、0600、超 32KB 拒绝、非文本拒绝、**任何接口和错误里不出现内容**。
- `hostkey`：SHA256 指纹、首次记录、相同通过、变更阻断、`trust` 更新。
- `errors`：每类 SSH 错误映射到 2.3 的文案；原始 message 只进 `detailCode`。
- `dirs`：只返回目录、200 上限、`..` 不来自远端、路径 quoting、无权限文案。
- `workspaces`：
  - `resolveByCwd` 命中工作区根/子目录；
  - 根外、缺失 meta、损坏 meta 返回 null；
  - 默认主目录、`~`/相对路径展开、`pwd -P` 真实路径；
  - 同机器同目录复用（`created === false`，不出现 `· 2`）；
  - 标题规则（主目录不带路径、其它带完整路径）；
  - 说明文件写入；
  - 删除后注册消失、本地目录保留、meta 失效。
- `tools`：
  - 本机 cwd 拒绝；
  - 相对/绝对 cwd 解析；
  - 命令 quoting（含空格、单引号）；
  - 超时、输出截断、退出码格式、超时追加行、无权限追加行；
  - `when` 本机 false、远程 true；
  - 本机会话里本机工具放行、远程会话里被 guard 拦。
- `confirm`：8 条规则各命中一次；`ask` 返回「执行」/「不要执行」/超时三种结果；`confirm: true` 直接放行；未命中规则不弹窗。
- `guard`：跨站 403、Origin/Host 不一致 403、非回环 Host 403、正常通过。
- `ssh.integration`：本地 `ssh2.Server` 密码认证、验证码两轮、exec、错误密码、指纹 TOFU、`$HOME` 返回。
- 脱敏：密码、passphrase、验证码、`token=` 不出现在审计/错误；命令原文不落审计。

### 6.2 陌生用户走查（不用手册，10 步）

不给你任何解释，只打开那个页面，能不能：

1. 在左栏找到「远程」，并在 30 秒内加完一台服务器？
2. 手上只有 `ssh root@47.108.204.29` 这段文字，直接粘进地址框就能用？
3. 只有从阿里云下载的 `.pem`，不知道「路径」也能登录？
4. 密码打错一次，能自己改对并再试？
5. 连上后，不用问任何人就进到服务器？
6. 要进 `/var/www`，全程不打字也能选到？
7. 进去后，知道第一句该说什么（或点一条示例）？
8. 关掉重开 / 重启 DSH 后，能自己回到原来的对话？
9. 想删掉一台服务器，点之前就知道会发生什么？
10. 让 AI 删一个目录，先被问了一次才执行？

记录：哪一步卡住 / 想去找说明 / 点错。**都算失败**，改文案或改流程，直到 10 步全过。

---

## 7. 验收标准

- 自动测试全过，没有跳过。
- 本地 `ssh2.Server` 集成测试通过（SSH 连接、exec、指纹、验证码）。
- 6.2 的 10 步全过，并且**全程没有打开 README**。
- 真机 8 条全过，才写「完成」；没有真机就写「部分完成」：
  1. 添加主机，密码或密钥连接成功；指纹首次记录。
  2. 点「进入服务器」；左侧栏出现「远程 · 主机」，本机工作区不变。
  3. 进入会话：
     - 问「服务器主机名」，返回远端主机名（不是 DSH 那台）；
     - `systemctl --failed` 返回服务状态；
     - `cat /etc/hostname` 正常。
  4. 回本机会话，`remote_exec` 不可见或调用被拒。
  5. 两台主机各建工作区，命令结果不串线。
  6. 重启 DSH；工作区还在，密钥主机直接可用，密码主机只问一次密码。
  7. 跨站 POST 403、未登录 401；日志/审计无密码、无密钥内容。
  8. 现有 6 个插件正常加载，DSH 重启无报错。
- 根 README 表格、插件 README 与实际行为一致。
- 本地提交完成，工作区干净（除用户已有的删除和 `out/`）。
- 插件路径不写死 `/opt/dsh-plugins` 或 `/root`；数据走 `$DSH_HOME`，可移植。

### 当前阻塞

- `47.108.204.29` 的私钥 `/root/.ssh/alycd` 与备份都损坏；没有保存密码。
- 真机 E2E 在用户提供可用私钥/密码前无法完成。
- 不要用坏钥匙硬试，不要读/打印/修复它。

---

## 8. 安装 / 回滚 / 数据

### 安装

```bash
cd /opt/dsh-plugins/dsh-remote-ssh
npm install            # 或 pnpm install，生成锁文件
cd /opt/dsh-plugins
dsh plugin --profile web add /opt/dsh-plugins/dsh-remote-ssh
# 或 plugin_manager action=install_bundle target=/opt/dsh-plugins/dsh-remote-ssh
```

### 重启

```bash
systemctl restart dsh-web
# 或使用 dsh-restart 插件
```

重启会中断当前会话；重启后确认：

```bash
ss -ltnp | grep ':3001'        # 仍是 127.0.0.1
journalctl -u dsh-web -n 80 --no-pager | grep -i 'dsh-remote-ssh'
```

### 回滚

1. 先在面板里不再使用远程工作区；
2. `dsh plugin --profile web remove dsh-remote-ssh`；
3. 重启 DSH；
4. 数据目录 `$DSH_HOME/dsh-remote-ssh/` 不会自动删除；需要时手动删。
   **里面有 `keys/`（上传的密钥），删之前想清楚；平时也可以在面板里逐个「删除密钥」。**
5. 已有本地工作区/会话不受影响；远程工作区只是不再显示为远程，会话记录仍保留。

---

## 9. 风险与假设

### 风险

1. **工具路由到错主机**：最危险。用 cwd + meta 强绑定；本机会话拒绝；本机 shell 工具在远程会话被拦；双主机测试。
2. **SSH 兼容性**：密码/密钥/agent、keyboard-interactive、超时、shell 差异；用 2.3 的可行动错误逐类处理，无法归类的统一说「登录没成功」，原始信息只进日志。
3. **工作区/会话时序**：注册后客户端快照未到；重试 + 一行兜底，不重复创建。
4. **安全**：插件路由不在核心鉴权里；每个接口 guard，密码不落盘，指纹 TOFU。
5. **本地工具误用**：模型可能用本地工具答服务器的问题。提示 + guard 双保险；本机工具名随 profile 变化，**用 Config 覆盖是必须的**，漏网时表现为「答的是另一台机器」，走查第 7 步能发现。
6. **真机凭据损坏**：当前 E2E 阻塞；先用本地集成测试，凭据可用后再补。
7. **私钥落在本机磁盘**：只在上传时发生，0600、可删、不回显、不落审计；用户用「本机路径」时不复制任何内容。
8. **破坏性确认依赖 `ctx.userQuestions.ask`**：不可用/超时则 fail closed，可能挡住用户真想做的删除；`confirm: true` 是唯一出口，靠提示约束模型，不能完全防误用。
9. **与 `dsh-remote` 共存**：同一远程会话可能同时有 `rw_*` 和 `remote_exec`，模型可能选错工具。阶段 5 必须确认，必要时停用 `dsh-remote`（不动它的会话数据）。
10. **2FA 只支持一次验证码**：不支持硬件密钥、多次挑战、短信重发；遇到就回「这台服务器要额外的验证方式，暂不支持」。
11. **删除工作区保留本地目录**：目录很小（一个说明文件），但用户可能疑惑「删了为什么还占地方」；面板不展示这些目录，不构成阻塞。

### 假设

- 远端是 Linux/macOS，有 POSIX shell；Windows 远端不做。
- 不要求 SFTP；读文件用 `cat`/`ls`，写文件用命令。
- 不支持需要交互输入的 `sudo` 密码、REPL、全屏程序。
- ~~密码不保存；DSH 重启后重输；密钥/agent 不受影响。~~ 密码默认不保存；用户勾选「记住密码」后加密保存，DSH 重启后可直接连接。密钥/agent 不受影响。
- 现有 `dsh-remote` 的会话不迁移；新插件从新建工作区开始，两者可共存（但见风险 9）。
- 插件名暂定 `dsh-remote-ssh`，可改。
- 工作区标题：主目录 `远程 · 主机名`，其它 `远程 · 主机名 · /完整/路径`。

---

## 10. 新会话启动清单

1. 读本文件 + `~/.dsh/AGENTS.md` + 根 `README.md`。
2. `cd /opt/dsh-plugins && git status`；不要恢复已删除旧插件，不要提交 `out/`。
3. 创建 `dsh-remote-ssh/`，按 `dsh-penpot` 的包形态搭骨架。
4. 安装 `ssh2`，先写 `settings（含地址规范化）/keys/errors` 并跑测试。
5. 写 `ssh.js` + 本地 `ssh2.Server` 集成测试（含验证码分支）；**不要碰坏掉的 `/root/.ssh/alycd`**。
6. 写 `dirs/workspaces/tools/confirm/prompt/routes`，再做 `client.js`。
7. 装进 web、重启、看左侧栏；**先按 6.2 走一遍 10 步**，再等真机验收。
8. 没有真机就写「部分完成」，不要写「完成」。
9. 本地提交，不 push。

---

## 11. 给用户的最短结论

- **可行**：每台服务器的主目录和自定义远端目录都可以有独立工作区，本机会话和远程会话分开。
- **不用看手册**：加服务器只问「地址、用户名、密码（或选一把 .pem 密钥）」；连上后一个按钮就进服务器，目录点着选，不用打路径。
- **删东西前会问一次**，本机工具在远程会话里被拦住，不会连错机器。
- **只做远程 SSH**：不做远端 DSH 网页、隧道、端口转发。
- **第一版只做 `remote_exec`**：读文件用 `cat`/`ls`，先保证远程命令可靠。
- ~~**密码重启后要再输一次**（密钥不用）。~~ 密码默认重启后要再输；勾选「记住密码」后不用。
- **当前测试凭据坏了**：`47.108.204.29` 的私钥无法解析；先用本地 SSH 测试服务器验证，真机验收等一把可用的钥匙/密码。
