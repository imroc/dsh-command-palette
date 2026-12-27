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
- 文件走 `ctx.remote.fileReferences.list(sessionId, query, signal)`（2026-12-27 起通过 `ctx.get('remote:fileReferences') || ctx.get('remote.fileReferences')` 解析服务，兼容 0.4 的冒号关联键与 0.2/0.3 的点号键，不把版本相关键写进 `inject`），返回 `{path, kind}`；打开用 `ctx.sidebarRight.openResource('dsh-resource://file/session/<id>/<path>')`。
- 名称过滤不能用 `sessions.search`：它搜消息正文且有界（20 条），某些部署还没开索引。这里做纯本地的 fold + 前缀/子串/子序列打分，recency 兜底。
- 拼音档（2026-12-09 实现）：`lib/client.js` 内一张约 326 字、无声调的「汉字 → 全拼」表（多音字只取标题场景常见读音，如 `调=tiao`、`行=xing`、`重=zhong`），首字母取音节首字母。纯函数 `pinyinForms(text)` 把 `fold` 后的文本转成「全拼串 + 首字母串」：表内汉字展开成音节、ASCII 字母/数字原样保留（所以「DSH 命令面板」→ `dshminglingmianban` / `dshmlmb`）、表外汉字插入 `#` 屏障防止跨未知字拼接，其余标点空白丢弃；返回值里的 `hanzi` 是表内汉字数，`hanzi === 0` 的字段不进拼音档，避免纯 ASCII 路径/命令 id 被模糊子序列误捞。`pinyinScore(row, query)` 先按字面查询、再按查询自身的罗马化串（`面版` → `mianban`，查询含表外汉字则不启用）分别打 title/detail/keywords 的罗马化形式；`pinyinFormScore` 六档为全拼前缀 1.09 > 全拼子串 1.08 > 全拼子序列 1.06 > 首字母前缀 1.05 > 首字母子串 1.04 > 首字母子序列 1.01（含微小位置/间隔权重），全拼子序列要求查询 ≥3 字母、首字母子序列 ≥2，压住两字母噪声。字面最低档是 keywords 子序列 1.1、空查询 recency 基线是 1，因此拼音档严格夹在 `(1, 1.1)`：`scoreRow` 在 `best >= 1.1` 时直接返回字面分，否则取 `max(best, pinyinScore)`；`rankRows` 的负分过滤、recency 与 key 稳定兜底、limit 语义完全不变。不引入命中高亮：`ml` 对应标题里的「命」「令」两个汉字，跨脚本映射无法与字面片段逐字符对齐，按字面高亮会误导用户，所以本期保持无高亮、渲染与打分口径不存在不一致。选轻量表而非 vendored MIT 引擎：client half 是单文件 `__ModuleLoader__` closure factory、不新增源文件，面板只搜标题/工作区名这类短文本，不需要多音字消歧与分词；326 字表约 2 KB、零依赖、无构建步骤，表外字用屏障降级回字面匹配，误召回面比大字典更可控。
- 未读优先排序（2026-12-09 实现）：本插件声明的 `dsh.engines.dsh >= 0.2.2-rc.5` 口径下，官方「未读」是会话级布尔 `completionUnread`，由 `dsh-client-ui-session` 的 `UiSession` 用一个 `Set<SessionId>` 维护——监听 `api-session/status` 的 `running: true → false` 下降沿、排除主视图会话后写入，`publishStatus()` 投影成 `Map<SessionId, {running, pendingInteraction, completionUnread}>`，再由 `ctx.slots.provideRoot({hooks:{...sessionStatus}})` 发布 root hook，renderer 把它绑定成 `shell.overlay` 组件的标准 prop `useSessionStatus(s => s)`。面板在 `Palette` 里防御式读它（`typeof props.useSessionStatus === 'function' ? ... : new Map()`），经 `actions.buildRows` 传给 `orderSessions`，每行取 `status.get(id)?.completionUnread === true` 严格判真得到布尔 `unread`；`ctx.sessions.list.getSnapshot().byId[id]` 里没有任何未读字段，故不能从列表快照推导。这是页面级瞬态：刷新即清、无计数/mark/失败态、不跨设备共享；`reconcileStatus()` 会清掉主视图会话，`uiWorkspace.openSession()` 打开后即闭合「点开即已读」，面板不需要自己调任何 mark。因为走的是标准 prop，本次零 `package.json` / `cordis.patch.yml` 变更、零新增 `inject`。
- 排序口径：`orderSessions` 的 `rows.sort` 与 `rankRows` 的比较器都把 `unread` 作为**第一层分区**（`unread` 优先 → `updatedAt` 降序 → key 字典序；有查询时分区之后才是 score → `updatedAt` → key），所以空查询（⌘K 默认视图）与有查询都生效，组内排名、negative 过滤与 limit 语义不变；只改 `orderSessions` 会被 `rankRows` 的 score 重排冲掉，只改 `rankRows` 则基础顺序与单测口径不一致。**不做分数加成**：未读与「字面前缀 > 子串 > 子序列 > 拼音全拼/首字母」不是同一量纲，加成会让长标题高分已读会话压过未读，也会破坏拼音档严格夹在 `(1, 1.1)` 的设计。比较器首层用 `=== true` 归一（非会话行没有 `unread` 字段），否则 `undefined` 与 `false` 被当成两个分区会造成比较器不传递。blank/归档/subagent 的既有过滤不因未读放宽，`current` 行也无特殊处理。
- 版本漂移与取舍：master（0.2.3-alpha.4 方向）把状态拆到 `dsh-client-ui-session-status`，改成 Host 权威阅读记录 `SessionReadState`（`completedTurn` / `readTurn` / `manualUnread` / `failed`）、`sessionStatus/mark|follow` Remote、`completionFailed`、`ctx.uiSession.sessionStatus.mark()` 与 `status.unread` 文案；rc.5 是 `status.completed`（「已完成」）、无菜单/快捷键标记、无 `sessionStatus` Remote。字段名 `completionUnread` 未漂移，所以按 rc.5 写的读法在两者都能跑，但**严禁按 master 的拆包 / mark / failed 写码**；`dsh.engines.dsh >=0.2.2-rc.5` 允许未来升级，届时若想要持久阅读记录，需按能力探测（如 `typeof status.mark === 'function'`）加兼容分支。官方侧栏只用 `completionUnread` 画 `StateDot`（`state=done` 绿点）、不按未读排序，因此「未读优先」是面板主动扩展而非对齐官方行为。
- 视觉标识：未读行加 `badge.unread`（「未读」/「Unread」）徽标，圆点复用 `icp-dot` 并用 `--dsw-alias-state-success-primary` 与官方 `done` 状态点同色；文案走面板自己的 `NS` 字典中英同步，不读官方 locale（rc.5 的 `status.completed` 语义不同）。徽标独立于 `running`/`current` 链，不遮住「工作中」；rc.5 里运行中会话的 `completionUnread` 已被清除，两者同时出现只是防御性情况。

## 状态徽标：待批准 / 出错（v0.1.6）

「工作中 / 当前 / 未读」之外补两类状态。纯函数 `sessionFlags(status, id, errorSessionIds)` 把徽标判定从 `orderSessions` 抽出来，`status` 仍是 renderer 的 root 标准 prop `useSessionStatus(s => s)`，rc.5 投影 `{running, pendingInteraction, completionUnread}`。

- **待批准**：`pendingInteraction` 是每会话最高优先级的待用户交互请求（`dsh-client-ui-session` 的 `publishPendingInteractions()` 按 precedence 写入 `pendingSnapshot` 再 `publishStatus()`），官方判据是 `!== undefined`（`dsh-client-ui-conversation/src/client/stop-shortcut.ts:50`）。面板用 `Boolean()`，与之在 rc.5 实际形状（对象或 undefined）上等价，且对 `null` / `false` / `0` 更防御。判据走标准 prop，**零 inject 变更**；徽标 `badge.pending`（「待批准」/「Needs approval」）用 `--dsw-alias-state-warn-primary`，实测 `rgb(245,158,11)`。
- **出错**：`api-session/error` 在 rc.5 **不进** `useSessionStatus` —— `UiSession` 完全不订阅它，status Map 只有三字段，`publishStatus()` 也只投影这三个；事件最终落到 session-scoped `Session.lastAgentError`（刷新即清、唯一清除点是 `Session.prompt()` 开头），**没有 error 清除事件**。因此面板在 `apply` 里用 `ctx.effect` 挂 `ctx.remote.$on('api-session/error', (sessionId, message) => ...)`（`remote` 已在 `plugin.inject`，零 manifest 变更），自维护页面级瞬态 `Set<SessionId>`，并用 `ctx.remote.$on('api-session/status', ...)` 的 `running === true`（新 turn 开始）清除；`errorStore` 的 seq 变化经 `useSyncExternalStore` 驱动 `buildRows` 重算。事件语义是「Agent failed outside a durable turn position」，`message` 只是 user-safe 错误链字符串、无 code，且受 session 资源访问控制过滤，可能漏收无权会话；徽标 `badge.error`（「出错」/「Failed」）用 `--dsw-alias-state-error-primary`，实测 `rgb(236,19,19)`。
- **能力探测**：master 把状态拆到 `dsh-client-ui-session-status`，`SessionStatus` 多 `completionFailed: boolean`，hook 仍是同一个 `useSessionStatus`、Map 只加字段。`sessionFlags` 直接写 `entry.completionFailed === true`，rc.5 上恒 false（天然降级），升级后自动亮起，**不做 typeof 分支、不把 `uiSession` / `uiSession.sessionStatus` 加进 inject**（rc.5 无此服务会破坏装载）。
- 徽标互不互斥：`running` / `current` 是互斥链，`failed` / `pending` / `unread` 并列且顺序固定（错误 > 待批准 > 未读），符合「运行中等待批准」这类官方语义，不遮住「工作中」。

## 侧栏定位高亮（v0.1.6）

选中会话行后除了 `uiWorkspace.openSession(row.id)`，还要让侧栏把用户带到那一行。调研结论：官方 `UiWorkspace` 服务（`dsh-client-ui-workspace/src/client/navigation.ts:39-146`）与 `ctx.layout` 都**没有** `expandWorkspace` / `reveal` / `scrollTo` / `focusSession`；官方确有一套 reveal 机制（`revealSessionId` → `SessionTree` 沿祖先链 `setGroupExpanded` → `Rows.tsx:649-653` 的 `scrollIntoView({block:'nearest'})`），但它是 `WorkspaceBrowser.tsx:1093` 的组件内 `useState`，无 service / cordis 事件 / inject 入口，插件够不着。运行时看到的 `uiWorkspace.view.setGroupExpanded` 是内部 store 动作（持久化键 `dsh.workspace.view.v5`），不是公开契约，**不依赖**。

