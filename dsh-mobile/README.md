# dsh-mobile（任务通知）

> 任务完成、失败，或者等你确认时，通知到浏览器或手机；点开通知直接回到对应会话。
> 页面布局交给 DSH 0.2.2 核心，这个插件只负责通知。

- 环境要求：DSH ≥ 0.2.2-rc.1。
- 浏览器通知需要 HTTPS（可以配合 `dsh-https`）；宿主推送不需要浏览器一直开着。

## 安装

```bash
# 把路径换成你电脑上的实际位置
dsh plugin --profile web add /path/to/dsh-plugins/dsh-mobile
```

也可以在 DSH 会话里用 `plugin_manager action=install_bundle target=/path/to/dsh-plugins/dsh-mobile`。
装完**重启 DSH Web**（宿主半只在启动时加载）。

## 装好之后

1. 打开 设置 →「任务通知」。
2. **浏览器通知**：打开开关，浏览器会问是否允许；如果当前是 http 页面，会提示你先切到 HTTPS。
3. **关掉浏览器也要收**：在服务器的 `$DSH_HOME/dsh-mobile/settings.json` 里配置一个推送渠道（见下一节），改完几秒内生效，不用重启。
4. **想在通知里点回会话**：在同一个文件里填 `baseUrl`，写你的 HTTPS 入口。

## 打开宿主推送（手机 / 聊天软件）

设置页目前只能管浏览器通知和一个浏览器端 Webhook；企业微信、钉钉、飞书、Telegram、ntfy、Server酱、通用 Webhook 这些**宿主推送**要写进这个文件：

`$DSH_HOME/dsh-mobile/settings.json`
（没设 `DSH_HOME` 时是 `~/.dsh/dsh-mobile/settings.json`，Windows 是 `%USERPROFILE%\.dsh\dsh-mobile\settings.json`）

只写你要用的渠道就行，没写的保持默认关闭：

```json
{
  "version": 1,
  "notify": {
    "baseUrl": "https://dsh.example.com:3088",
    "channels": {
      "feishu": { "enabled": true, "webhook": "https://open.feishu.cn/open-apis/bot/v2/hook/..." },
      "telegram": { "enabled": true, "botToken": "123456:ABC...", "chatId": "123456789" },
      "ntfy": { "enabled": true, "server": "https://ntfy.sh", "topic": "my-dsh" }
    }
  }
}
```

- 企业微信、钉钉、飞书：填群机器人的 webhook。
- Telegram：`botToken` + `chatId`。
- ntfy：`server` + `topic`（需要的话再加 `token`）。
- Server酱：`sendKey`。
- 通用 Webhook：`url`，需要的话再加 `headers`。

文件里有密钥，权限保持 `0600`，不要把内容发到聊天里。设置页保存浏览器设置时会保留这里的渠道和 `baseUrl`。

## 数据与隐私

- 设置与秘密：`$DSH_HOME/dsh-mobile/settings.json`（`0600`）。
- 投递记录：`notify.log`（`0600`，1 MiB 自动轮转）；浏览器读取通知用的密钥是 `feed.key`（`0600`）。
- 卸载插件**不会删除**这些文件，需要时手动删。

## 排障

| 现象 | 先看这里 |
|---|---|
| 浏览器不弹通知 | 地址是不是 https；系统和浏览器是否允许通知；是不是开了专注/静音模式 |
| 聊天软件收不到 | 设置页的“发送测试”；`notify.log`；webhook 是否复制完整；服务器能不能上外网 |
| 点通知没回到会话 | `baseUrl` 没填或填错；要带上协议和端口 |
| 改了 `settings.json` 没反应 | 等几秒热加载；确认文件是合法 JSON |
| Android 上通知不出现 | 需要 Service Worker，插件已自带；换 Chrome 再试一次 |

## 回滚

```bash
dsh plugin --profile web remove dsh-mobile
```

重启 DSH Web。数据目录保留，要清理就手动删 `$DSH_HOME/dsh-mobile`。

## 已知限制

- 浏览器通知必须 HTTPS；HTTP 下只能提示切换，不会假装能通知。
- 不同 Android 浏览器对通知的支持不一样，没有做真机矩阵测试。
- 「自动回答」默认关闭；打开等于让插件替你做决定，超时范围是 15 秒到 24 小时。
