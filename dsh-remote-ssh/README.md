# dsh-remote-ssh

在 DSH Web 里连上你自己的服务器。每台服务器一个「远程 · 主机名」工作区，AI 在那个会话里用远程命令干活，本机会话不受影响。

- 添加服务器只问三样：地址、用户名、密码（或选一把 `.pem` 密钥）。
- 连上后一个按钮「进入服务器」就进到登录用户的主目录，不用打路径；要别的目录点着选。
- 删除、重启、覆盖 `/etc` 这类命令会先弹一次人话确认，不确认就不执行。
- 密码只存在内存，DSH 重启后要再输一次；密钥登录不用。

## 安装

要求 DSH `>= 0.2.2-rc.1`，远端是 Linux/macOS（Windows 远端不做）。

```bash
cd /opt/dsh-plugins/dsh-remote-ssh
npm install          # 只装 ssh2
```

然后在 DSH 会话里：

```text
plugin_manager action=install_bundle target=/opt/dsh-plugins/dsh-remote-ssh
```

或命令行：

```bash
dsh plugin --profile web add /opt/dsh-plugins/dsh-remote-ssh
dsh --profile web --dump-config | grep -A4 'id: dsh-remote-ssh'
```

宿主半改动必须重启 `dsh web` 才生效；只改 `client.js` 刷新页面即可。

## 第一次使用

1. 左侧栏点「远程」。
2. 「添加服务器」：填地址（IP 或域名）、用户名（不知道就 `root`），选密码或密钥文件。
   - 地址框可以直接粘 `ssh root@1.2.3.4`、`https://host/`、`user@host:2222` 这类文本。
   - 阿里云/腾讯云下载的 `.pem` 直接选文件或拖进去；内容只存在本机，界面不回显。
3. 显示「已连接」后点「进入服务器」，右侧对话里直接说要做什么。

想让 AI 在别的目录干活：主机卡片上「换个目录…」，点目录进去。

## 远端要求

- 有 POSIX shell（Linux / macOS）。
- 支持密码、私钥或 SSH agent 登录；需要动态验证码的服务器填一次 6 位数字即可。
- 不需要装任何东西到服务器上，也不开端口、不做端口转发。

## 安全

- 密码、密钥口令、验证码只存宿主内存，不写磁盘、不进日志、不进审计。
- 上传的密钥存在 `$DSH_HOME/dsh-remote-ssh/keys/<id>.pem`，权限 `0600`，接口不回显，可在面板里删除。
- 主机指纹 TOFU：第一次记住，之后变了会拦下来，要用户点「继续连接」才更新。
- 破坏性命令先问一次；问不到就不执行。
- 远程工作区会话里，本机 shell/文件工具会被拦下，避免模型在本机执行却以为是服务器。
- 插件接口全部过 DSH 的连接鉴权；没有连接服务时退回「同源 + 回环 Host」。
- 审计只记时间、动作、主机、退出码、是否确认，**不记命令原文**。

## 限制

- 不支持交互式终端、`sudo` 密码提示、REPL、全屏程序。
- 不支持跳板机、`~/.ssh/config` 自动导入、系统钥匙串、Windows 远端。
- 命令输出超过 200KB 会截断；默认 2 分钟超时（最长 10 分钟）。
- 不做文件同步；读文件用 `cat`/`tail`，写文件用 `sed`/`tee`。
- 删除工作区保留本地目录（只删注册），所以会话记录还能打开。

## 常见问题

**连不上 地址:22** —— 服务器没开机，或安全组没放行端口。端口不是 22 就到「编辑 → 高级」里改。

**登录被拒** —— 检查用户名和密码；Ubuntu 云镜像的用户名常是 `ubuntu` 而不是 `root`。

**密钥不对** —— 换成下载的原始 `.pem`；如果密钥本身设了密码，填「密钥密码」。

**要验证码** —— 面板会要一次 6 位数字，填完继续。

**重启 DSH 后显示「需要密码」** —— 正常，点「连接」只输密码即可；密钥登录自动恢复。

**目录不存在** —— 用「换个目录…」点选，或回到主目录。

**命令跑太久被停** —— 别用 `tail -f` / `journalctl -f`，改成 `tail -n 100`、`journalctl -n 100 --no-pager`。

## 数据与回滚

```text
$DSH_HOME/dsh-remote-ssh/
  settings.json          服务器清单（不含密码、不含密钥内容）
  known_hosts.json       主机指纹
  keys/<id>.pem          上传的密钥（0600）
  workspaces/<id>/       每个远程工作区的本地目录 + 说明文件
  audit.jsonl            操作记录（脱敏、轮转）
```

回滚：

1. 面板里不再使用远程工作区；
2. `dsh plugin --profile web remove dsh-remote-ssh`；
3. 重启 `dsh web`；
4. 数据目录不会自动删除，需要时手动删（注意 `keys/` 里有密钥）。

## 开发与测试

```bash
npm test          # node --test，含本地 ssh2.Server 集成测试
```

集成测试在本机起一个 `ssh2.Server`，覆盖密码登录、验证码两次握手、指纹 TOFU、超时、截断、目录列表和工作区去重，不接触真实服务器。