改用官方硬编码的稳定 `data-*` 锚点（不碰 CSS Modules hash 类名）：会话行 `data-row-key="session:<id>"`（`Rows.tsx:657`）、工作区行 `data-row-key="workspace:<group.key>"` 带 `aria-expanded`（`:298-301`）、溢出按钮 `data-row-key="overflow:<group.key>"`（`WorkspaceBrowser.tsx:633-634`）。**`data-row-key` 的值格式与面板 `orderSessions` / `orderWorkspaces` 产出的 `row.key` 完全一致**，可直接复用；`group.key` 由 `workspaces` 快照 `items[].sessionIds` 反查（纯函数 `workspaceOfSession`），未分组为 `''`。

`actions.revealSession(id)` 的做法：先清掉上次的 `[data-icp-locate]`，`setTimeout(..., 0)` 等 `openSession` 的 React 更新落地，然后有限重试（3 次、间隔 60ms）找 `[data-row-key="session:<id>"]`；未命中时点 `overflow:<group.key>` 抬高水印、且仅当 `aria-expanded="false"` 时点 `workspace:<group.key>` 展开折叠组（点已展开的会把它折叠回去）；找到后 `scrollIntoView({ block:'nearest', behavior:'auto' })`（与官方同款）并写自定义属性 `data-icp-locate="true"`，1.6 秒后移除。高亮 CSS 是 `[data-row-key][data-icp-locate="true"]{box-shadow:inset 0 0 0 2px var(--dsw-alias-state-business-primary)}`，`inset` 不改布局、实测蓝色环 `rgb(65,118,230)`。

边界（如实写明，别当已解决）：`openSession` **不会**主动 `setGroupExpanded` / `scrollIntoView` / 设 `revealSessionId`，侧栏展开只是 `currentGroup` effect 的间接副作用，且 `!Object.hasOwn(groupExpansion, currentGroup)` 意味着用户显式折叠过的工作区不会自动展开；水印截断（`requiredWatermark` 只对 attention 行与 `revealSessionId` 抬高）让水印之外的目标行即便点了 overflow 也可能仍不在 DOM，此时降级为「只打开不定位」；`groupBy='flat'` / `workspace-tree` 嵌套、侧栏搜索态、rail 窄态会改变 DOM 结构与滚动容器。这些都是纯 DOM 方案相对官方 reveal 的固有折衷，未引入任何新 `inject` 或 `package.json` 变更。

## 最近打开文件、空态与项目徽标（v0.1.7）

「文件」分类原来在空查询时只显示一句 hint（`files.hint`），有查询时走 `remote.fileReferences.list(sessionId, query, signal)` 的 220ms 去抖查询。装机 rc.5 的 file-reference 接口以 query 为输入、返回 `{path, kind}`，没有最近度 / 时间戳字段；`sidebarRight` 也没有可查询的「最近打开资源」store，因此**插件自维护页面级瞬态列表**，而不是去猜官方内部状态或新增 `inject`：

- `actions.recordRecent(row)` 只在 `execute` 的 file 分支成功调用 `openResource` 之后记录 `{path, sessionId, project, ts}`；纯函数 `pushRecent(recent, entry, limit)` 按 `sessionId:path` 去重并限量（`RECENT_LIMIT=40`），seq 变化经 `recentStore` 的 `useSyncExternalStore` 驱动 `recentRows` 与 `buildRows` 重算。刷新即清、不写 Host 存储、零 `package.json` / `cordis.patch.yml` 变更。
- `buildRows` 在 **`files` 分类且空查询**时输出 `recentFileRows(recent, FILE_LIMIT)`，其余情况仍输出 live lookup 的 `files`。刻意不放进 `all` 分类：`rankRows` 空查询按 `updatedAt` 排序，最近文件带真实时间戳会挤掉默认视图里靠前的会话，改变既有默认行为。
- `fileRows(candidates, sessionId, project)` 与 `recentFileRows` 产出**同一种行形状**：`project` 同时进 `detail` 与 `keywords`（保留按项目名搜索），但组件对 `kind==='file'` 不渲染 `detail`，改渲染中性徽标 `[data-tone=project]`（`--dsw-alias-label-secondary`、`max-width` + 省略号），与彩色的 `running`/`pending`/`error`/`unread` 状态徽标区分；`recent` 行带 `updatedAt=ts`，右侧显示 `relativeTime` 相对时间。
- 分组标题：`recent` 行带 `group:'group.recentFiles'`（「最近打开文件」/「Recently opened files」），`groupLabel` 支持这个覆盖项但保留 `session` 的 running 计数后缀；`kind` 仍是 `file`，图标与分组逻辑不变。空态文案抽成纯函数 `emptyStateKey(filter, query)`：`files` + 空查询 → `files.hint`（副行 `files.hintDetail` 解释怎么搜）、`files` + 有查询无结果 → `files.noResults`、其它分类 → `empty`。中英字典同步。

### 同批修掉的两个既有缺陷（v0.1.7）

- **`RemoteResult` 解包**：`remote.fileReferences.list` 在 rc.5 解析为 `Promise<RemoteResult<FileReferenceCandidate[]>>`（`dsh-api-session-controller/lib/typert.remote-client.d.ts:13-15`；`dsh-typert-protocol/src/types.ts:130-132`），返回 `{ok:true,value}`，官方消费者按 `result.ok ? result.value : []` 解包（`dsh-client-ui-reference/src/client/index.ts:91-92`）。旧 `lookupFiles` 只认裸数组或 `result.items`，于是**任何非空 query 都静默得到 `[]`**——文件搜索其实一直不可用，只是被空态文案掩盖。新增纯函数 `fileCandidates(result)` 兼容 `RemoteResult` / 裸数组 / `{items}` 三形；另按 `kind === 'directory'` 跳过目录候选（`FileReferenceCandidate` 是 path-only 补全候选，目录不能当 `dsh-resource://file/...` 打开）。内嵌浏览器实证：同一 query `'a'` 从 0 行变 12 行。
- **分组标题的 React key 撞车**：旧 `key: group:${row.kind}` 在不同 kind 交替出现时重复，React  reconciliation 会留下切分类前的旧标题（实测切到「文件」后 `.icp-list` 里残留 5 个「近期会话 / 工作区」标题 + 1 行数据）。改成 `group:${row.kind}:${index}` 后切分类只留当前分组。
- **项目徽标口径**：`projectLabel(workspaces, sessionId, cwd)` 优先按 `sessionIds` 反查 `WorkspaceView.title`（user-visible、可重命名），回退到官方 `workspaceTitleOf(cwd)` 等价的 `basenameOf`（`dsh-client-ui-workspace/src/client/tree.ts:549-556,601`、`Rows.tsx:559-563`、`dsh-util-workspace-path/src/index.ts:58-62`）。`cwd` 是可选字段（`dsh-api-session-controller/src/client/sessions/service.ts:33`），官方文件页也有 `cwd === undefined` 分支。实测临时把 workspace title 改成「重命名的项目」，面板行徽标随之变化。

边界（如实写明）：列表只记**从面板打开**的文件，官方侧边栏 / 其它插件直接打开的文件不进列表；`sidebarRight.openTabs`（`contentId` 即资源地址、`localStorage` 持久化）是「打开的标签」而非「最近打开」，无 ts、无顺序语义，刻意不混入以保持口径清晰；页面级瞬态不跨刷新、不跨设备；不同工作区同名 `title` 仍会显示同名徽标；`fileReferences/list` 是 liveshare `owner-only`（`dsh-experimental-liveshare/src/endpoint-classification.ts:100`），viewer 会话的 lookup 失败由 `.catch` 兜住，空态与 recent 不依赖它。

## 页面分类与设置分区入口（v0.1.8）

DESIGN 清单第 5 项「更多分类入口」落地为第六个分类 **页面 / Pages**。先只读核对装机 rc.5 的官方契约：`shortcuts.catalog` 20 条命令里有 `settings.open`（`dsh-client-ui-settings-general/src/client/index.ts:214-224`，`aliases: ['settings','preferences']`，`modals: ['settings']`，`resolve({modal})` 只区分「已打开则关闭 / 未打开则 `shellInstance.actions.open()`」），**没有任何插件页 / 技能页命令**；设置分区是 `settings.section` 插槽的 list 注册项（契约在 `dsh-client-ui-settings/src/client/contract/slots.ts:43-57`，`id` 是 section key、`order` 决定导航位置、`label` 由注册方本地化），官方壳用 `ctx.slots.entries('settings.section')` + `getVersion` + locale revision 投影成导航行（`dsh-client-ui-settings-general/src/client/index.ts:163-180`、`SettingsRoot.tsx:84-100`）。运行时实测 7 个分区：`general` / `models` / `dsh-bridge` / `plugins` / `agent-presets` / `dsh-visualize` / `better-sidebar`，其中 `plugins`（内置插件）就是官方「插件页」，另有 `settings.plugins.tab` 的 `all`（插件列表）页签；**没有技能分区或技能页**。

另外「插件页」还有一层：官方 `ctx.pluginNavigation.openList()`（`dsh-client-ui-plugin-manager/src/client/index.ts:37-61` 的 `declare module` 契约、`:153-165` 由 `ctx.reflect.provide('pluginNavigation', ...)` 在 `main` 槽生命周期内提供）打开 `PANEL_ID='plugins'` 的主面板并切到 `installed` tab，官方先例见 `dsh-client-ui-entry-customization/src/client/index.ts:45`。它不进 catalog、不需要新增 `inject`（`ctx.get` 只读，缺失时回落 `ctx.layout.selectPanel('plugins')`，`dsh-client-ui-layout/src/client/service.ts:28-36,72-78`）。插件市场的 `discover` tab 在内部 `navigation-store.ts` 里，`openList()` 硬编码 `installed`，因此**不能直达市场 tab**。技能页在 rc.5 完全不存在：无 `skills.*` catalog 命令、无 skills 设置分区；`dsh-client-ui-skill` 只有 `/` 输入触发（`inputTriggers`）与 `remote.skills.list` 的会话级 RPC，做入口要新数据面 + 新 inject，风险最高，本轮不做。

实现全部在 `lib/client.js`，`slots` 与 `locale` 本来就在 inject 里，零 `package.json` / `cordis.patch.yml` 变更：

