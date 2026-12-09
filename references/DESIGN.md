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

## 首版实测踩坑：`inject.hooks` 会变成 `use<Name>` hooks（2026-12-09）

v0.1.0 装机后用户按 `⌘⇧P` / `⌘K` 无任何反应。逐层排查（用内嵌浏览器 + `browser_embedded_eval` 读 `window.__dshClientCtx`）：

- `style[data-imroc-command-palette]` 已注入、`shortcuts.catalog` 里有 `palette.openAll`（mac 平台键 `⇧⌘P`，`issue:null`、无冲突）、`fixedCatalog` 里有 `palette.openSessions`，`slots.entries('shell.overlay')` 也有我们的 entry ⇒ **插件激活、快捷键都注册成功，问题在渲染侧**。
- `slots.snapshot('shell.overlay')[0].occupants` 里我们的 occupant 是唯一 `active:false`（其余 16 个 true）⇒ 组件首次渲染抛错被 `reportEntryError(..., {abdicate:true})` 弃权，之后再也不渲染；于是 `registry.invoke('palette.openAll')` 能成功执行、store 也更新，但屏幕上什么都不出现。
- 根因：官方 `SlotInjectFace<I>` 把 `inject` 返回值里保留的 `hooks` 舱位转换成绑定 selector hooks：`{hooks:{palette:store}}` → 组件 props 是 `{usePalette(selector), ...}`，**不存在 `props.hooks.palette`**（`packages/client/ui-slots/src/client/index.ts:595-602`）。v0.1.0 的组件读 `props.hooks.palette` 直接 TypeError。qzsy 面板用 `const {usePalette} = props; usePalette(s => s.open)` 正是这个契约。
- 修法（v0.1.1）：`inject` 同时透传一个普通成员 `paletteStore: store`，组件读 `props.paletteStore || props.hooks?.palette`，继续用 `useSyncExternalStore(store.subscribe, store.getSnapshot)`；既保留官方 hooks 约定，又不依赖 selector hook 语义。
- 复验：刷新后 occupant `active:true`；`registry.invoke` 后面板出现（50 行、5 分类、中文 placeholder）、`Escape` 关闭；用户 mac 标签用 BrowserSkill 派发 `Meta+Shift+P`（面板打开、分类「全部」）与 `Meta+K`（切到「会话」）都通过。**注意**：BrowserSkill 的 `press` 是 CDP 派发到渲染器，会绕过浏览器 UI 对 `⌘K` 的拦截；Chrome/Safari 里 `⌘K` 默认聚焦地址栏，真人按键能否送达仍需实机确认（官方 Web 白名单禁裸 `primary+KeyK` 就是这个原因）。

## 键盘：统一走 document capture 原生监听（v0.1.2）

v0.1.1 修好面板后，用户反馈 ↑↓ 不能选、Esc 不能退出，而唤出快捷键正常。根因不在快捷键注册，而在**面板内键盘事件的接收路径不稳定**：v0.1.0/0.1.1 把 handler 挂在 `<Portal onKeyDownCapture>`（官方 `createDocumentPortal` 用 `doc.addEventListener('keydown', ..., capture)`，收的是原生事件）或 React 合成 `onKeyDown`（组件挂在 `shell.overlay` 内时），二选一取决于 `props.useDocumentPortal` 是否可用；实测 mac Web profile 下其中一条静默失效。

修法：不再依赖 Portal / React 事件委托，把键盘决策抽成纯函数 `paletteKey(event, info)`，面板打开时用 `useEffect` 在 `document` 上注册 **capture 阶段原生 keydown 监听**，关闭即卸载。被消费的事件 `preventDefault()` + `stopPropagation()` ⇒ 面板打开时独占输入，也顺带挡住官方 `installKeyboard` 的 window bubble 监听重复触发。未消费的键（含 ⌘⇧P / ⌘K）继续冒泡给官方 shortcuts，实现「再按一次关闭 / 切分类」。

同批加入 `Ctrl+K`（上）/ `Ctrl+J`（下）——vim 键位党习惯；只认 `ctrlKey && !meta && !alt && !shift`，不与 ⌘K 冲突，IME composition 与 `defaultPrevented` 一律放行。`paletteKey` 暴露在 `__test` 上，`node --test` 13/13 覆盖方向键、Esc、Enter、Ctrl+K/J、普通输入与 ←→ 边界切分类。

## 迭代清单（按优先级）

1. 拼音/中英混拼搜索（可 vendored 一个 MIT 引擎，或自己写轻量首字母表）。
2. 更多状态徽标（待批准 / 已完成 / 出错），接 `useSessionStatus` 与 `api-session/error`。
3. 侧栏定位高亮（选中会话后展开所属工作区并滚动到行）。
4. 最近打开文件、文件分类的空态与项目徽标。
5. Windows / Linux 默认键位（需避开各自浏览器保留键）。
6. 更多分类入口（设置分区、插件页、技能）。
