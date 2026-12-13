# 资源协议兼容（dsh-resource-compat）

让 `dsh-resource://` 的文件与计划预览在“会丢弃非标准 scheme 主机”的浏览器里照常工作，
典型是鸿蒙上的华为浏览器（ArkWeb）。

## 症状

- 右侧栏文件树能正常列目录，但点开**任何**文件（md / pdf / txt / png）都显示
  「文件资源服务不可用」；桌面 Chrome 正常。
- 只发生在浏览器内核，与 dsh 服务端、重启、刷新无关。

## 机制

`@deepseek-ai/dsh-client-resources` 用 `new URL(address).hostname` 当资源记录的协议键。
ArkWeb 把 `dsh-resource://file/…` 整串当不透明路径，hostname 给空串，于是记录的键是
`undefined`，`providerOf(undefined)` 查不到提供者，预览永远停在 `none`。
官方提供者本身是按地址前缀（`dsh-resource://file/`、`plan/`、`subagentchat/`）解析的，
所以只要把记录按其地址里的协议命名，整条链路就能跑通。

## 行为

- 仅在探针命中时生效：`new URL('dsh-resource://file/probe')` 的 protocol 为
  `dsh-resource:` 且 hostname 为空。Chrome / Firefox / Node 下探针为 false，
  不注册、不轮询、不触碰任何服务。
- 命中后给 `resources` 实例打一层 `record()`：新建记录按其地址补齐协议；已存在的
  `undefined` 记录一并修复；提供者已在时把状态从 `none` 推到 `loading`。
- 卸载（插件禁用/页面重载）时还原原始方法。
- 官方以后自行从地址推导协议时，探针变 false，本插件自动变成空操作。

## 限制

- 只处理 `dsh-resource://` 地址；其它协议的记录不受影响。
- 与 dsh 升级无关（不改官方包），但依赖 `resources` 服务暴露 `record` / `providerOf` /
  `attach` / `records` 这几个成员；若上游改了这些名字，插件会静默不生效（探针仍命中也不
  会报错，超时会打一条 `console.warn`），需要在升级后复查。

## 验证状态（2026-12-13）

- 离线：`node --test test/shim.test.mjs`（5 项，用官方 `dsh-client-resources` 客户端 +
  ArkWeb 模拟解析器）全部通过。
- 真机：**鸿蒙华为浏览器实测通过**，右侧栏打开文件预览正常；桌面 Chrome 侧未启用任何
  兼容逻辑（探针为 false）。