- `sectionsSnapshot()` 按官方口径读 `slots.entries('settings.section')`，缓存 `(getVersion, locale.revision)` 二元组，只有变化才重算；`subscribeSections` 同时订阅 `slots.subscribe('settings.section')` 与 `locale.subscribe`，locale 切换后分区名即时更新。
- 纯函数 `settingsSectionRows(entries, detail)` 按 `order` 稳定排序（同 `order` 保留注册顺序，与官方一致）、按 `id` 去重、缺 `label` 回退 `id`，产出行形状：`kind:'page'`、`key:'page:<id>'`、`sectionId`、`group:'group.settingsSections'`、`detail`/`keywords` 带本地化名称与「设置分区」，因此按名称、id、描述都能搜到；`order` 字段写**最终导航位次**（不是原始 slot order），供 `rankRows` 平局兜底。`rankRows` 在 `updatedAt` 之后加了一个通用 `order` 平局判据，其它行没有该字段 ⇒ 既有排名零影响。
- 分组标题边界从 `(kind)` 扩成 `(kind, group)`：同一 kind 内出现自定义分组时各出一段标题，`groupLabel` 已支持 `rows[0].group` 覆盖；key 改成 `group:${kind}:${group}:${index}`，延续 v0.1.7 的 React key 撞车修复。空态扩到 `pages.hint` + `pages.hintDetail`（无分区时解释由插件提供），有查询无结果仍是通用 `empty`。
- 执行：`settings.open` 只打开默认分区，官方 `openSettings(sectionId)` 是 `settings.launcher` 单席位（`kind:'single'`）的 owner prop（`slots.ts:154-168`、`SettingsRoot.tsx:227-230`），**不是插件可调用的 service**；直接占那个席位会顶掉侧栏官方 launcher。因此 `execute` 的 page 分支先 `registry.invoke('settings.open', {target, region:'page', modal:null})`，再 `openSettingsSection(id, label)` 在 `[data-shortcut-modal="settings"]`（官方稳定属性）内按本地化文案匹配 `nav button` 并点击，有限重试 3×60ms；找不到就退化为「只打开默认分区」。这与侧栏定位高亮一样是 DOM 锚点式 best effort，不依赖 CSS Modules hash 类名。
- 纯函数 `panelRows(t)` 产出一条静态「插件」主面板行（`kind:'page'` + `panel:true` + `group:'group.panels'` + `order:-1`，排在分区前面），`execute` 的 page 分支优先走 `ctx.get('pluginNavigation')?.openList()`，缺失回落 `ctx.layout.selectPanel('plugins')`；不新开行 kind，因此图标与分组逻辑复用。
- `FILTERS` 变成 6 项、`PAGE_LIMIT=20`，`limitFor`、文件 lookup 的跳过列表、Glyph 的 `page` 图标、中英字典同步补齐。「页面」分类**刻意不放进 `all`**：`all` 受 `SESSION_LIMIT=50` 限制，实测 50 行会话时新入口会被完全挤掉，而放进 `all` 又会改变既有默认视图（与最近文件同一取舍）。空查询时分区按官方导航顺序展示，带查询时按 `scoreRow` 打分。

边界（如实写明）：分区列表是**当前页面已注册**的 `settings.section`，插件停用 / 权限不足导致注册缺席时列表随之变化；`settings.open` 需要 `settings/describe` 访问权（`ctx.remoteAccess.whenAccess`），无权时 invoke 不生效，面板不报错；`registry` 是 `ShortcutsService` 的 TS private 字段、`invoke` 不在 `Shortcuts` 接口里（`dsh-client-shortcuts/src/client/types.ts:83-138`、`registry.ts:135-145`），属运行时实现依赖，插件此前已在用、本轮不新增该面；导航行只有本地化文案可匹配（官方没有 `data-section-id`），同名分区会命中第一个；`settings.launcher` 是 `kind:'single'` 且 `replaceRisk:'shadows-shipped-ui'`（`dsh-cordis-client-runner/src/client/slot-catalog.ts:3504-3535`），不能用注册占位去抓 `openSettings`；`pluginNavigation` 由 `reflect.provide` 在 main 槽生命周期内提供，可能短暂缺席，故保留 layout 回落。rc.5 无技能页、无插件市场直达命令，清单里的「技能」不伪造命令。内嵌浏览器的 `window.__dshClientCtx` 是第三方 profile 插件 `@wenbin_wb/dsh-bridge` 暴露的受限 Cordis ctx（`client/index.js:6758`），仅用于只读采样，不是官方全局。合成事件 / CDP 只能验 DOM 语义，不能当真人验收。

## UI

`shell.overlay` 是 list/root 浮层（`replaceRisk: none`），官方自己的对话框也挂这里。组件拿标准 prop `useDocumentPortal()` 把内容渲染到 `body > [data-document-portal]`，避免手机抽屉层级盖住面板；键盘由 `useEffect` 挂的原生 window capture 监听处理（v0.1.2 起不用 React 合成事件，v0.1.5 起从 document capture 上移到 window capture）。样式用一个 `<style>` 标签由 `ctx.effect` 管理生命周期，类名前缀 `icp-`，颜色只用 `--dsw-alias-*`。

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

同批加入 `Ctrl+K`（上）/ `Ctrl+J`（下）——沿用常见的上下移动组合键习惯；只认 `ctrlKey && !meta && !alt && !shift`，不与 ⌘K 冲突，IME composition 与 `defaultPrevented` 一律放行。`paletteKey` 暴露在 `__test` 上，`node --test` 13/13 覆盖方向键、Esc、Enter、Ctrl+K/J、普通输入与 ←→ 边界切分类。**v0.1.5 已把监听上移到 window capture、去掉 `defaultPrevented` 放行并加宽 composition guard**，见下一节；本节保留作为演进历史。

## 键盘：window capture + 一次 Esc 兜底（v0.1.5）

用户反馈「↑↓/Ctrl+K/J 还是不生效、退出要按两次 Esc（第一次光标不再闪）」，并补「可能是可以上下翻，只是从 UI 看不出选中哪个」。`/tmp/keyboard-diag/notes.md` 的六节只读诊断（装机源码 + 内嵌浏览器与 mac 后台标签 logger、截屏）把问题拆成三层：

- **R1（实证，视觉）**：`.icp-row[data-active=true]` 只用 `--dsw-alias-bg-layer-1`，浅色主题下与 `.icp-panel` 的 `--dsw-alias-bg-layer-2` 同为 `#fff`，行无边框 / outline / box-shadow；DOM 派发实测 `data-active` 索引 0→1→2→1，截屏完全看不出选中行 ⇒ 用户「看不出来」的猜测成立，这是「不生效」的主因。
- **R2 / R3（实证机制 + 推断触发源）**：官方 `installKeyboard` 是 window capture（只 `reset()`）+ window bubble（`fixed` → `dispatch`），无 `stopPropagation`；但 `paletteKey` 的 `defaultPrevented` 放行让上游只 `preventDefault()` 的层静默废掉面板按键；`dsh-better-sidebar` 的 document capture IME guard 对组合键 `stopPropagation()`、`dsh-client-ui-context-menu` 的 window capture `escape` 用 `preventDefault()+stopImmediatePropagation()`、浏览器 UI / 原生 IME 抢焦点，都能让首次 Esc 只表现为「光标不再闪」而到不了面板。CDP 派发（`bsk press`）不产生 composition、绕过浏览器 UI，所以第 2 轮 mac 真机「全通过」是假阳性。

修法都在 `lib/client.js`，零 `package.json` / `cordis.patch.yml` 变更：

1. **视觉**：`.icp-row[data-active=true]` 改 `background:var(--dsw-alias-interactive-bg-hover-accent)` + `box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary)`；`inset` 不改盒子尺寸，颜色全用 `--dsw-alias-*` token。浅色下实测 active `rgba(38,49,72,.14)` + 蓝色左条，inactive `rgba(0,0,0,0)` 且无 shadow。对键盘语义、⌘ 冒泡、IME 零影响。
2. **键盘层 A+B+C**：`useEffect` 监听由 `document` capture 上移到 **`window` capture**（压过所有 document capture 层：IME guard 与 plugin-manager / approval / schedule / shell `Menu` 的 Esc）；`paletteKey` 去掉 `defaultPrevented` 放行，composition guard 加宽为 `isComposing || key === 'Process' || keyCode === 229`（对齐官方 `observeComposition`），**绝不抢 IME 键**；消费时并列 `stopImmediatePropagation()`。未消费的 ⌘⇧P / ⌘K 继续冒泡到 window bubble 给官方 `registry.dispatch` / `observeFixedInput`，语义实证保持（`Wb` 收到 `P/dp=false`、`k/dp=false`）。
3. **一次 Esc 的焦点兜底**：`.icp-layer` 挂 ref，`document` capture 的 `focusout` 兜底——只认 `event.target` 在 layer 内且 `relatedTarget` 不在 layer 内（含 `null`）才 `close()`。打开时旧元素失焦、面板内焦点转移都不误关；`close()` 后 `restoreRef` 恢复焦点时该监听已卸载，无 close → focus → focusout 抖动。浏览器 UI / 原生 IME 抢焦点即使完全不产生 DOM keydown，也能一次退出。语义上「焦点离开面板即关闭」，因此点击面板内非交互区（input 失焦且焦点不回 layer）也会关，与点击 backdrop 一致，对命令面板是合理行为。

边界（结论里必须写清，别误当已解决）：A 不能保证抢在 boot 期更早注册的 window capture 监听之前；浏览器 UI / 原生 accelerator 完全不产生 DOM keydown 时任何 DOM 侧改动都无效，只能换键或走 native bridge。**真人路径仍未直接采样**：`bsk tab borrow` 会移动 / 激活用户标签，按不扰动约束未做；mac 后台 Agent Window 标签与内嵌浏览器都只跑合成 `KeyboardEvent`（`isTrusted:false`），能验 DOM 语义但不能当真机验收。CDP 派发是上一轮假阳性的来源。

## Windows / Linux 默认键位（v0.1.9）

迭代清单最后一项。rc.5 装机 `dsh-client-shortcuts/lib/protocol.js:103-125` 的 `isWebBindingAllowed()` 对 Web 端只放行有限组合：Linux 仅 `Mod+Slash` / `Mod+Shift+Comma` / `Mod+Shift+Period` 三组（末尾用 `bindingKey` 与 `normalizeBinding` 展开 `primary` 后的三个候选精确比对，故这三组在 Windows/macOS 也放行）；Windows/macOS 另放行任意 3 个及以上修饰键、`primary+alt|shift` 双修饰任意物理码、`primary+Comma/Backslash`、`control+Backquote`。`ShortcutRegistry.register()`（`src/client/registry.ts:84-110`）在写入 `commands` 前对 `desktop/web × macos/windows/linux` **六档全量**校验：先 `normalizeBinding`，再 `isWebBindingAllowed`（不满足抛 `Unsupported Web shortcut`）、`bindingIssue`（抛 `Reserved shortcut default`），最后与所有已注册命令的对应档默认键做 `overlappingBindings`（抛 `Conflicting shortcut defaults`）；异常发生在官方 `ctx.effect()` 内会让 Cordis fiber 进入 FAILED、整个 client half 的贡献一并卸载，所以 slot factory 里必须兜住。

