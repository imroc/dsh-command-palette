[English](README.md) | **简体中文**

# dsh-command-palette

给 DeepSeek Harness Web UI 用的键盘优先命令面板：一个浮层里切换会话（优先级：当前会话、待批准、未读、其它状态、最近打开，最后按更新时间），也能搜工作区、文件和已注册的快捷键命令。`Ctrl+C` 复用官方右键菜单动作复制选中会话的 session id，可替代单独的复制会话 ID 插件。

## 解决什么问题

内置的侧边栏搜索是嵌在侧栏里的输入框，虽然按最近更新排序、能匹配标题，但没有居中的快速切换框、没有分类过滤，也没有一个「搜所有东西」的键盘入口。

## 功能

- `⌘⇧P` 打开「全部」，`⌘K` 只打开「会话」（macOS Web/Desktop）；Linux/Windows Web 用 `Ctrl+Shift+,` 打开「全部」（v0.1.9），并可在快捷键设置页改键。
- 六个分类：全部 / 会话 / 工作区 / 文件 / 操作 / 页面。`Ctrl+H`/`Ctrl+L`（也可用光标在边界时的 `←` `→` 或 `Tab`）切分类，`↑` `↓`（或 `Ctrl+K`/`Ctrl+J`）选择，`Enter` 打开，`Esc` 关闭；底栏只提示组合键（`Ctrl+K`/`Ctrl+J`、`Ctrl+H`/`Ctrl+L`、`Ctrl+C`、`Ctrl+1…9`），单键仍可用但不提示；选中行有可见的强调底色与左侧指示条；每次打开（v0.1.11）默认选中第一行，只有鼠标真正移动后悬停某行才会改变选中，面板出现在静止光标下方时不会抢走第一行；状态徽标（v0.1.12）用细边框胶囊，选中行与未选中行显示一致。
- 会话按字典序分区排序（v0.1.14 起，v0.1.20 把「最近打开」降到状态层之下）：当前会话始终第一，然后依次是待批准、有未读消息、有其它状态（工作中 / 出错），再按最近打开顺序，最后按 `updatedAt` 降序（Host 的「最后一次人类提问时间」）。「最近打开」是页面级 MRU 列表，同时由面板内打开与 `sessions.list.subscribe` 中 `retainedBy.mainView` 的变化喂数据，现在只决定同一状态层内的顺序；未读、待批准、出错取自渲染器标准 prop `useSessionStatus`。默认隐藏空白会话、归档会话与子代理会话，底栏可临时显示子代理会话。
- 输入时按标题、工作区/项目名、路径、命令 id 与别名过滤：前缀 > 子串 > 有序子序列打分，同分按最近更新时间兜底。默认视图与搜索结果都保持这个字典序分区（不是分数加成），层内原有排名不变。
- `Ctrl+C` 复制当前选中会话的 session id（v0.1.14）：输入框没有选中文本时生效，有选中文本或带其它修饰键时放行浏览器原生复制。复用官方内置 `session.id/copy` 右键菜单动作，连剪贴板兜底与本地化 toast 一起复用。
- `Ctrl+1`～`Ctrl+9` 直达会话（v0.1.15）：第一行不编号（默认选中的当前会话），其后的会话行按面板下拉顺序依次编号 1～9，显示在行首固定宽度的编号列；不必过滤或上下翻定位。编号跟着**当前可见顺序**走，输入 query 时同样有效；「全部」分类里的非会话行跳过、不占号。
- 面板**关闭**且在会话页面时，`Ctrl+K` / `Ctrl+J` 平滑快速上下滚动当前会话（v0.1.16），每次约 60% 视口高度，光标在输入框里也照常生效；面板打开时这两个键仍是原来的上下选择。
- `Ctrl+I` 把光标聚焦到对话输入框（v0.1.17），在会话页面任意位置都能用；滚动手势也加固了：残留/隐藏的官方弹层属性、短暂缺失的会话滚动锚点都不再让按键整页失效。v0.1.18 起滚动前先向官方 chat viewport 声明阅读意图，修掉「表格某一行闪一下、会话不翻」的间歇失效，且滚动目标始终锁定会话滚动容器，焦点在 genui 表格/卡片内也不会滚错；v0.1.19 起 `Ctrl+U` / `Ctrl+D` 分别直达会话顶部 / 底部。
- `Ctrl+-`（v0.1.21）不弹面板直接返回上一个会话：取页面级 MRU 里最近打开且不是当前会话的那条，复用面板自己的会话打开路径（`openSession` + 记录 MRU + 侧栏定位）；再按一次会切回去，因此在两个会话之间来回切换。没有历史时静默消费按键（Ctrl+- 是浏览器缩小页面的快捷键）。
- 中文标题支持拼音搜索：`mingling` / `ml` 都能命中「命令」，`dshml` / `dshmingling` 可命中「DSH 命令面板」这类中英混排标题；英文缩写原样保留，中英混拼查询也可用，拼音命中排在字面命中之后。
- 文件走 Host 的 file-reference 接口，针对当前会话查询，带去抖与 `AbortController` 取消（v0.1.7 修正了它的 `RemoteResult<{ok,value}>` 解包并跳过目录候选）；空查询时「文件」分类改显示从面板打开过的最近文件（按时间倒序），每行带中性的项目徽标与相对时间，空态与无结果态分别给出对应的输入提示。
- 操作直接读实时快捷键目录，其它插件注册的命令会自动出现。
- 「页面」分类列出「插件」主面板与已装插件提供的设置分区（通用设置、模型、内置插件、Agent 预设…）：选中主面板打开插件页，选中分区打开设置弹层并切到对应分区；搜索可命中本地化名称、id 与描述。rc.5 没有独立的技能页，因此不列技能入口。
- 会话行显示「工作中」/「待批准」/「出错」/「未读」徽标与相对时间；明暗主题跟随 `--dsw-alias-*` token；中英文案走 Client locale service。
- 选中会话后会展开所属工作区，并短暂高亮它在侧栏里的那一行，方便看出切到了哪里。

