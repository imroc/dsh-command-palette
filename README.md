**English** | [简体中文](README.zh.md)

# dsh-command-palette

A keyboard-first command palette for the DeepSeek Harness Web UI. One overlay to switch sessions (priority: current session first, then needs approval, unread, other status, then recently opened, then newest update time), and to search workspaces, files and registered shortcut commands. `Ctrl+C` copies the selected session's id through the official context-menu action, so it can replace a standalone copy-session-id plugin.

## The problem

The built-in sidebar search is a text field inside the sidebar. It sorts by recency and matches titles, but there is no floating quick-switcher, no category filters and no single keyboard entry for "everything searchable".

## What it does

- `⌘⇧P` opens the palette on **All**; `⌘K` opens it on **Sessions** only (macOS Web/Desktop). On Linux/Windows Web, `Ctrl+Shift+,` opens **All** (v0.1.9) and is rebindable in the shortcut settings.
- Six filters: All / Sessions / Workspaces / Files / Actions / Pages. `Ctrl+H`/`Ctrl+L` (also `←` `→` at the caret edges or `Tab`) switches the filter, `↑` `↓` (or `Ctrl+K`/`Ctrl+J`) moves, `Enter` opens, `Esc` closes. The footer advertises only combination keys (`Ctrl+K`/`Ctrl+J`, `Ctrl+H`/`Ctrl+L`, `Ctrl+C`, `Ctrl+1…9`); plain keys still work without a hint. The selected row has a visible accent background and a left indicator bar. Opening (v0.1.11) always selects the first row; hovering a row changes the selection only after the pointer actually moves, so a panel appearing under a stationary cursor does not steal row 0. Status badges (v0.1.12) use a theme-stable outlined capsule that looks the same on selected and unselected rows.
- Sessions follow a lexicographic priority partition (v0.1.14; v0.1.20 moved recently-opened below the status tiers): the current session is always first, then needs approval, then unread completions, then other statuses (working / failed), then most-recently-opened sessions, and finally `updatedAt` descending (the Host's durable "last human prompt" time). Recently opened is a page-level MRU list fed both by palette opens and by `sessions.list.subscribe` diffing `retainedBy.mainView`; it now decides the order inside one status tier only. Unread, pending and failed come from the renderer's `useSessionStatus` standard prop. Blank, archived and subagent sessions are hidden; a footer toggle reveals subagent sessions.
- Typing filters by title, workspace/project name, path, command id and aliases: prefix, substring and ordered-subsequence scoring, with recency as the tie-break. Both the default view and search results keep the priority partition in front (it is a lexicographic prefix, not a score bonus), without changing the ranking inside a tier.
- `Ctrl+C` copies the id of the highlighted session (v0.1.14) when nothing is selected in the search input; with a text selection or extra modifiers it is left to the browser as a normal copy. The copy reuses the built-in `session.id/copy` context-menu action, including its clipboard fallback and localized toast.
- `Ctrl+1`–`Ctrl+9` open a session directly (v0.1.15): the first row stays unnumbered (it is the default-selected current session), the following session rows get 1..9 in dropdown order in a fixed-width leading column. No filtering or arrow-key hunting; numbers follow the **visible** order, so they also work while a query is active, and non-session rows in **All** are skipped rather than consuming a number.
- With the palette **closed** on a conversation page, `Ctrl+K` / `Ctrl+J` scroll the current conversation up/down smoothly (v0.1.16), about 60% of the viewport per press, even when the caret is in the composer input. When the palette is open the same keys still move the selection, as before.
- `Ctrl+I` focuses the conversation composer (v0.1.17), from anywhere on the session page. The scroll gesture also tolerates a stale/hidden host dialog attribute or a temporarily missing official scroll anchor. In v0.1.18 the gesture declares an official reading intent first, so the host's chat viewport no longer cancels the scroll (the "one table row flashes" glitch), and the scroll target stays locked to the conversation scrollport even when focus is inside a genui table or card. `Ctrl+U` / `Ctrl+D` (v0.1.19) jump straight to the top / bottom of the conversation.
- `Ctrl+-` (v0.1.21) returns to the previous session directly, without opening the palette. It picks the most recent entry in the page-level MRU that is not the current session and reuses the palette's own session path (`openSession` + MRU record + sidebar reveal); pressing it again goes back, so it toggles between two sessions. With no history it consumes the key silently (Ctrl+- is the browser zoom-out key).
- Chinese titles are also searchable by pinyin: `mingling` and `ml` both find 「命令」, and `dshml` / `dshmingling` find a mixed title like 「DSH 命令面板」. Latin letters stay as-is, so Chinese/English mixed queries work; pinyin hits rank below every literal hit.
- Files are looked up through the Host file-reference endpoint for the active session, debounced and cancellable (v0.1.7 correctly unpacks its `RemoteResult<{ok,value}>` envelope and skips directory candidates). With an empty query, the **Files** filter instead lists files you recently opened from the palette, newest first, each with a neutral project badge and a relative age; the empty state and the no-results state explain what to type.
- Actions are read from the live shortcut catalog, so commands registered by other plugins appear automatically.
- The **Pages** filter lists the Plugins main panel plus live settings sections contributed by installed plugins (General, Models, Plugins, Agent Presets, …). Choosing a panel opens the Plugins page; choosing a section opens the settings dialog and selects that section. Searching matches localized labels, ids and details. rc.5 has no standalone skills page, so skills are not listed.
- Session rows show live "Working" / "Needs approval" / "Failed" / "Unread" badges and a compact relative age; light/dark themes follow `--dsw-alias-*` tokens; zh/en copy uses the Client locale service.
- Choosing a session expands its workspace and briefly highlights its sidebar row, so you can see where it went.

## How it works

A client-only profile plugin. The Host half is an empty `apply()`; the browser half is a `__ModuleLoader__` closure factory that registers:

1. One editable shortcut command (`ctx.shortcuts.register`) for `⌘⇧P` on macOS and `Ctrl+Shift+,` on Linux/Windows Web (v0.1.9); both are the same rebindable `palette.openAll` command.
2. One read-only fixed action (`registerFixed` + `observeFixedInput`) for `⌘K`, macOS only, because the Web shortcut whitelist rejects a bare `primary+KeyK` binding and browsers reserve `Ctrl+K`.

`shortcuts.register` validates every `runtime:platform` default before accepting a command, and a thrown error inside a Cordis effect takes down the whole client half. On `0.2.2-rc.5` the Linux Web whitelist admits only Mod+Slash / Mod+Shift+Comma / Mod+Shift+Period, and `shortcuts.open` plus `inspector.toggle` already own two of them — so Mod+Shift+Comma is the single free, browser-safe combination for both non-mac platforms. Registration is also guarded so a future conflict cannot remove the overlay. See [references/DESIGN.md](references/DESIGN.md) for the preflight.

The overlay is registered into `shell.overlay` (a list/root slot, `replaceRisk: none`) and rendered through the renderer's `useDocumentPortal()`. Data comes from `ctx.sessions.list`, `ctx.workspaces.list`, `ctx.shortcuts.catalog`, `ctx.slots.entries('settings.section')`, the file-reference service and the renderer's root-scope standard prop `useSessionStatus(s => s)` (a `Map<SessionId, {running, pendingInteraction, completionUnread}>`); switching uses `ctx.uiWorkspace.openSession/openWorkspace`, `ctx.sidebarRight.openResource` and `ctx.shortcuts.registry.invoke`. No Harness Client package is imported and no new `inject` is needed. File lookup resolves the file-reference service through `ctx.get('remote:fileReferences') || ctx.get('remote.fileReferences')` at call time: DSH 0.4 renamed the Cordis associated service key from `remote.fileReferences` to `remote:fileReferences` (the legacy dot key is only a transition shim there; earlier hosts do not accept the colon form), so the palette does not pin a version-specific associated key in `inject` and its Files filter works on 0.2/0.3 and 0.4+.

Settings sections are the official `settings.section` slot registrations (`id`, `order`, localized `label`), projected the same way as `dsh-client-ui-settings-general`'s settings shell: sorted by `order` with stable ties, re-read when the slot ledger or locale changes. `slots` and `locale` are already injected, so the Pages filter needs no manifest change. `settings.open` only opens the shell's default section — the official `openSettings(sectionId)` is an owner prop of the single `settings.launcher` seat, not a service — so choosing a section invokes `settings.open` and then clicks the matching nav row inside `[data-shortcut-modal="settings"]` with a short bounded retry. If the row is gone, the dialog still opens on its default section. The Plugins panel uses `ctx.get('pluginNavigation')?.openList()` (a reflect-provided service used by official plugins) with a `ctx.layout.selectPanel('plugins')` fallback; no `inject` addition. The Pages filter is deliberately kept out of **All**: that view is capped by `SESSION_LIMIT` and would hide the new entries behind a long session list. The sidebar reveal only writes a temporary `data-icp-locate` attribute on the host's own `data-row-key` row; everything else is rendered inside the component.

Recently opened files are another page-level transient list, recorded only when a file is opened **from the palette** (`execute` → `openResource`): deduped by session + path, capped, newest first, and shown only on the Files filter's empty-query view. It needs no Host storage and no new `inject`; a page refresh clears it. The project badge prefers the user-visible workspace title (reverse lookup from `sessionIds`, the host's own `deriveSearchResults` approach) and falls back to the cwd basename; it is neutral (`--dsw-alias-label-secondary`) to keep the colored status badges meaningful.