改码前用内嵌浏览器（platform linux）的 `shortcuts.registry.definitions()`（20 条可改键命令 + 12 条 fixed）复刻上述六档校验做确定性预检：`web:linux` 上只有 `shortcuts.open`（`control+Slash`）与 `inspector.toggle`（`control+shift+Period`）有默认键，`web:windows` 上官方占的多是 `control+alt` / `control+shift` + 字母键；两档都取 `{code:'Comma',modifiers:['primary','shift']}` 时六档全 PASS 且零冲突，而 `Mod+Slash` 会因与 `shortcuts.open` 冲突被 `Conflicting shortcut defaults` 拒绝，`KeyP+[primary,shift]` / `KeyP+[primary,shift,alt]`（Windows）虽合法但分别撞 Firefox 私密窗口 / DevTools 命令菜单与三修饰难按组合，故不取。

实现零 `package.json` / `cordis.patch.yml` / `inject` 变更：`PALETTE_DEFAULTS` 在原有 `web:macos` / `desktop:macos` 的 `⌘⇧P` 之外新增 `web:linux` / `web:windows` 的 `Ctrl+Shift+,`，`register` 用它并包进 try/catch（`console.error` 后降级为「面板保留、但 `palette.openAll` 这条 catalog 命令不存在」——`register` 在校验循环抛错前根本没执行 `commands.set`），避免未来官方占用该组合时经 `slots.inject` → Cordis `fiber.effect` → FAILED → `_unload` 把整个 client half 的字典、样式、弹层一起卸载。另把 `⌘K` 的 `registerFixed` + `observeFixedInput` 收敛为 `fixedShortcutAvailable(platform) === 'macos'`：此前 Linux/Windows 的 `fixedCatalog` 显示 `keys:['⌘','K']`（`bindings` 归一化成 `control+KeyK`）但 observer 只认 macos，`Ctrl+K` 又是浏览器地址栏保留键，展示一个不生效且会被浏览器吞掉的键帽是误导。`PALETTE_DEFAULTS` 与 `fixedShortcutAvailable` 暴露到 `__test`，新增 4 测（52 → 56 全绿）。

内嵌浏览器（`platform=linux`）实证：刷新后 `palette.openAll` 的 catalog 行为 `binding:{code:'Comma',modifiers:['control','shift']}`、`keys:['Ctrl','Shift',',']`、`aria:'Control+Shift+,'`、`issue:null`、`conflicts:[]`、`modified:false`；`fixedCatalog` 已无 `palette.openSessions`（12 → 11）；合成 `Ctrl+Shift+,` 的 `defaultPrevented=true` 且面板打开 50 行，再按一次 toggle 关闭；「设置 → 快捷键」里「打开命令面板」显示 `Ctrl Shift ,` 并带「修改打开命令面板快捷键」按钮（可改键契约）；F-12 序列（ArrowDown 0→1、Ctrl+K 1→0、Ctrl+J 0→1、一次 Escape 关闭）不回归；所有弹层与面板均已还原（residual 0）。

边界（别误当已解决）：内嵌浏览器只能真机验 `web:linux` 档，`web:windows` 档只经同一份运行时 `definitions()` 的六档预检（官方 `register` 本身就是全平台校验，注册期冲突风险已排除），**未在 Windows 真机浏览器验收**；合成 `KeyboardEvent` / CDP 派发只能验 DOM 语义与 dispatch 链路，`Ctrl+Shift+,` 是否被某个 Linux/Windows 浏览器的扩展或系统快捷键截走、mac 的 ⌘K 是否被 Chrome/Safari 浏览器级拦截、首次 Esc 是 input blur 还是 IME 组合取消，仍需真人按键采样。白名单源码注释也写明「admission does not guarantee browser or system delivery」。

## 底栏提示与 Ctrl+H/L 切分类（v0.1.10）

用户反馈底栏「↑ ↓ 选择 / Ctrl+K Ctrl+J vim 上下 / ↵ 打开 / ← → 切换分类 / Esc 关闭」太啰嗦：方向键这类单键常识不必提示、不要出现 vim 字样，并希望补 `Ctrl+H` / `Ctrl+L` 切分类。实现：底栏只保留两组组合键提示（`Ctrl+K` / `Ctrl+J` + `footer.up`，`Ctrl+H` / `Ctrl+L` + `footer.filter`），删掉 `footer.vim` / `footer.open` / `footer.close` 三个字典键与对应的 ↑↓ / ↵ / ←→ / Esc 键帽；方向键、Enter、Esc、Tab 的键盘语义一字不动，只是不再提示（输入框右侧既有的 `.icp-esc` 徽标属于输入控件、不在这条提示里，也未改动）。`paletteKey` 在 `Tab` 分支后加 `ctrl && lower === 'h'` → `cycleFilter(-1)`、`ctrl && lower === 'l'` → `cycleFilter(1)`，复用已有的 `ctrl` 判据（`ctrlKey && !metaKey && !altKey && !shiftKey`），与 Ctrl+K/J 同口径；新增 1 测覆盖双向与 Meta/Shift/裸键放行，同时把测试标题里的 vim 字样去掉，**57/57 全绿**。

内嵌浏览器（platform linux）实证：刷新后合成 `Ctrl+Shift+,` 打开面板，底栏 `.icp-key` 只剩 `Ctrl+K` / `Ctrl+J` / `Ctrl+H` / `Ctrl+L` 四个、文案无 vim；合成 `Ctrl+L` 使 `.icp-filter[data-active=true]` 从「全部」到「会话」，`Ctrl+H` 回到「全部」，两次都 `defaultPrevented=true`；Escape 一次关闭，弹层 / 面板 / 状态全部还原（residual 0）。合成事件只能验 DOM 语义，不是真人验收。

## 打开即选中第一行（v0.1.11）

用户反馈 ⌘K 打开后没有默认聚焦第一个会话。根因是 `Palette` 作为 `shell.overlay` 的 additive list slot occupant **常驻挂载**，关闭时只 `if (!state.open) return null`，`active` 是组件内 `useState(0)` 不会重新初始化；原先唯一的重置 `useEffect(() => setActive(0), [state.query, state.filter, visible.length])` 只看查询 / 分类 / 行数，`toggle()`（`store.set({ open:true, filter, query:'' })`）与 `close()` 都不碰 active。同分类、空查询、行数不变地关闭再打开时三个依赖都没变 ⇒ 上次选中的行被保留。另一条覆盖路径是行的 `onMouseEnter: () => setActive(index)`：面板出现在静止光标下方时浏览器会派发 `mouseover`，直接把 active 改成光标下那一行。

修法（零 manifest / inject 变更）：①把 `state.open` 加进重置 effect 的依赖，打开动作本身即 `setActive(nextActiveOnOpen())` 回到 0；②打开的 effect 里置 `hoverLock.current = true`，行的 `onMouseEnter` 经 `allowHoverSelection(locked)` 判定，`.icp-layer` 的 `onMouseMove` 在真人移动鼠标后解锁，挡掉面板出现时的合成 hover 且不损害正常悬停。两纯函数暴露 `__test`，新增 1 测，**58/58 全绿**（原 57 无回归）。边界：本轮只跑了 `node --check` / `node --test` 与源码级推演，未做内嵌浏览器 DOM 复跑，也未做 mac 真人按键验收。

## 状态徽标胶囊不随选中态漂移（v0.1.12）

用户截图反馈「● 工作中」状态展示没对齐：选中行出现白色圆角胶囊，上下两行只有裸文字。根因与 v0.1.5 的选中行背景是同一类坑——`.icp-badge` 的 `background:var(--dsw-alias-bg-layer-1)` 在浅色主题下与面板的 `--dsw-alias-bg-layer-2` 同为 `#fff`（官方主题 `dsh-client-ui-theme/src/styles/base.css` 里 layer-1/2/3 浅色主题全部指向 `--dsw-static-neutral-bluish-00`），胶囊底色隐形；而选中行有 `--dsw-alias-interactive-bg-hover-accent`（`#26314824`）淡蓝灰底，白色胶囊突然显形，于是「只有选中行有徽标胶囊」，状态列看起来不齐。深色主题下 layer-1/2/3 各不相同，问题不出现。

修法（零 manifest / inject 变更）：徽标改为 `background:transparent` + `border:1px solid var(--dsw-alias-border-l1)`（浅色 `#0000000a`、深色 `#ffffff0f`，与 `.icp-esc` 徽标同款细边框），`padding:3px 10px` → `2px 9px` 补上 1px 边框让外尺寸基本不变，并加 `line-height:18px` / `box-sizing:border-box` 稳住高度。所有行都有同样的胶囊轮廓，选中行不再特殊；圆点与颜色仍按 `data-tone` 区分状态。`CSS` 暴露 `__test` 并新增 1 测钉住「不得再用 layer 背景」，**59/59 全绿**（原 58 无回归）。边界：本轮只跑 `node --check` / `node --test` 与源码级推演，未做内嵌浏览器 CSSOM 复跑、也未做 mac 真人验收。

## 状态徽标圆点不再随时长位数漂移（v0.1.13）

用户再次反馈「这个状态图标没对齐，看起来没有解决」，截图里三行「● 工作中」的胶囊/圆点整体左移了约 8 CSS px。v0.1.12 修好的胶囊细边框确实三行都在（白行 `#f5f5f5`、选中行 `#d7d9dc`），所以不是那次修复失效，而是**另一个独立成因**：`.icp-right{flex:none;display:flex;gap:10px}` 是内容撑宽的右列，`.icp-main{flex:1}` 把它顶到行右边缘；时间 `relativeTime()` 输出 `3m` / `9m` / `10m`，`font-variant-numeric:tabular-nums` 只保证每位数字等宽、不保证位数相同，`10m` 多一位（约 7 CSS px）就把整列左边缘（也就是徽标与圆点）往左推。截图像素对证：三行时间右边缘恒定，2 字符时间起点比 3 字符时间起点靠右 14 device px（DPR=2），与胶囊左移 16 device px 吻合。

修法（零 manifest / inject 变更）：给时间槽固定宽度并右对齐 `.icp-time{width:32px;flex:none;text-align:right}`，渲染时无条件带 `className:'icp-time'`（没有 `updatedAt` 时内容为空串），让 `.icp-right` 的时间部分恒宽；`width` 取 32px 覆盖 4 字符（`100d` 量级），比 `min-width` 更稳，避免极长时间再次把徽标推走。`CSS` 暴露 `__test` 并新增 1 测钉住固定宽与右对齐，**60/60 全绿**（原 59 无回归）。生效路径：`link:` 客户端半产物 rev 按文件重算，容器侧刷新页面即生效，不需要重启 dsh-web；mac 本机实例是另一份 `~/.dsh` + `link:` 到 mac 本地 clone，需先 `git pull` 再刷新。

边界（别误当已解决）：这只修时间位数这一条成因。`.icp-right` 里的徽标列仍是内容撑宽——一行若有多个徽标（待批准 / 出错 / 未读 / 项目），首个「工作中」徽标仍会被同类 flex 变宽推左；要彻底对齐状态列得把徽标区也做成固定宽右对齐列，属结构性改动，本轮不做。本轮同样只跑 `node --check` / `node --test` 与源码级像素几何推演，未做内嵌浏览器 CSSOM 复跑、也未做 mac 真人验收。