## 实现

纯 client half 的 profile 插件：Host 半是空 `apply()`，浏览器半是 `__ModuleLoader__` closure factory，注册两条快捷键：

1. `ctx.shortcuts.register` 的可改键命令：macOS 用 `⌘⇧P`，Linux/Windows Web 用 `Ctrl+Shift+,`（v0.1.9），都是同一个可改键命令 `palette.openAll`；
2. `registerFixed` + `observeFixedInput` 的只读固定动作（`⌘K`），仅 macOS——因为 Web 快捷键白名单不允许裸 `primary+KeyK`，且浏览器保留 `Ctrl+K`。

`shortcuts.register` 会在接受命令前校验**全部** `runtime:platform` 默认键，而在 Cordis effect 里抛错会让整个 client half 卸载。装机 `0.2.2-rc.5` 的 Linux Web 白名单只放行 Mod+Slash / Mod+Shift+Comma / Mod+Shift+Period 三组，其中两组已被 `shortcuts.open` 与 `inspector.toggle` 占用，所以 `Mod+Shift+Comma` 是两个非 mac 平台唯一空闲且避开浏览器保留键的组合；注册处还加了兜底，未来即使冲突也不会把弹层一起带走。预检过程见 [references/DESIGN.md](references/DESIGN.md)。

弹层注册到 `shell.overlay`（list/root、`replaceRisk: none`），用渲染器的 `useDocumentPortal()` 渲染。数据来自 `ctx.sessions.list`、`ctx.workspaces.list`、`ctx.shortcuts.catalog`、`ctx.slots.entries('settings.section')`、文件引用服务，以及渲染器 root 作用域标准 prop `useSessionStatus(s => s)`（`Map<SessionId, {running, pendingInteraction, completionUnread}>`）；切换用 `ctx.uiWorkspace.openSession/openWorkspace`、`ctx.sidebarRight.openResource`、`ctx.shortcuts.registry.invoke`。不 import 任何 Harness Client 包，不需要新增 `inject`。文件查询在调用时按 `ctx.get('remote:fileReferences') || ctx.get('remote.fileReferences')` 解析文件引用服务：DSH 0.4 把 Cordis 关联服务键从 `remote.fileReferences` 改名为 `remote:fileReferences`（旧点号写法在 0.4 只是过渡兼容层；更早的宿主不认冒号写法），所以插件不在 `inject` 里钉死某个版本的关联键，0.2/0.3 与 0.4+ 的「文件」分类都能用。

设置分区就是官方 `settings.section` 插槽的注册项（`id`、`order`、本地化 `label`），投影口径与 `dsh-client-ui-settings-general` 的设置壳一致：按 `order` 稳定排序，插槽 ledger 或 locale 变化时重读。`slots` 与 `locale` 本来就在 inject 里，因此「页面」分类零 manifest 变更。官方 `settings.open` 只能打开默认分区，`openSettings(sectionId)` 是单席位 `settings.launcher` 的 owner prop、不是可调用的 service，所以选中分区时先 invoke `settings.open`，再在 `[data-shortcut-modal="settings"]` 内有限重试点击同名导航行；找不到时退化为「只打开默认分区」。「插件」主面板走 `ctx.get('pluginNavigation')?.openList()`（官方插件同款 `reflect.provide` service），缺失时回落 `ctx.layout.selectPanel('plugins')`，不新增 `inject`。「页面」分类刻意不放进「全部」：后者有 `SESSION_LIMIT` 上限，长会话列表会把新入口挤掉。侧栏定位只往官方自己的 `data-row-key` 行上写一个临时的 `data-icp-locate` 属性，其余 DOM 都在组件内渲染。

最近打开文件是另一个页面级瞬态列表，只在**从面板打开文件**（`execute` → `openResource`）时记录：按会话+路径去重、限量、按时间倒序，只在「文件」分类的空查询视图展示；不需要 Host 存储、不新增 `inject`，刷新页面即清空。项目徽标优先取工作区的 user-visible title（按 `sessionIds` 反查，与官方 `deriveSearchResults` 同口径），回退到 cwd 的 basename，便于区分不同项目的同名文件；颜色用中性的 `--dsw-alias-label-secondary`，与带色的状态徽标区分开。