Unread is a Client-side, page-level transient state observed from `api-session/status` falling edges: it has no count, no manual mark and no persistence, so a page refresh clears it. The built-in sidebar only draws a dot for it; unread-first ordering is this palette's own extension. "Needs approval" reads `pendingInteraction` from the same standard prop and matches the host's own check. "Failed" is different: on `0.2.2-rc.5`, `api-session/error` never reaches the status map (it lands in the session-scoped `lastAgentError`), so the palette subscribes with `ctx.remote.$on('api-session/error', ...)` — `remote` is already injected, so there is no manifest change — keeps a page-level transient set, and clears it when `api-session/status` reports `running: true`. A forward-compatible `completionFailed === true` read lights the same badge automatically if the host is upgraded to the split status package.

The official sidebar has no public "expand and scroll to session" service; its reveal state is component-local. Choosing a session therefore uses the host's stable `data-row-key="session:<id>"` anchors (the same shape as the palette's own row keys), clicks `overflow:<workspace>` or a collapsed `workspace:<workspace>` row when the target is hidden, then calls `scrollIntoView({block:'nearest'})` and leaves a 1.6s `data-icp-locate` ring. No CSS Modules hash class is used. A row beyond the host's watermark may still be unreachable; the palette then just opens the session without locating it. See [references/DESIGN.md](references/DESIGN.md) for the source references and boundaries.