## 五级排序与 Ctrl+C 复制会话 ID（v0.1.14）

> 注：本节描述的是 v0.1.14～v0.1.19 的口径。**v0.1.20 起「最近打开」的优先级已降到状态层之下**（current → stateRank → recentRank），见后文「状态层优先于最近打开（v0.1.20）」节；本节内「五级」「recentRank 在 stateRank 之前」等表述仅适用于旧版本。

用户需求：排序依据的优先级从高到低为「最近打开（当前会话始终第一）→ 待确认 → 未读 → 其它状态（如工作中）→ 更新时间越新越前」；并在会话搜索界面支持 `Ctrl+C` 复制选中会话的 session id，可替代 `dsh-copy-session-id`。「会话搜索页面」判定为**面板里搜会话的界面**（`⌘K` 的「会话」分类或「全部」分类里的会话行）：官方 `session.search` 打开的是 `WorkspaceBrowser` rail 的 `SearchResults`，结果是 tree、没有 active/selected 索引与键盘选中逻辑，只有面板有 `visible[active]` 选中行。

### 五级是字典序分区，不是分数加成

排序只发生在两处：`orderSessions`（行构造基础序）与 `rankRows`（最终可见序），`limitFor` 在 `rankRows` 末尾对合并数组一次性 `slice(0, 50)`；5 级必须**同时**落进两处比较器，共用纯函数 `compareRowRank(a,b)` 作字典序前缀：

1. `current === true` → `recentRank = 0`（当前会话恒第一）。
2. `recentRank`：MRU 命中按 `index + 1`（1..30，`SESSION_RECENT_LIMIT=30`），未命中与非会话行同为 `SESSION_RECENT_FALLBACK=31`。踩过一次坑：早期未命中 MRU 的会话行没有 `recentRank`，反而排到同样无字段的非会话行之前；现在两者显式同值。
3. `stateRank = sessionStateRank(row)`：0 `pending === true`、1 `unread === true`、2 `running|failed === true`、3 普通。用 `=== true` 归一，非会话行没有这些字段自然落进 3。
4. 层内 `orderSessions` 用 `updatedAt` 降序 + key；`rankRows` 用 score → `updatedAt` → `order` → key。

`compareRowRank` 对 `recentRank` / `stateRank` 用字段存在性（`typeof === 'number'`）归一，非会话行一行不改、相对顺序零影响（有专门单测钉住）。**不做分数加成**：状态与「字面前缀 > 子串 > 子序列 > 拼音全拼/首字母」不是同一量纲，加成会破坏拼音档严格夹在 `(1, 1.1)` 的设计；分区是字典序前缀，层内 score 完整生效。**有 query 时仍分区**：用户描述的是会话排序优先级而非搜索加权，既有未读分区就是这个语义；取消分区会让「当前会话第一 / 待批准优先」在搜索时失效。`all` 里会话与非会话行共享全局 limit，分层会把更多会话提前、可能挤出工作区/操作行，属既有倾向，不改结构。

### 官方没有 MRU 数据面，用 `retainedBy.mainView` 订阅近似

装机 rc.5 的 `sessions.list` 行字段没有 `openedAt` / `lastOpenedAt` / `recentSessionIds` / 访问顺序；`updatedAt = max(createdAt, lastPromptAt)` 是「最近一次人类提问」不是打开时间；`localStorage` 的 `dsh.sessions.current` 只存单条当前选择、`dsh.workspace.view.v5` 只有手动顺序、`sidebarRight.openTabs` 是标签元数据无时间顺序。官方判据 `retainedBy.mainView > 0`（`dsh-client-ui-workspace/src/client/shortcuts.ts:66-67`）是当前主视图会话；`publishRetention` 会把主视图切换发布到 `sessions.list.subscribe`，因此**diff 这个 id 就是事实上的「会话被打开」事件**。

实现（与 `recentFiles` 同边界的页面级瞬态）：`recentSessions` 数组 + `recentSessionStore` + actions 的 `recentSessionsSnapshot` / `subscribeRecentSessions` / `recentSessionIds` / `recordRecentSession`；纯函数 `pushRecentSession(recent, id, limit)` 按 id 去重、最新的放最前、限量 30；组件订阅 `recentSessionSeq` 并进 `rows` 的 useMemo 依赖；`buildRows` 把 `recentSessionIds` 传给 `orderSessions`。两个数据源并存且由 `pushRecentSession` 去重：

- `execute` 的 session 分支在 `uiWorkspace.openSession(row.id)` 后 `recordRecentSession(row.id)`（与 `recentFiles` 同边界，只记从面板打开的）；
- `apply` 里新增 `ctx.effect`，启动时用 `currentSessionId(actions.sessionsSnapshot())` 作种子，再用 `actions.subscribeSessions`（封装 `sessions.list.subscribe`）diff `retainedBy.mainView > 0` 的 id，由无到有 / 换成另一个 id 时 `recordRecentSession(id)`，disposer 交给 `ctx.effect` 返回。这样侧栏、官方搜索页等所有入口的「打开」都会进 MRU，`current` 层独立可兜住缺口。

边界（如实写明）：MRU 是页面级瞬态、刷新即清、不跨设备；`publishRetention` 是 retention 语义而非专门的「打开事件」，同一页面内多次切到同一会话不会重复记（id 未变化）；`sessions.list.subscribe` 的 listener 无参数，靠 `getSnapshot()` 重读（与官方 `current()` / `useSyncExternalStore` 同口径）；`retainedBy.mainView` 计数可能因多标签/多面板叠加，但只取第一个 `> 0` 的 id，与官方 current 判据一致。

### Ctrl+C 复用官方 `session.id/copy`

`paletteKey` 增 `copy` 回调分支：`ctrl && lower === 'c'`（沿用 `ctrlKey && !meta && !alt && !shift` 判据）且输入框**无选中文本**且 `copy` 是函数时消费事件并调 `copy(visible[active])`；有选中文本 / 带其它修饰键 / 无 copy 回调时放行原生行为，不抢浏览器复制。组件 keydown effect 传 `copy: actions.copySessionId` 并把 `actions` 加进依赖；字典加 `footer.copy`（en `copy session ID` / zh `复制会话 ID`），底栏加第三组组合键提示 `Ctrl+C`，不出现 vim 字样。

`COPY_SESSION_ACTION_ID='session.id/copy'`；`actions.copySessionId(row)` 走 `ctx.get('contextMenus').resolve({kind:'session', value:{sessionId, displayTitle}})` → `source.getSnapshot()` 校验 → `select('session.id/copy')`，复用官方 `writeClipboard`（Clipboard API → `execCommand` fallback）与 `sessionIdCopied` toast；服务缺失 / 动作不在 / 抛错时降级 `navigator.clipboard.writeText`；非 session 行直接返回 false。`session.id/copy` 由 `dsh-client-ui-workspace` 的 `session-actions/context-menus.tsx` 贡献（唯一无 `commandId` 的内置动作），`resolve` 内同步 provider 已 `accept`，`select()` 先 dispose 再 run。

**零 manifest 变更**：`contextMenus` service 由出厂 bundle `dsh-web-app/cordis.patch.yml:82-83` 的 `ui-context-menu` 提供，`apply.inject` 追加 `'contextMenus'` 足够；`package.json` 的 `dsh.client.inject` 是包级边（只影响加载/prefetch），**刻意不补** `@deepseek-ai/dsh-client-ui-context-menu` —— 一补就成 manifest 变更、需要重装载或重启，`link:` 刷新不够。因此 `link:` 装机后容器侧刷新页面即生效，mac 侧只需 `fetch` + `checkout tag` 再刷新。

### 验证与边界

`__test` 增 `pushRecentSession` / `recentSessionRank` / `sessionStateRank` / `compareRowRank` / `SESSION_RECENT_LIMIT` / `SESSION_RECENT_FALLBACK` / `COPY_SESSION_ACTION_ID`；6 条既有测试期望按新语义更新（current 层导致 `r-new` 恒第一），Ctrl+C 的 1 条 `paletteKey` 测试 + 本段 6 条排序专项（current 恒第一 / MRU 顺序与 fallback / push 去重上限非法入参 / 五级严格分层同层 updatedAt 降序 / `rankRows` 与 `orderSessions` 空 query 一致且 limit 前缀与裸行回归 / 有 query 仍分区且 `scoreRow` 不变），**67/67 全绿**。

内嵌浏览器（platform linux）实证：boot 载荷里 `client.js&rev=9c399c4e2c85` 含新代码（`main-view session MRU` / `session.id/copy` / `footer.copy` / `compareRowRank`）；合成 `Ctrl+Shift+,` 打开面板（`defaultPrevented=true`、50 行、active=0）；运行时 `sessions.list` 有 550 行、`retainedBy.mainView>0` 的当前会话标题与面板首行一致；前 25 行徽标分层为 `[3(current),0,2,2,3,...]`（current 层独立最高，其后 pending > running > plain 单调）；底栏 `.icp-key` 为 `Ctrl+K` / `Ctrl+J` / `Ctrl+H` / `Ctrl+L` / `Ctrl+C`、文案无 vim；合成 `Ctrl+C` 后 `defaultPrevented=true` 且 `navigator.clipboard.writeText` 收到当前选中会话 id ⇒ `copy(visible[active])` 拿到会话行并走到官方动作；Escape 后面板 / 弹层 / 探针全部还原（residual 0）。

边界（别误当已解决）：**合成 `KeyboardEvent` 只能验 DOM 语义与 dispatch 链路**，真人按键的 transient activation、浏览器 / 系统对 `Ctrl+C` 的拦截、mac 侧 `⌘K` 是否被浏览器 UI 吞掉仍需实机采样；复制动作依赖 `contextMenus` 服务与 `session.id/copy` 动作的存在，缺服务时只走裸 clipboard 写入且没有官方 toast；剪贴板在 `api-session` 资源访问控制之外，但 `resolve` 的 provider 会校验会话上下文。

## 会话编号与 Ctrl+数字直达（v0.1.15）

用户需求：「搜索会话面板页面，按下拉顺序，从第 2 个开始编号（第 1 个默认是当前选中的会话，直接不需要编号），起始编号为 1，按 `Ctrl + 编号` 可以直接打开对应会话而无需过滤或上下翻去定位，提升会话跳转效率」。这里的「下拉顺序」就是面板 `rankRows` 后的 `visible`（打开时 `nextActiveOnOpen()` 把 active 重置为 0，所以第 1 行就是默认选中的当前会话；五级排序的 current 层也保证它排最前）。

### 编号是可见行的属性，不是数据行的属性

纯函数 `jumpTargets(visible, max = 9)` 从 `visible[1]` 起按序收集 `kind === 'session'` 的行，跳过非会话行（**不占号**），最多 9 个；编号 n 对应 `out[n-1]`。要点：

