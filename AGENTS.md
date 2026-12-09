# dsh-command-palette

自研开源的 DSH 客户端插件：快捷键弹层，按最近更新时间切换会话并搜索工作区/文件/操作。包名为 `@imrocchan/dsh-command-palette`。

## 结构

| 文件 | 作用 |
| ---- | ---- |
| `lib/index.js` | Host half，空 `apply()`（纯客户端插件也要有，才能进 Loader） |
| `lib/client.js` | 浏览器半：`__ModuleLoader__` closure factory，UI、快捷键、数据源、纯函数都在这里 |
| `cordis.patch.yml` | 挂载 loader 行，`name` 必须等于包名 |
| `package.json` | 清单 + `dsh.bundle` / `dsh.client` 声明，包名四处一致 |
| `test/core.test.mjs` | 无 DOM 的纯函数测试（`node --test`） |
| `references/DESIGN.md` | 设计决策与迭代清单 |

## 开发闭环

1. 改 `lib/client.js` 后先跑 `node --check lib/client.js` 和 `node --test test/*.test.mjs`。
2. 本机 `link:` 装机时，浏览器半改码**刷新页面即生效**（client-modules 按产物重算 rev），不必重启宿主。
3. 改 `package.json` / `cordis.patch.yml` 是 manifest 变化，需要重新装载 bundle。
4. 验证看 boot 注入图与 `/plugins/??<id>/client.js&rev=…`，不要用裸路径 404 判失败；UI 改动的最后一步是真实页面按一次快捷键。

## 约定

- 只有 `require('react')`；其它 Harness Client 包一律不 import，样式只用 `--dsw-alias-*` token，组件外不写 DOM。
- 面板文案走 `ctx.locale.register(NS, {zh, en})`，新增文案中英同步。
- 快捷键默认键位分平台：macOS 是 `⌘⇧P`（`web:macos` / `desktop:macos`），Linux/Windows Web 是 `Ctrl+Shift+,`（`web:linux` / `web:windows`，Web 白名单三组里唯一空闲且避开浏览器保留键的组合）；`register` 会全量校验六档 `runtime:platform` 默认键，任何不合法或冲突都会抛错并让整个 client half 卸载，注册处有 try/catch 兜底。Web 白名单禁止裸 `primary+KeyK`，所以 `⌘K` 走 `registerFixed` + `observeFixedInput` 且只在 macOS 注册。
- 开源仓库**不写机器事实**（本机路径、装机版本、重启脚本、账号），这些由项目提示词规则注入。
- 改动与 README / DESIGN 同一 commit；DSH 通用机制结论沉淀到 dsh-agent 仓的 `knowledge/`。
