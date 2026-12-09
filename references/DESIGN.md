# 设计决策与迭代清单

## 为什么是纯 client half

需求只涉及 UI、导航与已有的 Client 服务，不需要 Host 侧能力（文件、RPC、存储）。Host half 保留空 `apply()`，让插件照常进入 Loader，但没有任何宿主代码，升级宿主时受影响的面最小。

## 快捷键：一条可改键 + 一条 fixed

官方 `ShortcutsService` 对 Web 默认键走 `isWebBindingAllowed()` 硬校验：`primary+(alt|shift)`、≥3 修饰键、或单键 `Mod+,` / `Mod+\` / `Ctrl+Backquote` 才合法；纯 `⌘K`（`primary+KeyK`）注册会抛 `Unsupported Web shortcut`。因此：

- `⌘⇧P`（`KeyP + [primary, shift]`）用 `ctx.shortcuts.register`，出现在设置页可改键，`regions: ['page','editable']`、`modals: ['palette']`（面板自身带 `data-shortcut-modal="palette"`，再按一次可关闭）。
- `⌘K` 用 `registerFixed` 保留物理组合并 `observeFixedInput` 自行判定：只在 `runtime === 'web' && platform === 'macos'`、非 composing、非 repeat、非 `defaultPrevented` 且 `meta && !control && !alt && !shift` 时 `consume()` 并打开「会话」分类。fixed 是只读动作，用户改不了键，但会显示在 `⌘/` 速查页的固定动作里。
- `observeFixedInput` 先于 `registry.dispatch` 执行，`consume()` 会 `preventDefault()`，而 dispatch 读到的 `event.defaultPrevented` 已是 true ⇒ 官方命令不会重复触发。

只给 macOS profile 设默认键，其它平台不会误绑，也不会因 `web:linux` 白名单只剩 3 键而注册失败。

## 数据与排序

- `ctx.sessions.list.getSnapshot()` 的 `ids` 是 Host list order，`byId[id]` 有 `displayTitle` / `title` / `updatedAt` / `blank` / `running` / `origin` / `cwd` / `retainedBy`。
- `updatedAt = max(createdAt, lastPromptAt)`；`session/list` 出口已按它降序，但 `api-session/activity` 只更新值、不就地重排 ⇒ 面板自己按 `updatedAt` 显式降序，不依赖 `ids`。
- 归档集与置顶集来自 `ctx.workspaces.list.getSnapshot()`；工作区行按自己 `sessionIds` 里最新会话的 `updatedAt` 降序。
- `ctx.shortcuts.catalog.getSnapshot()` 提供动作（label/keys/aliases/issue/conflicts），执行走 `ctx.shortcuts.registry.invoke(id, context)`——这是装机版服务实例上的实现细节，**不是公开 `Shortcuts` 接口**，升级宿主后要复核。
- 文件走 `ctx.remote.fileReferences.list(sessionId, query, signal)`，返回 `{path, kind}`；打开用 `ctx.sidebarRight.openResource('dsh-resource://file/session/<id>/<path>')`。
- 名称过滤不能用 `sessions.search`：它搜消息正文且有界（20 条），某些部署还没开索引。这里做纯本地的 fold + 前缀/子串/子序列打分，recency 兜底。

## UI

`shell.overlay` 是 list/root 浮层（`replaceRisk: none`），官方自己的对话框也挂这里。组件拿标准 prop `useDocumentPortal()` 把内容渲染到 `body > [data-document-portal]`，避免手机抽屉层级盖住面板；`onKeyDownCapture` 收原生 document 事件。样式用一个 `<style>` 标签由 `ctx.effect` 管理生命周期，类名前缀 `icp-`，颜色只用 `--dsw-alias-*`。

## 迭代清单（按优先级）

1. 拼音/中英混拼搜索（可 vendored 一个 MIT 引擎，或自己写轻量首字母表）。
2. 更多状态徽标（待批准 / 已完成 / 出错），接 `useSessionStatus` 与 `api-session/error`。
3. 侧栏定位高亮（选中会话后展开所属工作区并滚动到行）。
4. 最近打开文件、文件分类的空态与项目徽标。
5. Windows / Linux 默认键位（需避开各自浏览器保留键）。
6. 更多分类入口（设置分区、插件页、技能）。