- **第 1 行永不编号**：它是默认选中的当前会话，按 `Ctrl+数字` 没有意义；`all` 分类里第 1 行仍是 current 会话（current 层 rank 0 最高）。
- **编号按可见顺序**：`visible` 是 `rankRows(rows, query, limit)` 的结果，所以有 query 时编号跟着过滤后的下拉顺序走，不固定在原始 50 行上；切分类、输入、状态变化都会让编号重新计算（`jumpRows` / `jumpNumbers` 是 `useMemo(..., [visible])`）。
- **单个数字键 = 1..9**：`Ctrl+0` / 多位数 / 带 meta/alt/shift / 无 jump 回调都放行；`jump(number)` 返回 false（该编号没有目标）时 `handled = false`，不吞掉一个死组合。数字分支放在 `paletteKey` 的 `Ctrl+C` 之后、←→ 之前，沿用既有 `ctrl` 判据与 window capture 消费语义（`preventDefault` + `stopPropagation` + `stopImmediatePropagation`）。
- 组件 keydown effect 传 `jump`，命中 `jumpRows[number-1]` 后复用 `choose(target)`（`actions.execute` → `uiWorkspace.openSession` / `recordRecentSession` / `revealSession` + `close()`），不新开执行路径；`jumpRows` 进 effect 依赖。

### 显示与零 manifest 变更

行首加固定宽度 `.icp-index`（18px、右对齐、tabular-nums、`data-set=true` 时用 `--dsw-alias-state-business-primary` 加粗）；**每一行都渲染这个槽**，第 1 行与无编号行内容为空串，保证图标/标题不因编号出现而左右漂移（延续 v0.1.13 时间槽固定宽的对齐思路）。底栏加第四组键帽 `Ctrl+1…9` + `footer.jump`（en `jump to session` / zh `直达会话`），仅在 `jumpRows.length > 0` 时出现，`footer` 仍不出现 vim 字样。字典、CSS、纯函数、组件全在 `lib/client.js`，`plugin.inject` 与 `package.json` 的 `dsh.client.inject` 都没动 ⇒ 零 manifest 变更，`link:` 刷新即生效、不需要重启宿主。

### 验证

`__test` 增 `jumpTargets`；新增 3 条单测（`jumpTargets` 语义与 9 上限/非法入参、`paletteKey` 的 Ctrl+1..9 分支与放行条件、CSS 编号槽），**70/70 全绿**。

BrowserSkill 路线 1（mac Chrome 后台 Agent Window 标签，`http://127.0.0.1:3081`）实证：boot 载荷 `client.js&rev=64e5603a8a50` 含 `jumpTargets` / `footer.jump` / `.icp-index` / `/^[1-9]$/`；`Meta+K` 打开「会话」分类 50 行、active=0，第 1 行「分析 /data 盘磁盘占用」编号为空，其后 `1..9` 依次对应「dsh自研快捷面板」「下线后检」…，第 11 行起无编号（`setCount=9`）；底栏键帽为 `Ctrl+K`/`Ctrl+J`/`Ctrl+H`/`Ctrl+L`/`Ctrl+C`/`Ctrl+1…9`、文案「直达会话」；`Ctrl+1`（CDP 派发可信输入）后面板关闭、`[data-shortcut-modal]` 归零、页面标题变成「dsh自研快捷面板 — DeepSeek Harness」，即编号 1 对应的会话被直接打开；验证结束 `bsk close` 关掉该 session，状态残留 0。

边界（别误当已解决）：`bsk press` 是 CDP 派发到渲染器、**绕过浏览器 UI / 系统级 accelerator** —— Chrome 在 Windows/Linux 用 `Ctrl+1..8` 切换标签页、macOS 也可能被输入法 / Spaces 占用，真人按 `Ctrl+数字` 能否送达 DOM keydown 仍需实机采样（与 ⌘K 的边界同类）；若被吞，只能换成不与浏览器冲突的组合（如 `⌃⌘数字` 走 `registerFixed` 或给面板内数字加修饰键），属后续改动。另外 9 是单数字键的上限，第 10 个及以后的会话仍需方向键 / 搜索；`all` 分类里非会话行不占号但会出现在编号行之间，编号列只标会话行；编号是页面级瞬态视图属性，不写 Host 存储、不跨设备。

## 面板关闭时 Ctrl+K/J 平滑滚动会话（v0.1.16）

用户需求：「在会话页面且没有弹出快捷面板的情况下，按 `ctrl+k/j` 可以实现当前会话的上下平滑快速滚动（不管当前光标有没有在输入框）」。

### 判定与键盘层

`apply` 里新增一个 `ctx.effect`（`'imroc-palette: conversation scroll'`），在 **window capture** 阶段挂原生 keydown 监听，与面板键盘同款：window capture 先于任何聚焦的 input/textarea/contenteditable 收到事件，所以「不管光标有没有在输入框」天然成立，消费后输入框也不会收到 emacs 式 `Ctrl+K`（删除到行尾）。纯函数 `scrollDirection(event)` 复用 `paletteKey` 的裸 ctrl 判据（`ctrlKey === true && !metaKey && !altKey && !shiftKey`）与 IME guard（`isComposing` / `Process` / `keyCode 229`），`k → -1`、`j → +1`、其余 0。

三重边界判定，任一不满足就放行、不消费：

1. **面板未弹出**：直接读 `store.getSnapshot().open`（同一个 store，比查 DOM 可靠）。面板打开时该监听 return，面板组件自己的 window capture effect 继续消费 `Ctrl+K/J` 做上下选择。
2. **在会话页面**：官方会话滚动容器带稳定属性 `[data-conversation-scroll]`（实测 `clientHeight=1195`、`scrollHeight=4178`，class 是 CSS Modules hash `wSkVaW_scrollBody`，**不依赖**）；要求 `clientHeight > 0`。侧栏滚动容器是另一个 `[data-sidebar-scrollport]`，不会被误滚。
3. **其它官方弹层**：若存在 `[data-shortcut-modal]` 且值不是 `palette`，说明设置/快捷键等弹层打开，放行交给它自己处理。

消费时 `preventDefault()` + `stopPropagation()` + `stopImmediatePropagation()`，与 `paletteKey` 一致，避免 window bubble 的官方 `registry.dispatch` 重复触发。

### 滚动参数

`step = max(120, round(clientHeight * 0.6))`，`scrollport.scrollBy({ top: dir * step, behavior: 'smooth' })`；`prefers-reduced-motion: reduce` 时降级 `behavior:'auto'`，没有 `scrollBy` 的实现兜底改 `scrollTop +=`。用浏览器原生 smooth 而不是自己写 rAF 动画：连续按住产生的 `repeat` 事件不排除，浏览器会把多次 smooth 合并成一条到新目标的动画，连按即「平滑且越按越快」；虚拟列表在滚动中改变 `scrollHeight` 也由浏览器处理，插件不维护任何滚动状态。改动全在 `lib/client.js`（纯函数 + `ctx.effect`），`plugin.inject` 与 `package.json` 的 `dsh.client.inject` 都没动 ⇒ 零 manifest 变更，`link:` 刷新即生效、不需要重启宿主。

### 验证

`__test` 增 `scrollDirection`；新增 2 条单测（裸 ctrl/IME/修饰键/其它键的方向语义、与面板打开时 `paletteKey` 的同一手势口径），**72/72 全绿**。

BrowserSkill 路线 1（mac Chrome 后台 Agent Window 标签，`http://127.0.0.1:3081`）实证：刷新后 boot `client.js&rev=530369132afd` 含 `scrollDirection` / `data-conversation-scroll` / `imroc-palette: conversation scroll`；容器 `clientHeight=1195`、`max=3487`，`step=717`：

| 场景 | 结果 |
| --- | --- |
| 合成 `Ctrl+K` | `defaultPrevented=true`，scrollTop 3487 → 2770 |
| 焦点在 composer 的 `[contenteditable=true]` 再合成 `Ctrl+J` | `defaultPrevented=true`，2770 → 3487，焦点仍在输入框 |
| 面板打开后合成 `Ctrl+K` | scrollTop 保持 3487，面板 active 0 → 49（仍是上下选择） |
| CDP 真键 `Ctrl+K`（`bsk press`） | 3487 → 2770，面板未打开 |
| CDP 真键 `Ctrl+J`，焦点在输入框 | 2770 → 3487，焦点仍在输入框、内容未被改动 |

边界（别误当已解决）：CDP 派发仍绕过浏览器 UI / 系统级 accelerator（`Ctrl+K` 在 macOS 不是浏览器级保留键、风险较低，但输入法或系统快捷键可能占用，真人按键仍需实机采样）；`[data-conversation-scroll]` 是 rc.5 官方稳定属性，升级宿主后要复核；其它弹层 / 非会话页面一律放行；`repeat` 连续滚动的观感依赖浏览器 smooth 合并策略，未做逐帧采样。验证后 `bsk close`，无标签残留。

## Ctrl+I 聚焦输入框与滚动手势加固（v0.1.17）

用户反馈两件事：① v0.1.16 的 `Ctrl+K/J`「有时候会失效，按了没反应，重新用鼠标点一些地方又可以了，不清楚复现条件」；②「顺便实现下会话页面按 `ctrl+i` 自动将光标聚焦到对话的输入框」。

### Ctrl+I

同一个 `ctx.effect`（`'imroc-palette: conversation scroll'`）里加分支，纯函数 `composerFocusKey(event)` 复用裸 ctrl 与 IME guard，只认 `i`。命中时用官方稳定锚点 `[data-composer-input]`（实测该节点同时带 `data-composer-input="true"` / `data-lexical-editor="true"` / `role="textbox"` / `aria-label`，class 是 CSS Modules hash `uV2eYG_input`，**不依赖**）；要求 `getBoundingClientRect().height > 0` 才 `input.focus()`，然后走共用的 `consume(event)`（`preventDefault` + `stopPropagation` + `stopImmediatePropagation`）。不强制把 Lexical 光标移到末尾：官方 composer 自己会恢复上次 selection，抢着改 Range 反而容易与 Lexical 状态不同步。面板打开时 `store.open` 判定先 return，不会抢面板自己的 `.icp-input`。

### 间歇失效的代码审计与加固

没有稳定复现条件，但从「按了没反应，点一些地方又好了」出发做运行时探针（`window` capture 记录 `defaultPrevented`、焦点、模态属性、滚动容器）+ 装机源码审计，找到两处**整页放行**的 DOM 状态依赖，正好符合「时好时坏、点一下恢复」：