未读是 Client 侧页面级瞬态：由 `api-session/status` 的运行 → 停止下降沿得出，没有计数、不能手动标记、不持久化，刷新页面即清空。官方侧栏只用它画状态点，「未读优先」是面板自己的扩展。「待批准」读同一个标准 prop 的 `pendingInteraction`，判据与官方一致。「出错」不同：装机 `0.2.2-rc.5` 下 `api-session/error` 根本不进状态 Map（它落到会话级的 `lastAgentError`），所以面板用 `ctx.remote.$on('api-session/error', ...)` 另开订阅（`remote` 已在 inject 里，无需改 manifest），自己维护页面级瞬态集合，并在 `api-session/status` 报 `running: true` 时清除；另留了 `completionFailed === true` 的能力探测，宿主升到拆分后的状态包时这个徽标会自动亮起。

官方侧栏没有公开的「展开并滚动到会话」service，它的 reveal 状态是组件内部的。选中会话因此改用官方硬编码的稳定锚点 `data-row-key="session:<id>"`（与面板自己的行 key 同格式），目标行被藏起来时点 `overflow:<workspace>` 或折叠的 `workspace:<workspace>` 行，再 `scrollIntoView({block:'nearest'})` 并留一个 1.6 秒的 `data-icp-locate` 高亮环；全程不用 CSS Modules hash 类名。目标行若超出官方水印仍可能定位不到，此时退化为「只打开不定位」。源码依据与边界见 [references/DESIGN.md](references/DESIGN.md)。

面板打开期间用原生 **window capture** 监听独占键盘输入，任何 document 层的 Esc / IME 拦截都抢不到它的按键；被消费的键做 `preventDefault()` + `stopPropagation()` + `stopImmediatePropagation()`，未消费的键（含 `⌘⇧P` / `⌘K`）仍继续冒泡到 window bubble 交给官方 shortcuts。IME 组合态按键（`isComposing`、`Process`、`keyCode 229`）一律放行；另有 `focusout` 兜底，浏览器 UI 或原生输入法抢走焦点却不产生 DOM keydown 时也能关闭，按一次 `Esc` 即可退出。诊断依据见 [references/DESIGN.md](references/DESIGN.md)。

打分全部在本地：标题、详情、关键字上的字面前缀 > 子串 > 有序子序列，再往下是拼音全拼 > 拼音首字母。拼音档严格夹在空查询的 recency 基线与字面最低档之间，绝不会挤掉字面命中；同分仍按 `updatedAt`、再按分区 `order`、最后按 key 兜底。会话优先级是比较器最前面的字典序分区，不是分数加成，因此不会与高分字面命中或拼音命中互相抵消；同一层内的打分排名不变。内置无声调「汉字 → 全拼」表刻意做小（只收会话标题与工作区名常见字，首字母取音节首字母），表外字降级回字面匹配。没有做命中高亮：拼音命中无法与标题逐字符对齐，只标亮字面片段会误导，所以本期保持无高亮。

设计决策与后续迭代清单见 [references/DESIGN.md](references/DESIGN.md)。

## 环境要求

- DeepSeek Harness `>= 0.2.2-rc.5`（已在 `0.4.0-rc.1` 验证），`web` profile（纯客户端插件）。
- 默认键位覆盖 macOS（`⌘⇧P` / `⌘K`）与 Linux/Windows Web（`Ctrl+Shift+,`）；所有默认键都能在快捷键设置页改键。

## 安装

GitHub 源码安装：

```sh
dsh plugin --profile web add github:imroc/dsh-command-palette
```

本地开发用 link 软链：

```sh
dsh plugin --profile web add "@imrocchan/dsh-command-palette@link:/path/to/dsh-command-palette"
```

然后刷新页面。`dsh plugin add` 会自动对账 `dsh.profile.bundles`，不用手改 patch。

## 验证

1. 刷新页面：macOS 按 `⌘⇧P`（全部）或 `⌘K`（仅会话），Linux/Windows Web 按 `Ctrl+Shift+,`（全部）。
2. 输入会话标题的一部分（中文标题如「命令」也可输入 `mingling` / `ml`），按 `↑`/`↓`（或 `Ctrl+K` / `Ctrl+J`）看选中高亮跟着移动、`Enter` 打开，主视图切到该会话；空查询与输入查询时带「未读」徽标的会话都在最前；按一次 `Esc` 即关闭。
3. 到「设置 → 通用 → 快捷键」看：`palette.openAll` 是可改键命令（Linux/Windows 显示 `Ctrl+Shift+,`），`palette.openSessions` 是固定动作（仅 macOS）。
4. 在某个会话上触发一次批准请求或 agent 出错，看「待批准」/「出错」徽标；选中会话后侧栏对应行会短暂高亮。
5. 空查询打开「文件」分类看最近文件的空态，从面板打开一个文件后再切回「文件」看它带着项目徽标出现；输入一个查不到结果的关键词看专门的「无匹配文件」文案。

## 回滚

```sh
dsh plugin --profile web remove @imrocchan/dsh-command-palette
```

## License

MIT，见 [LICENSE](LICENSE)。
