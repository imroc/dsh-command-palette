[English](README.md) | **简体中文**

# dsh-command-palette

给 DeepSeek Harness Web UI 用的键盘优先命令面板：一个浮层里切换会话（有未读消息的排前面，其余按最近更新时间），也能搜工作区、文件和已注册的快捷键命令。

## 解决什么问题

内置的侧边栏搜索是嵌在侧栏里的输入框，虽然按最近更新排序、能匹配标题，但没有居中的快速切换框、没有分类过滤，也没有一个「搜所有东西」的键盘入口。

## 功能

- `⌘⇧P` 打开「全部」，`⌘K` 只打开「会话」（macOS Web/Desktop）。
- 五个分类：全部 / 会话 / 工作区 / 文件 / 操作。`←` `→` 或 `Tab` 切分类，`↑` `↓`（或 `Ctrl+K`/`Ctrl+J`）选择，`Enter` 打开，`Esc` 关闭；选中行有可见的强调底色与左侧指示条。
- 有未读消息的会话排在前面，其余按 `updatedAt` 降序（Host 的「最后一次人类提问时间」）。未读取自渲染器标准 prop `useSessionStatus` 的 `completionUnread`（会话级布尔值），对应行显示「未读」徽标；默认隐藏空白会话、归档会话与子代理会话，底栏可临时显示子代理会话。
- 输入时按标题、工作区/项目名、路径、命令 id 与别名过滤：前缀 > 子串 > 有序子序列打分，同分按最近更新时间兜底。默认视图与搜索结果都保持未读优先，两个分组内部原有排名不变。
- 中文标题支持拼音搜索：`mingling` / `ml` 都能命中「命令」，`dshml` / `dshmingling` 可命中「DSH 命令面板」这类中英混排标题；英文缩写原样保留，中英混拼查询也可用，拼音命中排在字面命中之后。
- 文件走 Host 的 file-reference 接口，针对当前会话查询，带去抖与 `AbortController` 取消。
- 操作直接读实时快捷键目录，其它插件注册的命令会自动出现。
- 会话行显示「工作中」/「未读」徽标与相对时间；明暗主题跟随 `--dsw-alias-*` token；中英文案走 Client locale service。

## 实现

纯 client half 的 profile 插件：Host 半是空 `apply()`，浏览器半是 `__ModuleLoader__` closure factory，注册两条快捷键：

1. `ctx.shortcuts.register` 的可改键命令（`⌘⇧P`）；
2. `registerFixed` + `observeFixedInput` 的只读固定动作（`⌘K`）——因为 Web 快捷键白名单不允许裸 `primary+KeyK`。

弹层注册到 `shell.overlay`（list/root、`replaceRisk: none`），用渲染器的 `useDocumentPortal()` 渲染。数据来自 `ctx.sessions.list`、`ctx.workspaces.list`、`ctx.shortcuts.catalog`、`ctx.remote.fileReferences.list`，以及渲染器 root 作用域标准 prop `useSessionStatus(s => s)`（`Map<SessionId, {running, pendingInteraction, completionUnread}>`）；切换用 `ctx.uiWorkspace.openSession/openWorkspace`、`ctx.sidebarRight.openResource`、`ctx.shortcuts.registry.invoke`。不 import 任何 Harness Client 包，不需要新增 `inject`，也不在组件外写 DOM。

未读是 Client 侧页面级瞬态：由 `api-session/status` 的运行 → 停止下降沿得出，没有计数、不能手动标记、不持久化，刷新页面即清空。官方侧栏只用它画状态点，「未读优先」是面板自己的扩展。

面板打开期间用原生 **window capture** 监听独占键盘输入，任何 document 层的 Esc / IME 拦截都抢不到它的按键；被消费的键做 `preventDefault()` + `stopPropagation()` + `stopImmediatePropagation()`，未消费的键（含 `⌘⇧P` / `⌘K`）仍继续冒泡到 window bubble 交给官方 shortcuts。IME 组合态按键（`isComposing`、`Process`、`keyCode 229`）一律放行；另有 `focusout` 兜底，浏览器 UI 或原生输入法抢走焦点却不产生 DOM keydown 时也能关闭，按一次 `Esc` 即可退出。诊断依据见 [references/DESIGN.md](references/DESIGN.md)。

打分全部在本地：标题、详情、关键字上的字面前缀 > 子串 > 有序子序列，再往下是拼音全拼 > 拼音首字母。拼音档严格夹在空查询的 recency 基线与字面最低档之间，绝不会挤掉字面命中；同分仍按 `updatedAt`、再按 key 兜底。未读是比较器最前面的分区，不是分数加成，因此不会与高分字面命中或拼音命中互相抵消。内置无声调「汉字 → 全拼」表刻意做小（只收会话标题与工作区名常见字，首字母取音节首字母），表外字降级回字面匹配。没有做命中高亮：拼音命中无法与标题逐字符对齐，只标亮字面片段会误导，所以本期保持无高亮。

设计决策与后续迭代清单见 [references/DESIGN.md](references/DESIGN.md)。

## 环境要求

- DeepSeek Harness `>= 0.2.2-rc.5`，`web` profile（纯客户端插件）。
- 默认键位只绑 macOS；其它平台可在快捷键设置页改键后使用。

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

1. 刷新页面，按 `⌘⇧P`（全部）或 `⌘K`（仅会话）。
2. 输入会话标题的一部分（中文标题如「命令」也可输入 `mingling` / `ml`），按 `↑`/`↓`（或 `Ctrl+K` / `Ctrl+J`）看选中高亮跟着移动、`Enter` 打开，主视图切到该会话；空查询与输入查询时带「未读」徽标的会话都在最前；按一次 `Esc` 即关闭。
3. 到「设置 → 通用 → 快捷键」看：`palette.openAll` 是可改键命令，`palette.openSessions` 是固定动作。

## 回滚

```sh
dsh plugin --profile web remove @imrocchan/dsh-command-palette
```

## License

MIT，见 [LICENSE](LICENSE)。