1. **`[data-shortcut-modal]` 判定过宽（主因）**：原实现只要存在任意非 `palette` 的该属性就整页放行。源码里官方通用 Dialog（`dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`）、抽屉模式侧栏（`dsh-client-ui-sidebar` 的 `drawer` → `sidebar`）、快捷键内联编辑（`dsh-client-ui-shortcuts` 的 `shortcut-edit`）都会设置它，且可能常驻或隐藏；一个残留/隐藏属性就足以让 `Ctrl+K/J` 在整个页面失效，用鼠标关掉对应弹层后恢复。改为**只有焦点确实在该可见 modal 内**才放行：`modal.clientHeight > 0 && modal.contains(document.activeElement)`。
2. **滚动锚点单点依赖**：`[data-conversation-scroll]` 短暂缺失或 `clientHeight === 0`（切视图、加载态、虚拟列表重排）时原实现直接 return。新增纯函数 `findScrollport(doc, target)`：优先官方锚点，否则从事件目标/焦点向上找最近的可滚动祖先（`clientHeight > 100`、`scrollHeight > clientHeight + 20`、`overflowY` 为 auto/scroll/overlay），仍有稳定锚点优先、兜底只处理短暂缺失。

### 剩余边界（如实写明，这类 DOM 侧无解）

探针还观察到两件事，不能靠改比较器/监听修：

- 焦点在 **iframe**（右侧栏的画板 / viewer / 终端侧栏等面板）或浏览器 UI / 原生 IME 时，keydown 根本不派发到父页面 window，window capture 监听收不到；「用鼠标点一些地方」把焦点移回页面就恢复，这与用户描述高度吻合，属浏览器事件模型边界。同理，若某个更早注册的 window capture 层对这两个键用 `stopImmediatePropagation`，后续监听（含 document/bubble 兜底）都收不到，DOM 侧无解。
- 长会话内容持续增长时浏览器 scroll anchoring 会把 `scrollTop` 推大（探针里一次 `Ctrl+K` 后从 1864 涨到 4623.5），平滑滚动的视觉变化可能被内容增长抵消，看起来「没反应」；点鼠标不会改变这一点，属浏览器行为。

### 验证

`__test` 增 `composerFocusKey` / `findScrollport`；新增 2 条单测（Ctrl+I 的裸 ctrl/IME/其它键、`findScrollport` 官方锚点优先与祖先兜底），**74/74 全绿**。

BrowserSkill 路线 1（mac Chrome 后台 Agent Window 标签）实证：刷新后 boot `client.js&rev=784f8632e310` 含 `composerFocusKey` / `findScrollport` / `data-composer-input`；焦点在 `BUTTON` 时合成 `Ctrl+I` → `defaultPrevented=true`、`document.activeElement` 变成 `[data-composer-input="true"]`；临时注入常驻 `data-shortcut-modal="sidebar"`（焦点不在其中）后合成 `Ctrl+K` 仍 `defaultPrevented=true`，证明加固后不再误放行，探针元素随即移除。`Ctrl+I` 的 CDP 真键（`bsk press`）因页面一直「深度求索中」导致 strict observation 反复变化而被安全策略拒绝，未做真键验收 —— 合成事件只验 DOM 语义，`Ctrl+K/J` 的 CDP 真键证据见 v0.1.16 节；验证后 `bsk close`，无标签残留。

## 滚动被官方阅读状态机撤销（v0.1.18）

用户第三次反馈：「ctrl+k/j 有时还是可能失效，但不清楚触发条件，上次发现时每次按 ctrl+k/j 只是 genui 插件生成的表格中的某一行会闪一下，不实际上下翻」。这条线索把「整页放行」与「滚错容器」两个方向都收窄了。

### 先排除一个错误假设：不是 genui 抢键、也不是滚错容器

装机版 `@changfenhuang/dsh-genui/lib/client.js`（1,123,513 B，v0.17.0）里 `stopImmediatePropagation` 0 处、`KeyK`/`KeyJ` 0 处、`registerFixed`/`observeFixedInput`/`shortcuts`/`fixedCatalog`/`vim` 0 处；`ctrlKey` 只有 14 处，全是 React 合成事件规范化、wheel 缩放、matplotlib plot 的 `if(!t.metaKey&&!t.ctrlKey)`、`onKeyDown` 里的 `Ctrl+Enter` 之类；`addEventListener('keydown')` 只有 floating-ui 的 Tab 焦点管理、image dialog 的 Escape。没有全局 Ctrl+K/J 表格行导航。genui 表格的 `.V1MMBW_tableWrap{overflow-x:auto}` 确实让 computed `overflowY` 变成 `auto`（CSS Overflow 规范），但实测 `clientHeight === scrollHeight === 166`，不满足 `findScrollport` 的 `scrollHeight > clientHeight + 20` 兜底条件，不会被误选。

探针（在当前会话页，页面里就有含 `table` 的 `dsh-ui` 视觉卡）：`window` capture / `document` capture / `window` bubble 三层记录 `defaultPrevented`、焦点、模态属性、scrollTop；`MutationObserver` 盯表格区；hook `Element.prototype.scrollBy` 记录每次调用的目标与参数。结果：正常态下从 `body` 或 `table tbody tr td` 派发合成 `Ctrl+K/J`，`scrollBy` 都命中 `[data-conversation-scroll]`（`wSkVaW_scrollBody`，`top:±717`，`behavior:'auto'` 因该标签 `prefers-reduced-motion: reduce`），`defaultPrevented=true`，三层探针都收不到事件——我们自己的 `consume` 里 `stopImmediatePropagation` 会静音后注册的同节点监听、`stopPropagation` 会挡住 document capture 与 bubble，所以 genui 表格根本收不到按键。把锚点临时 `display:none`（`clientHeight=0`）才会出现 `defaultPrevented=false`、无 `scrollBy`、三层探针都收到事件，事件被放行到表格层。也就是说「闪一下」不是按键被表格键盘导航接走。

### 真实根因：官方 chat viewport 把未经「阅读意图」的滚动撤销了

关键实证：把 `[data-conversation-scroll]` 的 `scrollTop` 设到底部 9461，2 秒后被官方**拉回 7023**（一个阅读参考行）；而先向 scrollport 派发一个官方认可的阅读意图（合成 `keydown`、`key:'ArrowDown'`、`bubbles:false`、`cancelable:false`）再 `Ctrl+J`，`7023 → 7740` 且 2 秒后保持不动。

源码依据（装机 rc.5，`@deepseek-ai/dsh-client-ui-chat`）：`src/client/chat/use-chat-viewport.ts` 定义 `READING_INTENTS = ['wheel','touchstart','pointerdown','keydown','beforematch']` 与 `SCROLL_KEYS = new Set(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '])`，`ChatViewport.onIntent` 以 `{passive:true,capture:true}` 挂在 scroller 上，对 `keydown` 只认 `SCROLL_KEYS`，且跳过 `[data-composer-seat]` 内的目标；`src/client/chat/use-chat-scroll.ts` 接 `intent: () => { cancelPendingFollow(); reading.interruptFollow() }`；`src/client/chat/use-scroll-follow.ts` 的 `ScrollFollow` 负责跟随尾部；`ChatView.tsx` 用 `data-chat-following-tail` 暴露跟随状态；`ChatViewport.reclaimBelow()` / `readingReference()` 会把 scrollTop 拉回阅读参考行。裸 `Ctrl+K/J` 不在 `SCROLL_KEYS`，因此我们的 `scrollBy` 没有解除官方的 follow/保持，下一帧被官方的 reclaim/follow 覆盖——视觉上就是「某一行闪一下，不实际上下翻」。`pointerdown` 是 `READING_INTENTS` 之一，所以「重新用鼠标点一些地方又可以了」；只有会话运行中内容持续增长、官方跟随/保持活跃时才明显，所以「有时失效、不清楚触发条件」。这与 v0.1.17 写的「scroll anchoring 抵消」不是同一件事：这里是官方 React 状态机主动 `scrollTop = top` 覆盖，不是浏览器 anchoring。

### 修法（零 manifest 变更，全在 `lib/client.js`）

1. 新增纯函数 `emitReadingIntent(doc, scrollport)`：滚动前在 scrollport 上派发一个 `keydown`、`key:'ArrowDown'`、`bubbles:false`、`cancelable:false` 的合成事件，走官方 `READING_INTENTS`/`SCROLL_KEYS` 通道让状态机先释放 pin，再 `scrollBy`。合成事件没有 trusted 默认动作，不会真的触发方向键导航；`bubbles:false` 让它到不了 React 的 bubble handler；我们自己的 window capture 监听对 `ArrowDown` 判定 `dir === 0` 直接放行，不会自锁。
2. `findScrollport(doc)` 改为**永远锁定会话滚动容器**：先遍历 `querySelectorAll('[data-conversation-scroll]')` 取第一个 `clientHeight > 0` 的；锚点缺失/隐藏时只从官方会话标志 `[data-composer-seat], [data-chat-anchor-key]` 向上找可滚动祖先，**不再以 `event.target` 为起点**。这样焦点/事件目标在 genui 表格单元格、卡片或侧栏（实测 `hHd-Xa_scrollArea` 也满足旧兜底条件）里都不会滚错容器；找不到就返回 null 放行，而不是乱滚。实测 `[data-composer-seat]` 在 scrollBody 内、会话里 746 个 `[data-chat-anchor-key]` 也在其中。

### 验证

`__test` 增 `emitReadingIntent`；改 `findScrollport` 单测并新增 2 条（表格/卡片目标不被误选、`emitReadingIntent` 只发非冒泡 scroll key），**76/76 全绿**，`node --check` 通过。

BrowserSkill 路线 1 端到端（刷新后 `data-chat-following-tail` 存在，正是旧实现失效状态）：合成 `Ctrl+K` → 探针记到 `ArrowDown` 意图事件、`scrollBy` 命中锚点 `top:-717`，`3317 → 2600` 且 2 秒后保持 2600、`following` 变 false；`Ctrl+J` → `2600 → 3317`；`Ctrl+I` → `[data-composer-input="true"]` 成为 activeElement；打开面板（`data-shortcut-modal="palette"`）后 `Ctrl+J` 仍是上下选择（activeIndex 0→1）、`scrollTop` 不变且无 `scrollBy`；输入 query `dsh` 后行按可见顺序编号 1…4，`Ctrl+1` 直达「dsh-loop插件改造方案二轮评审」并关闭面板。验证后 `bsk close`，无标签残留。

### 边界（如实写明）

本轮 `bsk press` 的 CDP 真键因页面持续「深度求索中」、计时器每秒变化触发 strict observation 安全策略被拒（沿用 v0.1.16 的 Ctrl+K/J 真键证据），本轮结论基于合成事件 + 官方状态机运行时实证；合成事件只验 DOM 语义，真人按键送达率仍需实机试用。`emitReadingIntent` 依赖官方 `READING_INTENTS` / `SCROLL_KEYS` 与 `[data-composer-seat]` / `[data-chat-anchor-key]` 口径，升级宿主后要复核；焦点在 iframe（画板 / viewer / 终端侧栏）、浏览器 UI 或原生 IME 时 keydown 不派发到父页面 window 的边界不变。

## Ctrl+U/D 跳到会话顶部/底部（v0.1.19）