While open, the palette owns keyboard input through a native **window capture** listener, so no document-level Escape/IME handler can swallow its keys. Consumed keys are `preventDefault()` + `stopPropagation()` + `stopImmediatePropagation()`; unhandled keys (including `⌘⇧P` / `⌘K`) still bubble to the host shortcuts in the window bubble phase. IME composition keys (`isComposing`, `Process`, `keyCode 229`) are always left alone, and a `focusout` fallback closes the palette when browser UI or a native IME takes focus away without delivering a DOM keydown — one `Esc` is enough. See [references/DESIGN.md](references/DESIGN.md) for the diagnosis behind this.

Search scoring is local: literal prefix > substring > ordered subsequence on title, detail and keywords, then pinyin full spelling > pinyin initials. Pinyin scores sit strictly between the empty-query recency baseline and the weakest literal tier, so they never displace a literal hit; equal scores fall back to `updatedAt`, then the official section `order`, then key. The session priority is a lexicographic partition ahead of the score, not a score bonus, so it cannot be traded off against a high-scoring literal or pinyin hit; inside one tier the score ranking is unchanged. The built-in tone-less Hanzi → pinyin table is small by design (common session/workspace characters, initials = first letter of each syllable); unknown characters fall back to literal matching. There is no hit highlighting: a pinyin match cannot be aligned character-by-character with the title, so highlighting only literal fragments would be misleading.

Design decisions and the iteration backlog live in [references/DESIGN.md](references/DESIGN.md).

## Requirements

- DeepSeek Harness `>= 0.2.2-rc.5` (verified on `0.4.0-rc.1`), `web` profile (client-only plugin).
- Default key bindings on macOS (`⌘⇧P` / `⌘K`) and Linux/Windows Web (`Ctrl+Shift+,`); every default is editable in the shortcut settings page.

## Install

From GitHub source:

```sh
dsh plugin --profile web add github:imroc/dsh-command-palette
```

For local development, link the checkout instead:

```sh
dsh plugin --profile web add "@imrocchan/dsh-command-palette@link:/path/to/dsh-command-palette"
```

Then refresh the Web page. `dsh plugin add` reconciles `dsh.profile.bundles` automatically; you do not need to edit the patch by hand.

## Verify

1. Refresh the page and press `⌘⇧P` (All) or `⌘K` (Sessions) on macOS, or `Ctrl+Shift+,` (All) on Linux/Windows Web.
2. Type part of a session title (or `mingling` / `ml` for a Chinese title like 「命令」), use `↑`/`↓` (or `Ctrl+K`/`Ctrl+J`) and watch the highlighted row move, then `Enter`; the main view switches to that session. Sessions with an "Unread" badge stay at the top for both the empty and typed query. `Esc` closes on the first press.
3. Check **Settings → General → Keyboard shortcuts**: `palette.openAll` appears as an editable command (`Ctrl+Shift+,` on Linux/Windows) and `palette.openSessions` as a fixed action (macOS only).
4. Trigger an approval request or an agent error on a session and check the "Needs approval" / "Failed" badges; after choosing a session, its sidebar row is briefly highlighted.
5. Open **Files** with an empty query to see the recent-files empty state, open a file from the palette, then switch back to **Files** to see it listed with its project badge; type a query with no hits to see the dedicated no-results copy.

## Rollback

```sh
dsh plugin --profile web remove @imrocchan/dsh-command-palette
```

## License

MIT — see [LICENSE](LICENSE).