用户追加需求：「再增加个 ctrl+u/d 滚动到顶部/底部」。与 `Ctrl+K/J` 的步进滚动并列，补两条直达边缘的手势。

### 实现

新增纯函数 `scrollEdge(event)`：`Ctrl+U` → `'top'`，`Ctrl+D` → `'bottom'`，其它返回 `null`，复用 `scrollDirection` 同一套裸 ctrl（`ctrlKey===true` 且无 meta/alt/shift）与 IME guard（`isComposing` / `'Process'` / `keyCode 229`）。effect 里与 `scrollDirection` 一起判定，只有 `dir === 0 && edge === null` 才 return；命中后共用同一条链路：`store.open` 与 `[data-shortcut-modal]` 放行边界 → `findScrollport(document)` 锁定会话滚动容器 → `emitReadingIntent(document, scrollport)` 声明官方阅读意图 → 滚动 → `consume(event)`。

边缘分支单独走 `scrollTo`：目标是 `0` 或 `Math.max(0, scrollHeight - clientHeight)`（**floor，不是 scrollHeight**），`behavior` 与步进滚动一致（`prefers-reduced-motion: reduce` 降级 `'auto'`，否则 `'smooth'`）；元素无 `scrollTo` 时兜底 `scrollTop = top`。这里**必须**保留 v0.1.18 的 `emitReadingIntent`：跳到底部时官方 `ScrollFollow` 正在跟随尾部，不先解除 pin 一样会被 `reclaimBelow()` / `readingReference()` 拉回阅读锚点。零 manifest 变更，改动全在 `lib/client.js`。

### 验证

`__test` 增 `scrollEdge`；新增 1 条单测（裸 ctrl/IME/修饰键/大小写、与 `scrollDirection` 互斥），**77/77 全绿**，`node --check` 通过。

BrowserSkill 路线 1 端到端（mac Chrome 后台标签，会话含 3 个 genui 表格、`following:true`）：hook `Element.prototype.scrollTo` / `scrollBy` 与 scrollport 的 capture keydown。合成 `Ctrl+U` → 探针记到 `ArrowDown` 意图事件、`scrollTo({top:0,behavior:'auto'})` 命中 `[data-conversation-scroll]`，`2927 → 0`、`defaultPrevented=true`；`Ctrl+D` → `scrollTo({top:8871})`（= `scrollHeight - clientHeight`），`5713 → 8871` 且 2 秒后保持 8871、`following` 变 true。回归：`Ctrl+K` 8871→8154、`Ctrl+J` 8154→8871（仍是 ±717 步进）、`Ctrl+I` 焦点变 `[data-composer-input="true"]`；`Meta+U` / `Ctrl+Shift+D` 不消费也无滚动调用；面板打开（`data-shortcut-modal="palette"`）后 `Ctrl+U/D` 不消费、无 `scrollTo`、`scrollTop` 不变。验证后 `bsk close`，无标签残留。

### 边界

`Ctrl+U` 到顶会触发官方「加载更早」的历史 prepend（`viewport.finishHistoryPrepend()`），内容增长后官方按阅读参考行保持视觉位置，`scrollTop` 数值会被推大（实测 0 → 5713、`scrollHeight` 4122 → 10066），这是官方的历史加载行为而非滚动被撤销；视觉上确实落在当时的顶部。`Ctrl+U` 在 macOS 输入框是 Emacs 式 kill-line、`Cmd+D` 是浏览器书签，但我们的 window capture `consume` 会 `preventDefault`，输入框不受影响；面板打开时 effect 先 return，`paletteKey` 对 `u`/`d` 放行，不抢面板输入。`emitReadingIntent` 依赖官方 `READING_INTENTS` / `SCROLL_KEYS` 口径，升级宿主后要复核；CDP 真键仍受 strict observation 限制（同 v0.1.18 边界）。

## 状态层优先于最近打开（v0.1.20）

用户要求「最近打开的优先级低于状态层」。这是 v0.1.14 之前那次排序争议的延续：当时用户觉得「有状态的会话应该排在更近但无状态的会话前面」，实证定位到是 MRU 命中压过状态层，当时选择了「保持现状不改代码」；这次明确调整层级顺序。

### 改动

只改共用纯函数 `compareRowRank(a,b)` 的字典序前缀顺序：`current` → `stateRank` → `recentRank`。`orderSessions`（行构造基础序）与 `rankRows`（最终可见序）都用它，所以一处改动两处同时生效；`sessionStateRank`、`recentSessionRank`、`pushRecentSession`、MRU 数据面（`apply` 里 `retainedBy.mainView` 订阅与 `execute` 记录）、`scoreRow`、层内 `score → updatedAt → order → key` 全部不动。`current === true` 仍恒第一，`recentRank = 0` 也保留（在同一状态层内仍优先，与第一段判定不冲突）。零 manifest 变更，改动全在 `lib/client.js` 与单测。

新的优先级链（从高到低）：当前会话 → 状态层（0 待批准 / 1 未读 / 2 工作中|出错 / 3 普通）→ 最近打开 MRU（命中 1..30、未命中与非会话行 31）→ 搜索得分（层内，空 query 恒 1）→ `updatedAt` 降序 → 官方 nav `order` 升序 → key。语义变化：一个「待批准」但不在 MRU 里的会话现在排在 MRU 命中但普通状态的会话之前；同一状态层内 MRU 顺序与命中优先照旧；非会话行（工作区/文件/操作/页面）没有 rank 字段，仍落进最后一层，与会话行共享全局 50 行 limit 的既有倾向不变。

### 验证

更新 2 条既有单测（`orderSessions orders MRU hits 1..N and leaves misses at the fallback rank`、`rankRows agrees with orderSessions for an empty query, bare rows stay in the last tier`）的期望顺序，新增 1 条专项（`v0.1.20: status tier outranks MRU, MRU still orders inside one tier`：状态层压过 MRU、MRU 仍在层内生效、空 query 与字面 query 的 `rankRows` 与 `orderSessions` 一致），**78/78 全绿**，`node --check` 通过。

### 边界

MRU 仍是页面级瞬态、刷新即清、不跨设备；把它降级不会让「最近打开」失效，只是不再压过状态层。`Ctrl+数字` 编号直达、`Ctrl+C` 复制 id、面板键盘与 `Ctrl+K/J/U/D` 滚动手势均不回归（相关单测全绿）。本次未做浏览器运行时采样，排序语义由共用纯函数与单测钉住；`link:` 装机刷新页面即生效。

## Ctrl+- 直接返回上一个会话（v0.1.21）

用户需求：「支持 ctrl 加上 '-' 的组合键来直接返回上一个会话（不用弹出命令面板）」。

### 实现

在既有的 `'imroc-palette: conversation scroll'` window capture effect 里加一个分支，复用它已有的 `store.open` / `[data-shortcut-modal]` 放行边界与 `consume(event)`。新增两个纯函数：`previousSessionKey(event)` 只认裸 `Ctrl+-`（`event.key === '-'` 或 `event.code === 'Minus'`，同样的 IME guard 与无 meta/alt/shift 约束），`previousSessionId(recent, current)` 取 MRU 数组里第一条非空、非当前会话的 id。命中时用 `currentSessionId(actions.sessionsSnapshot())` 求当前主视图会话，再 `actions.execute({ kind:'session', id })` —— 复用面板自己的会话路径（`uiWorkspace.openSession` + `recordRecentSession` + `revealSession`），不打开面板、不改 MRU 数据面。零 manifest 变更，改动全在 `lib/client.js` 与单测。

「上一个会话」用现有 MRU 定义：它是按打开时间去重、最新在前的列表（v0.1.14 起用 `retainedBy.mainView > 0` 订阅近似），不是历史栈，所以语义是「切回刚才打开的那个会话」。`execute` 会把目标记进 MRU（移到最前），再按一次 Ctrl+- 时当前会话已变成目标，于是取到原来的会话 —— 形成两个会话之间的来回切换，与浏览器后退/编辑器 Ctrl+Tab 的手感一致。**无历史时也消费按键**：`Ctrl+-` 是浏览器缩小页面的保留键，放行会让刷新后（MRU 只有当前会话）意外缩放页面。

### 验证

`__test` 增 `previousSessionKey` / `previousSessionId`；新增 2 条单测（裸 ctrl/IME/修饰键/与其它手势互斥、MRU 跳过当前与脏数据兜底），**80/80 全绿**，`node --check` 通过。

BrowserSkill 路线 1 端到端（mac Chrome 后台标签打开容器 Web UI 会话页）：合成 `Meta+K` 打开面板 → `Ctrl+1` 直达编号 1 会话（构造 MRU，标题变「快捷面板」）→ 合成 `Ctrl+-`，`defaultPrevented=true`、面板未弹出、标题回到「评估并彻底卸载 dsh viewer 插件」；再按一次 `Ctrl+-` 又回到「快捷面板」，往返语义成立。验证后 `bsk close`，无标签残留。

### 边界

MRU 是页面级瞬态、刷新即清、不跨设备；刷新后没有历史，Ctrl+- 会静默消费而无切换。面板打开时 effect 先 return，按键仍归面板/浏览器（不拦截）。CDP 派发绕过浏览器 UI / 系统级 accelerator，`Ctrl+-` 在 Windows/Linux Chrome 是缩小页面的保留键，真人按键是否被浏览器先吞掉仍需实机试用（macOS 上缩小是 `Cmd+-`，风险较低）；若被吞，只能换成不与浏览器冲突的组合（如加修饰键走 `registerFixed`）。

## 迭代清单（按优先级）

拼音/中英混拼搜索（2026-12-09）、未读优先排序（2026-12-09）、状态徽标与侧栏定位高亮（2026-12-09，v0.1.6）均已完成，机制与取舍见「数据与排序」及上面两节。

1. ✅ 已完成（v0.1.6）：更多状态徽标（待批准 / 出错），接 `useSessionStatus` 的 `pendingInteraction` 与 `api-session/error` 订阅；`completionFailed` 按能力探测留了兼容分支。
2. ✅ 已完成（v0.1.6）：侧栏定位高亮（选中会话后展开所属工作区并滚动到行），走官方 `data-row-key` 稳定锚点 + 有限重试。
3. ✅ 已完成（v0.1.7）：最近打开文件、文件分类的空态与项目徽标，纯函数 + 单测覆盖，页面级瞬态列表零 inject 变更。
4. ✅ 已完成（v0.1.9）：Windows / Linux Web 默认键位 `Ctrl+Shift+,`，避开各浏览器保留键；`⌘K` 的 fixed 动作收敛为 macOS-only。详见上一节，Windows 真机与真人按键采样仍待处理。
5. ✅ 已完成（v0.1.8，技能页因 rc.5 无官方入口未做）：更多分类入口，新增「页面」分类列出插件主面板与设置分区（含内置插件分区），走官方 `settings.section` 插槽 + `settings.open` + `pluginNavigation.openList`，零 manifest 变更。
