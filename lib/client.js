/*
 * @imrocchan/dsh-command-palette — client half.
 *
 * A profile plugin (not a dynamic plugin): the closure-factory format is
 * required by window.__ModuleLoader__. React comes from the browser module
 * table; no other Harness Client package is imported.
 */
window.__ModuleLoader__.load({
  id: '@imrocchan/dsh-command-palette',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const useState = React.useState;
    const useEffect = React.useEffect;
    const useMemo = React.useMemo;
    const useRef = React.useRef;
    const useCallback = React.useCallback;
    const useSyncExternalStore = React.useSyncExternalStore;

    const NS = 'imrocPalette';
    const STYLE_ATTR = 'data-imroc-command-palette';
    const FILTERS = ['all', 'sessions', 'workspaces', 'files', 'actions', 'pages'];
    const SESSION_LIMIT = 50;
    const WORKSPACE_LIMIT = 20;
    const ACTION_LIMIT = 30;
    const FILE_LIMIT = 20;
    const PAGE_LIMIT = 20;
    const RECENT_LIMIT = 40;
    /** MRU list of sessions opened through the palette, newest first. */
    const SESSION_RECENT_LIMIT = 30;
    const SESSION_RECENT_FALLBACK = SESSION_RECENT_LIMIT + 1;
    const COMMAND_ALL = 'palette.openAll';
    const COMMAND_SESSIONS = 'palette.openSessions';
    /** Built-in context-menu action that owns clipboard fallback + official toast. */
    const COPY_SESSION_ACTION_ID = 'session.id/copy';
    // The Web shortcut whitelist (dsh-client-shortcuts/lib/protocol.js:103-125)
    // only admits Mod+Slash / Mod+Shift+Comma / Mod+Shift+Period on Linux, and a
    // wider set on Windows/macOS. `shortcuts.register` validates EVERY
    // runtime:platform default at registration time and throws on a rejected or
    // conflicting one, which would take down this whole `shell.overlay` occupant.
    // On rc.5 `shortcuts.open` owns Mod+Slash and `inspector.toggle` owns
    // Mod+Shift+Period, so Mod+Shift+Comma is the one free, browser-safe binding
    // for both non-mac platforms. See references/DESIGN.md for the preflight.
    const PALETTE_DEFAULTS = {
      'web:macos': { code: 'KeyP', modifiers: ['primary', 'shift'] },
      'desktop:macos': { code: 'KeyP', modifiers: ['primary', 'shift'] },
      'web:linux': { code: 'Comma', modifiers: ['primary', 'shift'] },
      'web:windows': { code: 'Comma', modifiers: ['primary', 'shift'] },
    };
    // ⌘K stays macOS-only: its fixed observer consumes meta+KeyK, while Linux
    // and Windows browsers reserve Ctrl+K and the Web whitelist rejects a bare
    // primary+KeyK binding. Do not advertise a dead keycap on those platforms.
    const fixedShortcutAvailable = platform => platform === 'macos';

    // ---------------------------------------------------------------- dictionaries
    const en = {
      'command.openAll': 'Open command palette',
      'command.openSessions': 'Switch session',
      'search.placeholder': 'Search sessions, workspaces, files, actions…',
      'filter.all': 'All',
      'filter.sessions': 'Sessions',
      'filter.workspaces': 'Workspaces',
      'filter.files': 'Files',
      'filter.actions': 'Actions',
      'filter.pages': 'Pages',
      'group.sessions': 'Recent sessions',
      'group.workspaces': 'Workspaces',
      'group.files': 'Files',
      'group.recentFiles': 'Recently opened files',
      'group.actions': 'Actions',
      'group.pages': 'Pages',
      'group.settingsSections': 'Settings sections',
      'group.panels': 'Main panels',
      'page.plugins': 'Plugins',
      'page.panel': 'Main panel',
      'page.settingsSection': 'Settings section',
      'pages.hint': 'No settings sections are available',
      'pages.hintDetail': 'Settings pages are contributed by installed plugins; enable one to see it here.',
      'badge.running': 'Working',
      'badge.current': 'Current',
      'badge.unread': 'Unread',
      'badge.pending': 'Needs approval',
      'badge.error': 'Failed',
      'footer.up': 'select',
      'footer.filter': 'switch filter',
      'footer.copy': 'copy session ID',
      'footer.jump': 'jump to session',
      'footer.subagents': 'Show %n subagent sessions',
      'footer.hideSubagents': 'Hide subagent sessions',
      'empty': 'No matching results',
      'files.hint': 'No recently opened files yet',
      'files.hintDetail': 'Type to search files in the active session. Files you open from the palette show up here.',
      'files.noResults': 'No matching files in the active session',
    };
    const zh = {
      'command.openAll': '打开命令面板',
      'command.openSessions': '切换会话',
      'search.placeholder': '搜索会话、工作区、文件、操作…',
      'filter.all': '全部',
      'filter.sessions': '会话',
      'filter.workspaces': '工作区',
      'filter.files': '文件',
      'filter.actions': '操作',
      'filter.pages': '页面',
      'group.sessions': '近期会话',
      'group.workspaces': '工作区',
      'group.files': '文件',
      'group.recentFiles': '最近打开文件',
      'group.actions': '操作',
      'group.pages': '页面',
      'group.settingsSections': '设置分区',
      'group.panels': '主面板',
      'page.plugins': '插件',
      'page.panel': '主面板',
      'page.settingsSection': '设置分区',
      'pages.hint': '暂无可用的设置分区',
      'pages.hintDetail': '设置分区由已安装的插件提供，启用后会出现在这里。',
      'badge.running': '工作中',
      'badge.current': '当前',
      'badge.unread': '未读',
      'badge.pending': '待批准',
      'badge.error': '出错',
      'footer.up': '选择',
      'footer.filter': '切换分类',
      'footer.copy': '复制会话 ID',
      'footer.jump': '直达会话',
      'footer.subagents': '显示 %n 个子代理会话',
      'footer.hideSubagents': '隐藏子代理会话',
      'empty': '没有匹配结果',
      'files.hint': '还没有最近打开的文件',
      'files.hintDetail': '输入关键词搜索当前会话的文件；从面板打开过的文件会出现在这里。',
      'files.noResults': '当前会话没有匹配的文件',
    };

    // ---------------------------------------------------------------- pure helpers
    function fold(value) {
      return String(value === undefined || value === null ? '' : value)
        .normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
    }

    // ---------------------------------------------------------------- pinyin
    // A deliberately small, tone-less Hanzi -> full-pinyin table: it covers the
    // characters that show up in session titles and workspace names, and the
    // initial of each syllable is derived from its first letter. Multi-reading
    // characters take the dominant reading for these contexts (调=tiao as in
    // 调试, 行=xing, 重=zhong); no other reading is claimed.
    const PINYIN_SOURCE = [
      '命ming 令ling 面mian 板ban 搜sou 索suo 会hui 话hua 工gong 作zuo 区qu 文wen 件jian 操cao 全quan 部bu 分fen 类lei 页ye 按an 钮niu 标biao 题ti 输shu 入ru 出chu 选xuan 择ze 打da 开kai 关guan 闭bi 切qie 换huan 设she 置zhi 状zhuang 态tai 结jie 果guo 当dang 前qian 近jin 期qi 更geng 新xin 创chuang 建jian 删shan 除chu 修xiu 改gai 添tian 加jia 查cha 询xun 列lie 表biao 样yang 式shi 主zhu 快kuai 捷jie 键jian 字zi 典dian 首shou 母mu 混hun 拼pin 音yin 中zhong 英ying 高gao 亮liang 排pai 序xu',
      '权quan 重zhong 兜dou 底di 稳wen 定ding 边bian 界jie 空kong 纯chun 负fu 例li 单dan 元yuan 覆fu 盖gai 论lun 说shuo 明ming 由you 机ji 制zhi 同tong 步bu 源yuan 客ke 户hu 端duan 浏liu 览lan 器qi 桌zhuo 手shou 测ce 试shi 调tiao 复fu 发fa 计ji 实shi 现xian 档dang 代dai 码ma 构gou 优you 化hua 署shu 布bu 版ban 本ben 编bian 译yi 运yun 行xing 日ri 志zhi 监jian 控kong 告gao 警jing 网wang 络luo 集ji 群qun 容rong 服fu 务wu 接jie 口kou 配pei 数shu 据ju 模mo 型xing',
      '理li 任ren 划hua 清qing 迭die 功gong 能neng 问wen 错cuo 误wu 报bao 总zong 析xi 审shen 验yan 证zheng 检jian 提ti 交jiao 合he 并bing 支zhi 仓cang 库ku 脚jiao 具ju 环huan 境jing 系xi 统tong 平ping 台tai 项xiang 目mu 录lu 路lu 径jing 名ming 称cheng 时shi 间jian 历li 史shi 记ji 注zhu 释shi 缓huan 存cun 生sheng 产chan 预yu 灰hui 度du 线xian 上shang 下xia 个ge 人ren 私si 有you 公gong 官guan 方fang 示shi 演yan 研yan 究jiu 学xue 习xi 笔bi 博bo 站zhan 后hou 栈zhan 知zhi 识shi 技ji 词ci',
      '待dai 办ban 已yi 完wan 成cheng 订ding 比bi 较jiao 对dui 图tu 摘zhai 要yao 简jian 介jie 参can 考kao 资zi 料liao 链lian 地di 址zhi 账zhang 号hao 密mi 钥yao 牌pai 限xian 用yong 登deng 册ce 消xiao 息xi 通tong 醒xing 备bei 归gui 收shou 藏cang 顶ding 固gu 隐yin 展zhan 折zhe 叠die 侧ce 栏lan 浮fu 层ceng 弹tan 窗chuang 框kuang 占zhan 位wei 符fu 白bai 载zai 刷shua 启qi 退tui 滚gun 动dong 速su 引yin 转zhuan 剪jian 贴tie 撤che 销xiao 保bao 导dao 增zeng 量liang 批pi 处chu 队dui 冲chong 池chi 程cheng 进jin 指zhi 大da 小xiao 多duo 少shao 旧jiu 短duan 内nei 外wai 正zheng 反fan 是shi 否fou 无wu 减jian 起qi 止zhi',
    ].join(' ');
    const PINYIN = {};
    for (const entry of PINYIN_SOURCE.split(' ')) {
      if (entry === '') continue;
      const chars = Array.from(entry);
      PINYIN[chars[0]] = chars.slice(1).join('');
    }
    const HANZI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
    const ASCII_ALNUM = /[a-z0-9]/u;
    const PINYIN_BARRIER = '#';

    /** Romanize folded text into a full-spelling string and an initials string. */
    function pinyinForms(value) {
      let full = '';
      let initials = '';
      let hanzi = 0;
      for (const ch of fold(value)) {
        const syllable = PINYIN[ch];
        if (syllable !== undefined) {
          full += syllable;
          initials += syllable[0];
          hanzi++;
        } else if (ASCII_ALNUM.test(ch)) {
          // Latin abbreviations stay verbatim, e.g. 「DSH 命令」 -> dshml.
          full += ch;
          initials += ch;
        } else if (HANZI.test(ch)) {
          // An unknown Hanzi breaks the run instead of being silently dropped.
          full += PINYIN_BARRIER;
          initials += PINYIN_BARRIER;
        }
      }
      return { full, initials, hanzi };
    }

    /** Ordered-subsequence score in [0,1]; -1 when the query is not a subsequence. */
    function subsequenceScore(query, text) {
      if (query === '') return 0;
      let at = 0;
      let first = -1;
      let gaps = 0;
      for (let i = 0; i < query.length; i++) {
        const found = text.indexOf(query[i], at);
        if (found < 0) return -1;
        if (first < 0) first = found;
        if (found > at) gaps += found - at;
        at = found + 1;
      }
      return Math.max(0, 1 - first / 40 - gaps / 60);
    }

    /**
     * Score a folded Latin query against one field's romanized forms.
     * All tiers live in (1, 1.1): strictly above the empty-query recency
     * baseline (1) and below the weakest literal tier (keywords subsequence,
     * 1.1). full-spelling tiers outrank initials tiers.
     */
    function pinyinFormScore(q, forms) {
      if (q === '' || q.includes(PINYIN_BARRIER)) return -1;
      const scoreIn = (text, prefix, substring, subseq, minSubseq) => {
        if (text === '') return -1;
        if (text.startsWith(q)) return prefix;
        const at = text.indexOf(q);
        if (at >= 0) return substring - Math.min(0.01, at / 10000);
        // A 2-letter query is far more likely an initials abbreviation than a
        // full-spelling skip, so only allow full-spelling subsequence at >= 3.
        if (q.length < minSubseq) return -1;
        const sub = subsequenceScore(q, text);
        return sub >= 0 ? subseq + sub * 0.01 : -1;
      };
      return Math.max(
        scoreIn(forms.full, 1.09, 1.08, 1.06, 3),
        scoreIn(forms.initials, 1.05, 1.04, 1.01, 2)
      );
    }

    /** Pinyin tier for one row; -1 when no romanized hit. */
    function pinyinScore(row, query) {
      const q = fold(query);
      if (q === '' || q.includes(PINYIN_BARRIER)) return -1;
      const variants = [q];
      const romanized = pinyinForms(q);
      if (romanized.full !== '' && romanized.full !== q && !romanized.full.includes(PINYIN_BARRIER)) {
        variants.push(romanized.full);
      }
      let best = -1;
      for (const field of [row.title, row.detail || '', row.keywords || '']) {
        const forms = pinyinForms(field);
        if (forms.hanzi === 0) continue; // ASCII-only fields keep literal semantics
        for (const variant of variants) best = Math.max(best, pinyinFormScore(variant, forms));
      }
      return best;
    }

    /** Rank one row: literal prefix > substring > subsequence, then pinyin, then recency. */
    function scoreRow(row, query) {
      if (query === '') return 1;
      const q = fold(query);
      const title = fold(row.title);
      const detail = fold(row.detail || '');
      const keywords = fold(row.keywords || '');
      let best = -1;
      const consider = (text, base) => {
        if (text === '' || best >= base + 1) return;
        if (text.startsWith(q)) best = Math.max(best, base + 1);
        else if (text.includes(q)) best = Math.max(best, base + 0.6 - Math.min(0.3, text.indexOf(q) / 100));
        else {
          const sub = subsequenceScore(q, text);
          if (sub >= 0) best = Math.max(best, base - 0.4 + sub * 0.4);
        }
      };
      consider(title, 4);
      consider(detail, 2.5);
      consider(keywords, 1.5);
      // 1.1 is the lowest possible literal score (keywords subsequence with
      // sub=0), so a literal hit can never be displaced by a pinyin hit.
      if (best >= 1.1) return best;
      return Math.max(best, pinyinScore(row, q));
    }

    /** Filter + rank; stable tie-break is recency (updatedAt) then key. */
    function rankRows(rows, query, limit) {
      const scored = [];
      for (const row of rows) {
        const score = scoreRow(row, query);
        if (score < 0) continue;
        scored.push({ row, score });
      }
      scored.sort((a, b) => {
        // Priority (current > pending > unread > other status > plain >
        // most-recently-opened) is a lexicographic prefix shared with
        // orderSessions; inside one tier the existing score -> recency -> nav
        // order -> key ranking is unchanged. Non-session rows carry no rank
        // fields, so they all fall into the last tier and keep their old order.
        const rank = compareRowRank(a.row, b.row);
        if (rank !== 0) return rank;
        if (a.score !== b.score) return b.score - a.score;
        const ar = a.row.updatedAt || 0;
        const br = b.row.updatedAt || 0;
        if (ar !== br) return br - ar;
        // Settings sections carry the official nav `order`; other rows have no
        // such field and keep the existing key tie-break unchanged.
        const ao = typeof a.row.order === 'number' ? a.row.order : 0;
        const bo = typeof b.row.order === 'number' ? b.row.order : 0;
        if (ao !== bo) return ao - bo;
        return String(a.row.key) < String(b.row.key) ? -1 : 1;
      });
      return (limit > 0 ? scored.slice(0, limit) : scored).map(entry => entry.row);
    }

    /**
     * Status-derived badge flags for one session. `status` is the renderer's
     * root-scope hook snapshot: rc.5 projects {running, pendingInteraction,
     * completionUnread}; master adds completionFailed. Reading by capability
     * (not by package name) keeps rc.5 working and makes a future upgrade
     * light up the failed badge for free. `errorSessionIds` is an optional
     * Set for hosts that report errors outside the status map.
     */
    function sessionFlags(status, id, errorSessionIds) {
      const entry = (status && typeof status.get === 'function' ? status.get(id) : undefined) || {};
      return {
        // Host's own check is !== undefined (stop-shortcut.ts). rc.5 projects
        // either a descriptor object or undefined, so Boolean() agrees there
        // and is more defensive against a null/false/0 projection.
        pending: Boolean(entry.pendingInteraction),
        failed: entry.completionFailed === true ||
          (errorSessionIds && typeof errorSessionIds.has === 'function' ? errorSessionIds.has(id) : false),
        unread: entry.completionUnread === true,
      };
    }

    /** Workspace id owning a session, from the workspaces list snapshot. */
    function workspaceOfSession(workspaces, sessionId) {
      for (const item of (workspaces && workspaces.items) || []) {
        if ((item.sessionIds || []).includes(sessionId)) return item.workspaceId;
      }
      return undefined;
    }

    /** Final non-empty segment of a workspace path (official workspaceTitleOf). */
    function basenameOf(cwd) {
      if (!cwd) return '';
      const trimmed = String(cwd).replace(/[/\\]+$/u, '');
      const separator = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
      return trimmed.slice(separator + 1);
    }

    /**
     * Project label for a file: prefer the user-visible WorkspaceView.title
     * (reverse lookup by sessionIds, official deriveSearchResults), fall back to
     * the cwd basename (official workspaceTitleOf / FilesBody no-workspace case).
     */
    function projectLabel(workspaces, sessionId, cwd) {
      const wsId = workspaceOfSession(workspaces, sessionId);
      if (wsId !== undefined) {
        for (const item of (workspaces && workspaces.items) || []) {
          if (item.workspaceId === wsId && typeof item.title === 'string' && item.title !== '') return item.title;
        }
      }
      return basenameOf(cwd);
    }

    /**
     * Unpack the file-reference endpoint result. rc.5 resolves to
     * RemoteResult<FileReferenceCandidate[]> ({ok:true,value} | {ok:false,error});
     * the official consumer does `result.ok ? result.value : []`. Keep the array
     * and `{items}` shapes as forward/backward compatible fallbacks.
     */
    function fileCandidates(result) {
      if (Array.isArray(result)) return result;
      if (result && result.ok === true) return Array.isArray(result.value) ? result.value : [];
      if (result && Array.isArray(result.items)) return result.items;
      return [];
    }

    /**
     * State partition for the five-level session priority:
     * 0 pending approval, 1 unread, 2 any other status (running / failed),
     * 3 plain. `=== true` keeps non-session rows out of every partition.
     */
    function sessionStateRank(row) {
      if (row.pending === true) return 0;
      if (row.unread === true) return 1;
      if (row.running === true || row.failed === true) return 2;
      return 3;
    }

    /** MRU: newest first, deduped by id, capped. */
    function pushRecentSession(recent, id, limit) {
      if (typeof id !== 'string' || id === '') return Array.isArray(recent) ? recent.slice() : [];
      const kept = (Array.isArray(recent) ? recent : []).filter(item => item !== id);
      return [id, ...kept].slice(0, limit > 0 ? limit : SESSION_RECENT_LIMIT);
    }

    /** Position inside the MRU list, or the fallback rank for unknown ids. */
    function recentSessionRank(recent, id) {
      const index = Array.isArray(recent) ? recent.indexOf(id) : -1;
      return index >= 0 ? index : SESSION_RECENT_FALLBACK;
    }

    /**
     * The shared lexicographic prefix used by both `orderSessions` and
     * `rankRows`: current first, then status tier, then most-recently-opened,
     * then (in rankRows) search score, updatedAt, nav order and key.
     * v0.1.20: status outranks MRU, so a pending/unread/running session can
     * never be pushed below a plain one just because the plain one was opened
     * more recently; MRU still decides the order inside one status tier.
     */
    function compareRowRank(a, b) {
      const ac = a.current === true ? 0 : 1;
      const bc = b.current === true ? 0 : 1;
      if (ac !== bc) return ac - bc;
      const as = typeof a.stateRank === 'number' ? a.stateRank : sessionStateRank(a);
      const bs = typeof b.stateRank === 'number' ? b.stateRank : sessionStateRank(b);
      if (as !== bs) return as - bs;
      const ar = typeof a.recentRank === 'number' ? a.recentRank : SESSION_RECENT_FALLBACK;
      const br = typeof b.recentRank === 'number' ? b.recentRank : SESSION_RECENT_FALLBACK;
      if (ar !== br) return ar - br;
      return 0;
    }

    /**
     * Ctrl+<n> jump targets in list order. The first visible row is the
     * default-selected current session, so it is never numbered; only session
     * rows get a number (non-session rows in `all` are skipped, not counted).
     * Number n targets out[n-1]; a single digit keeps the gesture to 1..9.
     */
    function jumpTargets(visible, max = 9) {
      const out = [];
      for (let i = 1; i < (visible || []).length && out.length < max; i++) {
        const row = visible[i];
        if (row && row.kind === 'session') out.push(row);
      }
      return out;
    }

    /** Five-level priority order; blank / archived / subagent excluded by default. */
    function orderSessions(list, options) {
      const archived = new Set(options.archivedSessionIds || []);
      const current = options.currentSessionId;
      const status = options.status;
      const errorSessionIds = options.errorSessionIds;
      const recent = options.recentSessionIds;
      const rows = [];
      for (const id of list.ids || []) {
        const row = list.byId[id];
        if (row === undefined || row.blank === true) continue;
        if (archived.has(id)) continue;
        if (!options.includeSubagents && row.origin === 'subagent') continue;
        const flags = sessionFlags(status, id, errorSessionIds);
        const recentIndex = recentSessionRank(recent, id);
        const entry = {
          key: `session:${id}`,
          kind: 'session',
          id,
          title: row.displayTitle || row.title || id,
          detail: options.workspaceLabel ? options.workspaceLabel(row.cwd) : (row.cwd || ''),
          keywords: [id, row.cwd || ''].join(' '),
          updatedAt: row.updatedAt || 0,
          running: row.running === true,
          current: current === id,
          subagent: row.origin === 'subagent',
          unread: flags.unread,
          pending: flags.pending,
          failed: flags.failed,
          // 0 is reserved for the current session; MRU entries follow 1..N;
          // everything else (and non-session rows) shares the fallback rank.
          recentRank: current === id ? 0 :
            (recentIndex === SESSION_RECENT_FALLBACK ? SESSION_RECENT_FALLBACK : recentIndex + 1),
        };
        entry.stateRank = sessionStateRank(entry);
        rows.push(entry);
      }
      rows.sort((a, b) => compareRowRank(a, b) || b.updatedAt - a.updatedAt || (a.key < b.key ? -1 : 1));
      return rows;
    }

    /** Workspaces ordered by their most recent session activity. */
    function orderWorkspaces(snapshot, list) {
      const byId = list.byId || {};
      return (snapshot.items || []).map(item => {
        let latest = 0;
        for (const id of item.sessionIds || []) {
          const row = byId[id];
          if (row !== undefined) latest = Math.max(latest, row.updatedAt || 0);
        }
        return {
          key: `workspace:${item.workspaceId}`,
          kind: 'workspace',
          id: item.workspaceId,
          title: item.title || item.path,
          detail: item.path,
          keywords: String(item.path || ''),
          updatedAt: latest,
          sessionCount: (item.sessionIds || []).length,
        };
      }).sort((a, b) => b.updatedAt - a.updatedAt || (a.key < b.key ? -1 : 1));
    }

    /** Shortcut catalog rows become executable actions. */
    function orderActions(catalog, excludeIds) {
      const excluded = new Set(excludeIds || []);
      return (catalog || []).filter(row =>
        typeof row.label === 'string' && row.label !== '' &&
        !excluded.has(row.id) && row.issue === null && (row.conflicts || []).length === 0
      ).map(row => ({
        key: `action:${row.id}`,
        kind: 'action',
        id: row.id,
        title: row.label,
        detail: (row.keys || []).join(' + '),
        keywords: [row.id, ...(row.aliases || [])].join(' '),
        updatedAt: 0,
      }));
    }

    /**
     * Settings sections are `settings.section` slot registrations (id, order,
     * localized label). `slots` is already injected, so enumerating them needs
     * no manifest change; the official shell projects exactly these entries
     * into its nav (dsh-client-ui-settings-general/src/client/index.ts:163-180).
     * Pure so the row shape is testable without a DOM.
     */
    function settingsSectionRows(entries, detail) {
      if (!Array.isArray(entries)) return [];
      const label = detail || '';
      const seen = new Set();
      const rows = [];
      // Stable sort: the official shell sorts registrations by `order` and
      // keeps registration order for ties (Array.prototype.sort is stable).
      const sorted = entries.slice().sort((a, b) =>
        (Number(a && a.order) || 0) - (Number(b && b.order) || 0));
      for (const entry of sorted) {
        const id = entry && entry.id;
        if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
        seen.add(id);
        const title = entry && typeof entry.label === 'string' && entry.label !== '' ? entry.label : id;
        rows.push({
          key: `page:${id}`,
          kind: 'page',
          id,
          title,
          detail: label,
          keywords: [id, title, label].join(' '),
          updatedAt: 0,
          // Final nav position (not the raw slot order): rankRows uses it as a
          // tie-break so the palette shows the same order as the settings nav.
          order: rows.length,
          sectionId: id,
          group: 'group.settingsSections',
        });
      }
      return rows;
    }

    /**
     * The Plugins main panel is a real "page" the host can open: rc.5 exposes
     * `ctx.get('pluginNavigation').openList()` (reflect-provided by
     * dsh-client-ui-plugin-manager). It is a curated static row rather than a
     * catalog command, because no shortcut command opens that panel. Pure so
     * the row shape is testable without a DOM.
     */
    function panelRows(t) {
      const title = t('page.plugins');
      const detail = t('page.panel');
      return [{
        key: 'panel:plugins',
        kind: 'page',
        id: 'plugins',
        title,
        detail,
        keywords: ['plugins', title, detail].join(' '),
        updatedAt: 0,
        order: -1,
        panel: true,
        group: 'group.panels',
      }];
    }

    /**
     * Rows for live file-reference candidates. Pure so the same row shape is
     * used by the debounced lookup and by the recent-files list. `project` is
     * the workspace title (or cwd basename fallback); it stays in `detail`/`keywords` for scoring
     * even though the component renders it as a badge instead of a detail line.
     */
    function fileRows(candidates, sessionId, project) {
      if (!Array.isArray(candidates)) return [];
      const label = project || '';
      const seen = new Set();
      const rows = [];
      for (const entry of candidates) {
        // Only `kind:'file'` can be opened as a dsh-resource://file/... tab;
        // directory candidates are path-completion hints, not openable files.
        if (entry && entry.kind === 'directory') continue;
        const path = entry && entry.path;
        if (typeof path !== 'string' || path === '') continue;
        const key = `file:${sessionId}:${path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          key,
          kind: 'file',
          id: path,
          title: path,
          detail: label,
          keywords: [path, label].join(' '),
          updatedAt: 0,
          sessionId,
          project: label,
          recent: false,
        });
      }
      return rows;
    }

    /** Prepend one opened file to the recent list, deduped by session + path. */
    function pushRecent(recent, entry, limit) {
      if (!entry || typeof entry.path !== 'string' || entry.path === '' || !entry.sessionId) return Array.isArray(recent) ? recent.slice() : [];
      const kept = (Array.isArray(recent) ? recent : []).filter(item =>
        item && !(item.sessionId === entry.sessionId && item.path === entry.path));
      const next = [{ path: entry.path, sessionId: entry.sessionId, project: entry.project || '', ts: Number(entry.ts) || 0 }, ...kept];
      return typeof limit === 'number' && limit > 0 ? next.slice(0, limit) : next;
    }

    /** Newest-first, deduped recent-file rows; the display cap is FILE_LIMIT. */
    function recentFileRows(recent, limit) {
      const entries = Array.isArray(recent) ? recent : [];
      const byKey = new Map();
      for (const entry of entries) {
        if (!entry || typeof entry.path !== 'string' || entry.path === '' || !entry.sessionId) continue;
        const key = `${entry.sessionId}:${entry.path}`;
        const ts = Number(entry.ts) || 0;
        const prev = byKey.get(key);
        if (prev && prev.ts >= ts) continue;
        byKey.set(key, { path: entry.path, sessionId: entry.sessionId, project: entry.project || '', ts });
      }
      const sorted = [...byKey.values()].sort((a, b) => b.ts - a.ts || (a.path < b.path ? -1 : 1));
      const capped = typeof limit === 'number' && limit > 0 ? sorted.slice(0, limit) : sorted;
      return capped.map(entry => ({
        key: `file:${entry.sessionId}:${entry.path}`,
        kind: 'file',
        id: entry.path,
        title: entry.path,
        detail: entry.project,
        keywords: [entry.path, entry.project].join(' '),
        updatedAt: entry.ts,
        sessionId: entry.sessionId,
        project: entry.project,
        recent: true,
        group: 'group.recentFiles',
      }));
    }

    /** Dictionary key for the empty list; files get their own copy. */
    function emptyStateKey(filter, query) {
      const blank = String(query === undefined || query === null ? '' : query).trim() === '';
      if (filter === 'files') return blank ? 'files.hint' : 'files.noResults';
      if (filter === 'pages' && blank) return 'pages.hint';
      return 'empty';
    }

    function relativeTime(ts, now) {
      if (!ts) return '';
      const seconds = Math.max(0, Math.floor((now - ts) / 1000));
      if (seconds < 60) return `${seconds}s`;
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return `${minutes}m`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h`;
      return `${Math.floor(hours / 24)}d`;
    }

    function groupLabel(t, kind, rows) {
      const running = rows.filter(row => row.running === true).length;
      const suffix = kind === 'session' && running > 0 ? ` · ${running}` : '';
      // Recent files reuse kind 'file' (icon, grouping) but get their own title.
      const custom = rows[0] && rows[0].group;
      return (custom ? t(custom) : t(`group.${kind === 'session' ? 'sessions' : kind + 's'}`)) + suffix;
    }

    /**
     * Direction for the closed-palette conversation scroll gesture:
     * Ctrl+K up (-1), Ctrl+J down (+1), 0 for anything else. Same bare-ctrl
     * and IME guards as paletteKey, so an active IME never loses its keys.
     */
    function scrollDirection(event) {
      if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return 0;
      if (event.ctrlKey !== true || event.metaKey || event.altKey || event.shiftKey) return 0;
      const key = String(event.key).toLowerCase();
      if (key === 'k') return -1;
      if (key === 'j') return 1;
      return 0;
    }

    /**
     * Edge jump for the closed-palette conversation scroll gesture:
     * Ctrl+U -> 'top', Ctrl+D -> 'bottom', null for anything else. Same
     * bare-ctrl and IME guards as scrollDirection (v0.1.19).
     */
    function scrollEdge(event) {
      if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return null;
      if (event.ctrlKey !== true || event.metaKey || event.altKey || event.shiftKey) return null;
      const key = String(event.key).toLowerCase();
      if (key === 'u') return 'top';
      if (key === 'd') return 'bottom';
      return null;
    }

    /** Ctrl+I focuses the composer, with the same bare-ctrl and IME guards. */
    function composerFocusKey(event) {
      if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return false;
      if (event.ctrlKey !== true || event.metaKey || event.altKey || event.shiftKey) return false;
      return String(event.key).toLowerCase() === 'i';
    }

    /** Ctrl+- returns to the previous session; browser zoom-out key on US layouts. */
    function previousSessionKey(event) {
      if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return false;
      if (event.ctrlKey !== true || event.metaKey || event.altKey || event.shiftKey) return false;
      return event.key === '-' || event.code === 'Minus';
    }

    /** Most recent MRU entry that is not the current session (v0.1.21). */
    function previousSessionId(recent, current) {
      if (!Array.isArray(recent)) return null;
      for (const id of recent) {
        if (typeof id === 'string' && id !== '' && id !== current) return id;
      }
      return null;
    }

    /**
     * Locate the official conversation scrollport. The anchor is the only
     * trusted target: the fallback derives from official conversation markers
     * (`[data-composer-seat]` / `[data-chat-anchor-key]`), never from
     * event.target, which may be a genui table cell, sidebar row or a card
     * inside another scroll area. Scrolling one of those moves a single row
     * instead of the transcript — the "one table row flashes" symptom (v0.1.18).
     */
    function findScrollport(doc) {
      const anchors = typeof doc.querySelectorAll === 'function'
        ? doc.querySelectorAll('[data-conversation-scroll]') : null;
      if (anchors) {
        for (const node of anchors) if (node.clientHeight > 0) return node;
      } else {
        const explicit = doc.querySelector('[data-conversation-scroll]');
        if (explicit && explicit.clientHeight > 0) return explicit;
      }
      const marker = typeof doc.querySelector === 'function'
        ? doc.querySelector('[data-composer-seat], [data-chat-anchor-key]') : null;
      let node = marker && marker.parentElement;
      while (node && node !== doc.body && node !== doc.documentElement) {
        if (node.clientHeight > 100 && node.scrollHeight > node.clientHeight + 20) {
          const view = doc.defaultView;
          const style = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(node) : null;
          if (!style || /auto|scroll|overlay/.test(style.overflowY)) return node;
        }
        node = node.parentElement;
      }
      return null;
    }

    /**
     * Declare a reading intent to the official chat viewport before scrolling.
     * Dispatches one non-bubbling, non-cancelable synthetic keydown carrying a
     * SCROLL_KEY on the scrollport; synthetic events have no trusted default
     * action, so no real arrow navigation happens. Returns whether it fired.
     */
    function emitReadingIntent(doc, scrollport) {
      const view = doc.defaultView;
      const Ctor = view && view.KeyboardEvent;
      if (typeof Ctor !== 'function' || !scrollport ||
          typeof scrollport.dispatchEvent !== 'function') return false;
      scrollport.dispatchEvent(new Ctor('keydown', {
        key: 'ArrowDown', code: 'ArrowDown', bubbles: false, cancelable: false,
      }));
      return true;
    }

    /**
     * Keyboard decisions for an open palette. Pure: the caller owns the native
     * window listener. Returns whether the event was consumed (so the caller
     * can preventDefault + stopPropagation, making the open palette own input).
     */
    function paletteKey(event, info) {
      // Composition guard matches the host's observeComposition: isComposing,
      // 'Process', and keyCode 229 (older engines / IME where isComposing stays
      // false). Never steal keys from an active IME, or Chinese input breaks.
      // defaultPrevented is deliberately NOT checked: an upstream layer that
      // only calls preventDefault() used to silently disable every palette key.
      if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return false;
      const key = event.key;
      const lower = String(key).toLowerCase();
      const ctrl = event.ctrlKey === true && !event.metaKey && !event.altKey && !event.shiftKey;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const { visible, active, close, choose, cycleFilter, setActive, input, copy, jump } = info;
      const selection = input && typeof input.selectionStart === 'number' && input.selectionStart !== input.selectionEnd;
      let handled = true;
      if (key === 'Escape') close();
      else if (key === 'ArrowDown' || (ctrl && lower === 'j')) {
        if (visible.length) setActive(i => (i + 1) % visible.length);
      } else if (key === 'ArrowUp' || (ctrl && lower === 'k')) {
        if (visible.length) setActive(i => (i - 1 + visible.length) % visible.length);
      } else if (key === 'Enter') choose(visible[active]);
      else if (key === 'Tab') cycleFilter(event.shiftKey ? -1 : 1);
      else if (ctrl && lower === 'h') cycleFilter(-1);
      else if (ctrl && lower === 'l') cycleFilter(1);
      else if (ctrl && lower === 'c' && !selection && typeof copy === 'function') copy(visible[active]);
      // Ctrl+1..9 opens the numbered session directly, no filter/arrow hunting.
      // `jump` returns false when that number has no target, so the key is
      // passed on instead of being swallowed as a dead chord.
      else if (ctrl && /^[1-9]$/.test(key) && typeof jump === 'function') handled = jump(Number(key)) !== false;
      else if ((key === 'ArrowLeft' || key === 'ArrowRight') && plain && input) {
        const caret = input.selectionStart;
        const value = input.value || '';
        if ((key === 'ArrowLeft' && caret === 0) || (key === 'ArrowRight' && caret === value.length)) {
          cycleFilter(key === 'ArrowLeft' ? -1 : 1);
        } else handled = false;
      } else handled = false;
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
        // Also mute later listeners on the same window capture node, so no
        // other layer can react to (and steal focus on) a consumed Escape.
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      }
      return handled;
    }

    // ---------------------------------------------------------------- tiny store
    // Opening the palette always starts at the first row. The component stays
    // mounted while closed (`if (!state.open) return null`), so the active
    // index otherwise survives a close/reopen cycle.
    function nextActiveOnOpen() { return 0; }
    // When the panel appears beneath a stationary pointer, the browser fires
    // mouseover (React's onMouseEnter) on the row under the cursor. Ignore
    // that synthetic hover until a real pointermove happens.
    function allowHoverSelection(locked) { return locked !== true; }

    function createStore(initial) {
      let state = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => state,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        set(next) {
          const value = typeof next === 'function' ? next(state) : next;
          if (value === state) return;
          state = Object.assign({}, state, value);
          for (const listener of [...listeners]) listener();
        },
      };
    }

    // ---------------------------------------------------------------- styles
    const CSS = [
      '.icp-layer{position:fixed;inset:0;z-index:2147483000;display:flex;justify-content:center;align-items:flex-start;padding:min(10vh,96px) 20px 20px;pointer-events:none}',
      '.icp-backdrop{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.35));pointer-events:auto}',
      '.icp-panel{position:relative;pointer-events:auto;box-sizing:border-box;display:flex;flex-direction:column;width:min(720px,100%);max-height:min(640px,78vh,100%);overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 24px 64px rgba(0,0,0,.24);font-family:inherit}',
      '.icp-search{display:flex;align-items:center;gap:12px;padding:16px 20px 12px;flex:none}',
      '.icp-searchIcon{flex:none;width:20px;height:20px;color:var(--dsw-alias-label-secondary)}',
      '.icp-input{flex:1;min-width:0;border:0;outline:none;background:transparent;color:var(--dsw-alias-label-primary);font-size:19px;font-family:inherit}',
      '.icp-input::placeholder{color:var(--dsw-alias-label-secondary)}',
      '.icp-esc{flex:none;padding:2px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.icp-filters{display:flex;gap:4px;padding:0 16px 10px;flex:none;overflow-x:auto}',
      '.icp-filter{padding:6px 14px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:14px;cursor:pointer;white-space:nowrap}',
      '.icp-filter[data-active=true]{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-weight:600}',
      '.icp-list{flex:1;overflow-y:auto;padding:0 8px 8px}',
      '.icp-group{padding:10px 12px 6px;color:var(--dsw-alias-label-secondary);font-size:12.5px}',
      '.icp-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;cursor:pointer;min-height:56px;box-sizing:border-box}',
      // The layer-1 token equals the panel background on the light theme (#fff),
      // so the selected row used to be invisible: ↑/↓ moved active but showed
      // nothing. An inset shadow is a left indicator without shifting layout.
      '.icp-row[data-active=true]{background:var(--dsw-alias-interactive-bg-hover-accent);box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary)}',
      // Jump numbers: a fixed-width leading slot so the first (unumbered,
      // default-selected current) row still lines up with numbered rows.
      // Only session rows after the first get a number; ctrl+<n> opens it.
      '.icp-index{flex:none;width:18px;text-align:right;color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums;opacity:.85}',
      '.icp-index[data-set=true]{color:var(--dsw-alias-state-business-primary);opacity:1;font-weight:600}',
      '.icp-glyph{flex:none;width:20px;height:20px;color:var(--dsw-alias-label-secondary)}',
      '.icp-main{flex:1;min-width:0}',
      '.icp-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;line-height:22px}',
      '.icp-detail{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.icp-right{flex:none;display:flex;align-items:center;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12.5px;font-variant-numeric:tabular-nums}',
      // The right column is content-sized, so a longer relative time ("10m")
      // pushes the whole badge column (and its status dot) to the left, while
      // "3m" leaves it 7px further right. Reserve one fixed, right-aligned
      // slot for the time so the badge column keeps the same x on every row.
      // tabular-nums only equalizes digit width, not digit count.
      '.icp-time{width:32px;flex:none;text-align:right}',
      // A subtle border (not a layer background) keeps the badge capsule
      // identical on every row: layer-1/2/3 are all #fff in the light theme,
      // so a background-colored pill used to be invisible on normal rows and
      // suddenly appear on the selected row's accent background, making the
      // status column look misaligned.
      '.icp-badge{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-brand-primary);font-size:12px;line-height:18px;box-sizing:border-box}',
      '.icp-badge[data-tone=current]{color:var(--dsw-alias-label-secondary)}',
      '.icp-badge[data-tone=unread]{color:var(--dsw-alias-state-success-primary)}',
      '.icp-badge[data-tone=pending]{color:var(--dsw-alias-state-warn-primary)}',
      '.icp-badge[data-tone=error]{color:var(--dsw-alias-state-error-primary)}',
      // Neutral project badge: distinguishes a file's owning project from the
      // colored session-state badges, and ellipsizes long cwd basenames.
      '.icp-badge[data-tone=project]{color:var(--dsw-alias-label-secondary);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.icp-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-brand-primary)}',
      '.icp-dot[data-tone=unread]{background:var(--dsw-alias-state-success-primary)}',
      '.icp-dot[data-tone=pending]{background:var(--dsw-alias-state-warn-primary)}',
      '.icp-dot[data-tone=error]{background:var(--dsw-alias-state-error-primary)}',
      // Sidebar reveal highlight: keyed off the host's stable data-row-key,
      // never off a CSS Modules hash class. An inset ring changes no layout.
      '[data-row-key][data-icp-locate="true"]{box-shadow:inset 0 0 0 2px var(--dsw-alias-state-business-primary)}',
      '.icp-empty{padding:36px 12px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:14px}',
      '.icp-empty-hint{margin-top:8px;font-size:12.5px;opacity:.75}',
      '.icp-footer{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px;flex:none}',
      '.icp-key{display:inline-block;min-width:18px;padding:1px 5px;margin-right:5px;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;text-align:center;font-size:11px}',
      '.icp-spacer{flex:1}',
      '.icp-toggle{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}',
    ].join('\n');

    function installStyles() {
      if (typeof document === 'undefined') return () => {};
      const existing = document.querySelector(`style[${STYLE_ATTR}]`);
      if (existing !== null) return () => {};
      const tag = document.createElement('style');
      tag.setAttribute(STYLE_ATTR, '');
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return () => tag.remove();
    }

    // ---------------------------------------------------------------- icons
    const PATHS = {
      search: 'M9 3a6 6 0 1 0 3.7 10.7l4.3 4.3 1.4-1.4-4.3-4.3A6 6 0 0 0 9 3zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
      session: 'M4 4h16v12H8l-4 4V4zm2 2v9.2L7.2 14H18V6H6z',
      workspace: 'M3 5h7l2 2h9v12H3V5zm2 2v10h14V9h-8l-2-2H5z',
      file: 'M6 2h8l4 4v16H6V2zm2 2v16h8V7h-3V4H8z',
      action: 'M13 2L4 14h6l-1 8 9-12h-6l1-8z',
      page: 'M3 4h18v16H3V4zm2 2v12h14V6H5zm2 2h10v2H7V8zm0 4h7v2H7v-2z',
    };
    function Glyph(props) {
      return h('svg', { className: props.className, viewBox: '0 0 24 24', width: 20, height: 20, fill: 'currentColor', 'aria-hidden': 'true' },
        h('path', { d: PATHS[props.kind] || PATHS.session }));
    }

    // ---------------------------------------------------------------- component
    function Palette(props) {
      // `inject.hooks` reaches the component as bound `use<Name>` hooks, so the
      // raw store is passed through as a plain member as well.
      const store = props.paletteStore || (props.hooks && props.hooks.palette);
      const actions = props.actions;
      const t = props.t;
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null;
      const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
      const [active, setActive] = useState(0);
      const [includeSubagents, setIncludeSubagents] = useState(false);
      const [files, setFiles] = useState([]);
      const [now, setNow] = useState(Date.now());
      const inputRef = useRef(null);
      const layerRef = useRef(null);
      const restoreRef = useRef(null);
      const lastOpen = useRef(false);
      const hoverLock = useRef(false);

      const sessionsSnapshot = useSyncExternalStore(
        actions.subscribeSessions, actions.sessionsSnapshot, actions.sessionsSnapshot);
      const workspacesSnapshot = useSyncExternalStore(
        actions.subscribeWorkspaces, actions.workspacesSnapshot, actions.workspacesSnapshot);
      const catalog = useSyncExternalStore(
        actions.subscribeCatalog, actions.catalogSnapshot, actions.catalogSnapshot);
      // Live `settings.section` slot entries drive the Pages filter and are
      // re-read when a plugin registers a section or the locale changes.
      const sectionsSnapshot = useSyncExternalStore(
        actions.subscribeSections, actions.sectionsSnapshot, actions.sectionsSnapshot);
      // `sessionStatus` is a root-scope hook provided by the renderer's standard
      // props; its snapshot is Map<SessionId, {running, pendingInteraction,
      // completionUnread}>. Guard against hosts/slots that do not provide it.
      const statusSnapshot = typeof props.useSessionStatus === 'function' ? props.useSessionStatus(s => s) : new Map();
      // Bumping this snapshot re-runs buildRows when an api-session/error arrives.
      const errorSeq = useSyncExternalStore(actions.subscribeErrors, actions.errorsSnapshot, actions.errorsSnapshot);
      // A file opened through the palette is recorded in a page-level recent
      // list; its seq drives the empty-query view of the Files filter.
      const recentSeq = useSyncExternalStore(actions.subscribeRecent, actions.recentSnapshot, actions.recentSnapshot);
      const recentRows = useMemo(() => actions.recentRows(), [recentSeq]);
      // Sessions opened through the palette drive the MRU priority tier.
      const recentSessionSeq = useSyncExternalStore(
        actions.subscribeRecentSessions, actions.recentSessionsSnapshot, actions.recentSessionsSnapshot);

      const rows = useMemo(() => actions.buildRows(state.filter, {
        sessions: sessionsSnapshot,
        workspaces: workspacesSnapshot,
        catalog,
        sections: sectionsSnapshot,
        statusSnapshot,
        includeSubagents,
        files,
        query: state.query,
        recentRows,
        recentSessionIds: actions.recentSessionIds(),
        now,
        errorSessionIds: actions.errorSessionIds,
      }), [state.filter, state.query, sessionsSnapshot, workspacesSnapshot, catalog, sectionsSnapshot, statusSnapshot, errorSeq, recentSeq, recentRows, recentSessionSeq, includeSubagents, files, now]);
      const visible = useMemo(() => rankRows(rows, state.query, actions.limitFor(state.filter)), [rows, state.query, state.filter]);
      // Numbered session jump: first row stays unnumbered (it is the default
      // selection), the following session rows get 1..9 in visible order.
      const jumpRows = useMemo(() => jumpTargets(visible), [visible]);
      const jumpNumbers = useMemo(() => new Map(jumpRows.map((row, index) => [row.key, index + 1])), [jumpRows]);

      // `state.open` is a dependency: opening (not just changing query/filter)
      // resets the selection, so Cmd+K / Cmd+Shift+P always land on row 0.
      useEffect(() => { setActive(nextActiveOnOpen); }, [state.open, state.query, state.filter, visible.length]);
      useEffect(() => {
        if (state.open && !lastOpen.current) {
          restoreRef.current = document.activeElement;
          hoverLock.current = true;
          setNow(Date.now());
          setIncludeSubagents(false);
          const timer = setTimeout(() => { if (inputRef.current) inputRef.current.focus(); }, 0);
          lastOpen.current = true;
          return () => clearTimeout(timer);
        }
        if (!state.open && lastOpen.current) {
          lastOpen.current = false;
          const target = restoreRef.current;
          if (target && typeof target.focus === 'function') setTimeout(() => target.focus(), 0);
        }
        return undefined;
      }, [state.open]);

      // Live file-reference lookup, debounced and cancellable.
      useEffect(() => {
        if (!state.open || state.filter === 'sessions' || state.filter === 'workspaces' || state.filter === 'actions' || state.filter === 'pages') return undefined;
        const query = state.query.trim();
        if (query === '') { setFiles([]); return undefined; }
        const controller = new AbortController();
        const timer = setTimeout(() => {
          actions.lookupFiles(query, controller.signal).then(result => {
            if (!controller.signal.aborted) setFiles(result);
          }).catch(() => { if (!controller.signal.aborted) setFiles([]); });
        }, 220);
        return () => { clearTimeout(timer); controller.abort(); };
      }, [state.open, state.filter, state.query]);

      const close = useCallback(() => actions.close(), [actions]);
      const choose = useCallback((row) => {
        if (row === undefined) return;
        actions.execute(row);
        close();
      }, [actions, close]);
      const cycleFilter = useCallback((delta) => {
        const index = FILTERS.indexOf(state.filter);
        const next = (index + delta + FILTERS.length) % FILTERS.length;
        actions.setFilter(FILTERS[next]);
      }, [state.filter, actions]);

      // A native window-level capture listener (v0.1.5), not React's synthetic
      // onKeyDown, not the Portal handler, and not document capture: window
      // capture runs before every document capture handler, so a document-level
      // IME guard or Escape handler can no longer silently swallow palette keys.
      // The open palette owns input (aria-modal + data-shortcut-modal=palette),
      // and consumed events stop here. Unhandled keys, including Cmd+Shift+P /
      // Cmd+K, still bubble on to the host shortcuts in window bubble.
      useEffect(() => {
        if (!state.open) return undefined;
        const listener = event => {
          try {
            paletteKey(event, {
              visible, active, close, choose, cycleFilter, setActive,
              input: inputRef.current, copy: actions.copySessionId,
              jump: number => {
                const target = jumpRows[number - 1];
                if (target === undefined) return false;
                choose(target);
                return true;
              },
            });
          } catch (error) {
            console.warn('[palette] key handler failed', error);
          }
        };
        window.addEventListener('keydown', listener, true);
        return () => window.removeEventListener('keydown', listener, true);
      }, [state.open, visible, active, close, choose, cycleFilter, actions, jumpRows]);

      // Focus fallback for the "first Escape only stops the caret" case: when
      // browser UI / a native IME takes focus away without ever delivering a
      // DOM keydown, focus leaving the layer is the only signal we get. Only
      // focusout whose target is inside the layer counts — opening the palette
      // blurs the previously focused element, which is outside the layer.
      // close() restores focus via restoreRef after this listener is removed,
      // so there is no close → focus → focusout loop.
      useEffect(() => {
        if (!state.open) return undefined;
        const onFocusOut = event => {
          const layer = layerRef.current;
          if (!layer || !layer.contains(event.target)) return;
          const next = event.relatedTarget;
          if (next && layer.contains(next)) return;
          close();
        };
        document.addEventListener('focusout', onFocusOut, true);
        return () => document.removeEventListener('focusout', onFocusOut, true);
      }, [state.open, close]);

      if (!state.open) return null;

      const groups = [];
      let currentKind = '';
      let currentGroup = '';
      visible.forEach((row, index) => {
        const group = row.group || '';
        if (row.kind !== currentKind || group !== currentGroup) {
          currentKind = row.kind;
          currentGroup = group;
          const kindRows = visible.filter(item => item.kind === row.kind && (item.group || '') === group);
          // Unique per group boundary: keying only by kind collides when rows of
          // different kinds interleave, and React leaves stale headers behind on
          // a filter switch (duplicate keys break reconciliation). Custom groups
          // (recent files, settings sections) split a kind into sub-sections.
          groups.push(h('div', { className: 'icp-group', key: `group:${row.kind}:${group}:${index}` },
            groupLabel(t, row.kind, kindRows)));
        }
        const badges = [];
        if (row.running) badges.push(h('span', { className: 'icp-badge', key: 'running', 'data-tone': 'running' },
          h('span', { className: 'icp-dot' }), t('badge.running')));
        else if (row.current) badges.push(h('span', { className: 'icp-badge', key: 'current', 'data-tone': 'current' }, t('badge.current')));
        if (row.failed) badges.push(h('span', { className: 'icp-badge', key: 'error', 'data-tone': 'error' },
          h('span', { className: 'icp-dot', 'data-tone': 'error' }), t('badge.error')));
        if (row.pending) badges.push(h('span', { className: 'icp-badge', key: 'pending', 'data-tone': 'pending' },
          h('span', { className: 'icp-dot', 'data-tone': 'pending' }), t('badge.pending')));
        if (row.unread) badges.push(h('span', { className: 'icp-badge', key: 'unread', 'data-tone': 'unread' },
          h('span', { className: 'icp-dot', 'data-tone': 'unread' }), t('badge.unread')));
        if (row.kind === 'file' && row.project) badges.push(h('span', { className: 'icp-badge', key: 'project', 'data-tone': 'project' }, row.project));
        groups.push(h('div', {
          key: row.key,
          className: 'icp-row',
          'data-active': index === active ? 'true' : 'false',
          role: 'option',
          'aria-selected': index === active ? 'true' : 'false',
          onMouseEnter: () => { if (allowHoverSelection(hoverLock.current)) setActive(index); },
          onClick: () => choose(row),
        },
          h('span', { className: 'icp-index', 'data-set': jumpNumbers.has(row.key) ? 'true' : 'false' },
            jumpNumbers.has(row.key) ? String(jumpNumbers.get(row.key)) : ''),
          h(Glyph, { className: 'icp-glyph', kind: row.kind }),
          h('div', { className: 'icp-main' },
            h('div', { className: 'icp-title' }, row.title),
            row.detail && row.kind !== 'file' ? h('div', { className: 'icp-detail' }, row.detail) : null),
          h('div', { className: 'icp-right' },
            badges,
            h('span', { key: 'time', className: 'icp-time' }, row.updatedAt ? relativeTime(row.updatedAt, now) : ''))));
      });

      const subagentCount = actions.subagentCount(sessionsSnapshot);
      const emptyKey = emptyStateKey(state.filter, state.query);
      const body = h('div', {
        ref: layerRef,
        className: 'icp-layer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('command.openAll'),
        'data-shortcut-modal': 'palette',
        onMouseMove: () => { hoverLock.current = false; },
      },
        h('div', { className: 'icp-backdrop', onClick: close }),
        h('div', { className: 'icp-panel' },
          h('div', { className: 'icp-search' },
            h(Glyph, { className: 'icp-searchIcon', kind: 'search' }),
            h('input', {
              ref: inputRef,
              className: 'icp-input',
              placeholder: t('search.placeholder'),
              value: state.query,
              role: 'combobox',
              'aria-expanded': 'true',
              'aria-controls': 'icp-listbox',
              onChange: event => actions.setQuery(event.target.value),
            }),
            h('span', { className: 'icp-esc' }, 'Esc')),
          h('div', { className: 'icp-filters' },
            FILTERS.map(filter => h('button', {
              key: filter,
              type: 'button',
              className: 'icp-filter',
              'data-active': state.filter === filter ? 'true' : 'false',
              onClick: () => actions.setFilter(filter),
            }, t(`filter.${filter}`)))),
          h('div', { className: 'icp-list', id: 'icp-listbox', role: 'listbox' },
            groups.length === 0
              ? h('div', { className: 'icp-empty' },
                h('div', null, t(emptyKey)),
                emptyKey === 'files.hint' ? h('div', { className: 'icp-empty-hint' }, t('files.hintDetail')) : null,
                emptyKey === 'pages.hint' ? h('div', { className: 'icp-empty-hint' }, t('pages.hintDetail')) : null)
              : groups),
          // Only chord/combination keys are advertised in the footer: arrow,
          // Enter and Esc keys still work, but plain-key hints are noise.
          h('div', { className: 'icp-footer' },
            h('span', null, h('span', { className: 'icp-key' }, 'Ctrl+K'), h('span', { className: 'icp-key' }, 'Ctrl+J'), t('footer.up')),
            h('span', null, h('span', { className: 'icp-key' }, 'Ctrl+H'), h('span', { className: 'icp-key' }, 'Ctrl+L'), t('footer.filter')),
            h('span', null, h('span', { className: 'icp-key' }, 'Ctrl+C'), t('footer.copy')),
            jumpRows.length > 0 ? h('span', null, h('span', { className: 'icp-key' }, 'Ctrl+1…9'), t('footer.jump')) : null,
            h('span', { className: 'icp-spacer' }),
            subagentCount > 0 ? h('button', {
              type: 'button', className: 'icp-toggle',
              onClick: () => setIncludeSubagents(value => !value),
            }, includeSubagents ? t('footer.hideSubagents') : t('footer.subagents').replace('%n', String(subagentCount))) : null)));

      return Portal !== null ? h(Portal, null, body) : body;
    }

    /* Cordis 0.4 renamed associated service keys from `remote.fileReferences`
       to `remote:fileReferences` (the old spelling is only a transition
       compatibility shim there; older hosts do not know the colon form).
       Resolve the service through `ctx.get` at lookup time instead of
       declaring a version-specific `inject` key, so the palette keeps its
       Files lookup on both 0.2/0.3 and 0.4+. */
    function fileReferencesOf(ctx) {
      if (!ctx || typeof ctx.get !== 'function') return undefined;
      return ctx.get('remote:fileReferences') || ctx.get('remote.fileReferences');
    }

    // ---------------------------------------------------------------- plugin
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'imroc-palette: dictionaries');
      ctx.effect(() => installStyles(), 'imroc-palette: styles');
      const t = ctx.locale.bind(NS);
      const store = createStore({ open: false, filter: 'all', query: '' });
      const sessions = ctx.get('sessions');
      const workspaces = ctx.get('workspaces');
      const shortcuts = ctx.get('shortcuts');
      const uiWorkspace = ctx.get('uiWorkspace');
      const sidebarRight = ctx.get('sidebarRight');
      const remote = ctx.get('remote');
      const slots = ctx.get('slots');

      // Live settings-section entries, projected the same way as the official
      // settings shell (slots.entries('settings.section') ordered by `order`).
      // `slots` and `locale` are already injected: zero manifest change.
      const sectionCache = { version: null, revision: null, rows: [] };
      const sectionsSnapshot = () => {
        if (!slots || typeof slots.entries !== 'function') return sectionCache.rows;
        const version = typeof slots.getVersion === 'function' ? slots.getVersion('settings.section') : -1;
        const localeState = typeof ctx.locale.getSnapshot === 'function' ? ctx.locale.getSnapshot() : null;
        const revision = localeState && localeState.revision !== undefined ? localeState.revision : -1;
        if (sectionCache.version === version && sectionCache.revision === revision) return sectionCache.rows;
        sectionCache.version = version;
        sectionCache.revision = revision;
        sectionCache.rows = slots.entries('settings.section').map(entry => {
          const options = entry && entry.options ? entry.options : {};
          const label = typeof options.label === 'function' ? options.label() : options.label;
          return { id: options.id || '', order: options.order || 0, label: typeof label === 'string' ? label : '' };
        }).filter(item => item.id !== '');
        return sectionCache.rows;
      };
      const subscribeSections = listener => {
        const offSlots = slots && typeof slots.subscribe === 'function'
          ? slots.subscribe('settings.section', listener) : () => {};
        const offLocale = typeof ctx.locale.subscribe === 'function' ? ctx.locale.subscribe(listener) : () => {};
        return () => {
          if (typeof offSlots === 'function') offSlots();
          if (typeof offLocale === 'function') offLocale();
        };
      };

      // rc.5 does not project `api-session/error` into useSessionStatus: the
      // UiSession status map only has running/pendingInteraction/completionUnread,
      // and the error ends up in the session-scoped `lastAgentError` instead.
      // Keep an equivalent page-level transient set, cleared when the session
      // runs again (rc.5 has no error-clear event) or on refresh. `remote` is
      // already injected, so this adds no inject/manifest change.
      const errorSessionIds = new Set();
      const errorStore = createStore({ seq: 0 });
      ctx.effect(() => {
        if (!remote || typeof remote.$on !== 'function') return () => {};
        const onError = remote.$on('api-session/error', sessionId => {
          if (errorSessionIds.has(sessionId)) return;
          errorSessionIds.add(sessionId);
          errorStore.set(state => ({ seq: state.seq + 1 }));
        });
        const onStatus = remote.$on('api-session/status', (sessionId, running) => {
          if (running !== true || !errorSessionIds.delete(sessionId)) return;
          errorStore.set(state => ({ seq: state.seq + 1 }));
        });
        return () => {
          if (typeof onError === 'function') onError();
          if (typeof onStatus === 'function') onStatus();
        };
      }, 'imroc-palette: session error relay');

      // Recent files are a page-level transient list: files opened through the
      // palette (execute -> openResource) are recorded here and shown when the
      // Files filter has no query. No Host storage, no new inject, refresh clears.
      const recentFiles = [];
      const recentStore = createStore({ seq: 0 });
      // MRU of sessions opened through the palette (page-level, like recentFiles).
      const recentSessions = [];
      const recentSessionStore = createStore({ seq: 0 });

      const labelOf = basenameOf;
      const currentSessionId = (snapshot) => {
        for (const id of snapshot.ids || []) {
          const row = snapshot.byId[id];
          if (row !== undefined && row.retainedBy && row.retainedBy.mainView > 0) return id;
        }
        return undefined;
      };
      const fileAddress = (sessionId, path) => {
        const segment = value => encodeURIComponent(value).replace(/%3A/giu, ':');
        const normalized = String(path).replace(/\\/gu, '/').replace(/^(?:\.\/)+/u, '');
        return `dsh-resource://file/session/${segment(sessionId)}/${normalized.split('/').map(segment).join('/')}`;
      };

      const actions = {
        sessionsSnapshot: () => sessions ? sessions.list.getSnapshot() : { ids: [], byId: {} },
        subscribeSessions: listener => sessions ? sessions.list.subscribe(listener) : () => {},
        workspacesSnapshot: () => workspaces ? workspaces.list.getSnapshot() : { items: [], archivedSessionIds: [], pinnedSessionIds: [] },
        subscribeWorkspaces: listener => workspaces ? workspaces.list.subscribe(listener) : () => {},
        catalogSnapshot: () => shortcuts ? shortcuts.catalog.getSnapshot() : [],
        subscribeCatalog: listener => shortcuts ? shortcuts.catalog.subscribe(listener) : () => {},
        sectionsSnapshot,
        subscribeSections,
        errorsSnapshot: () => errorStore.getSnapshot(),
        subscribeErrors: listener => errorStore.subscribe(listener),
        recentSnapshot: () => recentStore.getSnapshot(),
        subscribeRecent: listener => recentStore.subscribe(listener),
        recentRows: () => recentFileRows(recentFiles, FILE_LIMIT),
        recentSessionsSnapshot: () => recentSessionStore.getSnapshot(),
        subscribeRecentSessions: listener => recentSessionStore.subscribe(listener),
        recentSessionIds: () => recentSessions.slice(),
        recordRecentSession(id) {
          const next = pushRecentSession(recentSessions, id, SESSION_RECENT_LIMIT);
          recentSessions.length = 0;
          recentSessions.push(...next);
          recentSessionStore.set(state => ({ seq: state.seq + 1 }));
        },
        recordRecent(row) {
          if (!row || row.kind !== 'file' || !row.sessionId || typeof row.id !== 'string' || row.id === '') return;
          const next = pushRecent(recentFiles, {
            path: row.id,
            sessionId: row.sessionId,
            project: row.project || '',
            ts: Date.now(),
          }, RECENT_LIMIT);
          recentFiles.length = 0;
          recentFiles.push(...next);
          recentStore.set(state => ({ seq: state.seq + 1 }));
        },
        errorSessionIds,
        /**
         * Copy the selected session's id through the built-in context-menu
         * action (`session.id/copy`): it owns writeClipboard (Clipboard API ->
         * execCommand fallback) and the official localized toast. Falls back to
         * a plain clipboard write if the menu service is unavailable.
         */
        copySessionId(row) {
          if (!row || row.kind !== 'session' || typeof row.id !== 'string' || row.id === '') return false;
          const menus = ctx.get('contextMenus');
          if (menus && typeof menus.resolve === 'function') {
            try {
              const snapshot = actions.sessionsSnapshot();
              const entry = snapshot.byId ? snapshot.byId[row.id] : undefined;
              const displayTitle = entry ? String(entry.displayTitle ?? entry.title ?? '') : String(row.title || '');
              const resolution = menus.resolve({ kind: 'session', value: { sessionId: row.id, displayTitle } });
              const item = resolution.source.getSnapshot().find(candidate => candidate.id === COPY_SESSION_ACTION_ID);
              if (item && item.disabled !== true) { resolution.select(COPY_SESSION_ACTION_ID); return true; }
              resolution.dispose();
            } catch (error) {
              console.warn('[palette] copy session id failed', error);
            }
          }
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            void Promise.resolve(navigator.clipboard.writeText(row.id))
              .catch(error => console.warn('[palette] clipboard write failed', error));
            return true;
          }
          return false;
        },
        setQuery: query => store.set({ query }),
        setFilter: filter => store.set({ filter }),
        close: () => store.set({ open: false, query: '' }),
        limitFor: filter => filter === 'all' ? SESSION_LIMIT : filter === 'sessions' ? SESSION_LIMIT : filter === 'workspaces' ? WORKSPACE_LIMIT : filter === 'actions' ? ACTION_LIMIT : filter === 'pages' ? PAGE_LIMIT : FILE_LIMIT,
        subagentCount: snapshot => Object.keys(snapshot.byId || {}).filter(id => snapshot.byId[id].origin === 'subagent').length,
        buildRows(filter, input) {
          const out = [];
          if (filter === 'all' || filter === 'sessions') {
            out.push(...orderSessions(input.sessions, {
              archivedSessionIds: input.workspaces.archivedSessionIds,
              currentSessionId: currentSessionId(input.sessions),
              includeSubagents: input.includeSubagents,
              workspaceLabel: labelOf,
              status: input.statusSnapshot,
              errorSessionIds: input.errorSessionIds,
              recentSessionIds: input.recentSessionIds,
            }));
          }
          if (filter === 'all' || filter === 'workspaces') {
            out.push(...orderWorkspaces(input.workspaces, input.sessions));
          }
          if (filter === 'all' || filter === 'actions') {
            out.push(...orderActions(input.catalog, [COMMAND_ALL, COMMAND_SESSIONS]));
          }
          // Pages live in their own filter only: `all` is capped by SESSION_LIMIT
          // and would otherwise hide them behind a long session list, changing
          // the established default view (same reasoning as recent files).
          if (filter === 'pages') {
            out.push(...panelRows(t));
            out.push(...settingsSectionRows(input.sections, t('page.settingsSection')));
          }
          if (filter === 'files' && String(input.query || '').trim() === '') {
            // Empty-query Files view: recent files opened through the palette.
            out.push(...(input.recentRows || []));
          } else if (filter === 'all' || filter === 'files') {
            out.push(...(input.files || []));
          }
          return out;
        },
        lookupFiles(query, signal) {
          const snapshot = actions.sessionsSnapshot();
          const sessionId = currentSessionId(snapshot);
          const fileReferences = fileReferencesOf(ctx);
          const list = fileReferences ? fileReferences.list : undefined;
          if (typeof list !== 'function' || sessionId === undefined) return Promise.resolve([]);
          return Promise.resolve(list(sessionId, query, signal)).then(result => {
            const candidates = fileCandidates(result);
            const project = projectLabel(actions.workspacesSnapshot(), sessionId,
              snapshot.byId[sessionId] && snapshot.byId[sessionId].cwd);
            return fileRows(candidates.slice(0, FILE_LIMIT), sessionId, project);
          });
        },
        /**
         * Reveal a just-opened session in the host sidebar: expand its
         * workspace group if the row is hidden behind an overflow, scroll the
         * host's own scrollport to it, and leave a short-lived ring so the
         * user can see where it went. Everything is keyed off the host's
         * stable `data-row-key` attribute; no CSS Modules hash class is used.
         */
        revealSession(sessionId) {
          if (typeof document === 'undefined') return;
          const rowKey = `session:${sessionId}`;
          const wsId = workspaceOfSession(actions.workspacesSnapshot(), sessionId);
          for (const el of document.querySelectorAll('[data-icp-locate="true"]')) {
            el.removeAttribute('data-icp-locate');
          }
          const attempt = (tries) => {
            const el = document.querySelector(`[data-row-key="${rowKey}"]`);
            if (!el && tries > 0) {
              if (wsId !== undefined) {
                // The host hides rows behind a watermark when a workspace has
                // many sessions; its official reveal path raises that watermark
                // via internal state we cannot set, so click the overflow button.
                const overflow = document.querySelector(`[data-row-key="overflow:${wsId}"]`);
                if (overflow && typeof overflow.click === 'function') overflow.click();
                // A collapsed group renders no session rows at all. aria-expanded
                // lives on the workspace row: only click it when collapsed, or
                // we would fold an already-expanded group back up.
                const group = document.querySelector(`[data-row-key="workspace:${wsId}"]`);
                if (group && group.getAttribute('aria-expanded') === 'false' && typeof group.click === 'function') {
                  group.click();
                }
              }
              setTimeout(() => attempt(tries - 1), 60);
              return;
            }
            if (!el) return;
            if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
            el.setAttribute('data-icp-locate', 'true');
            setTimeout(() => el.removeAttribute('data-icp-locate'), 1600);
          };
          // Let openSession's React update (and its group-expansion effect) land.
          setTimeout(() => attempt(3), 0);
        },
        /**
         * `settings.open` only opens the shell's default section; the official
         * `openSettings(sectionId)` is an owner prop of the single
         * `settings.launcher` seat, not a service the palette can call. Select
         * the section by clicking its nav row after the dialog mounts. The nav
         * has no stable data-* hook, so match the same localized label we got
         * from the slot registration. Best effort: if the row is gone, the
         * settings dialog still opens on its default section.
         */
        openSettingsSection(id, label) {
          if (typeof document === 'undefined' || !label) return;
          const attempt = (tries) => {
            const dialog = document.querySelector('[data-shortcut-modal="settings"]');
            const buttons = dialog ? dialog.querySelectorAll('nav button') : [];
            for (const button of buttons) {
              const text = (button.textContent || '').trim();
              if (text === label && typeof button.click === 'function') { button.click(); return; }
            }
            if (tries > 0) setTimeout(() => attempt(tries - 1), 60);
          };
          setTimeout(() => attempt(3), 0);
        },
        execute(row) {
          try {
            if (row.kind === 'session') {
              uiWorkspace.openSession(row.id);
              actions.recordRecentSession(row.id);
              actions.revealSession(row.id);
            }
            else if (row.kind === 'workspace') void Promise.resolve(uiWorkspace.openWorkspace(row.id)).catch(error => console.warn('[palette] open workspace failed', error));
            else if (row.kind === 'file' && sidebarRight) {
              sidebarRight.openResource(fileAddress(row.sessionId, row.id));
              actions.recordRecent(row);
            }
            else if (row.kind === 'action' && shortcuts && shortcuts.registry) {
              shortcuts.registry.invoke(row.id, { target: document.activeElement, region: 'page', modal: null });
            }
            else if (row.kind === 'page' && row.panel === true) {
              // `pluginNavigation` is reflect-provided by the plugin-manager
              // main slot, so it can be briefly absent; fall back to the layout
              // service's own selectPanel (same 'plugins' main key).
              const navigation = ctx.get('pluginNavigation');
              if (navigation && typeof navigation.openList === 'function') navigation.openList();
              else {
                const layout = ctx.get('layout');
                if (layout && typeof layout.selectPanel === 'function') layout.selectPanel('plugins');
              }
            }
            else if (row.kind === 'page' && shortcuts && shortcuts.registry) {
              shortcuts.registry.invoke('settings.open', { target: document.activeElement, region: 'page', modal: null });
              actions.openSettingsSection(row.sectionId, row.title);
            }
          } catch (error) {
            console.warn('[palette] action failed', error);
          }
        },
      };

      // rc.5 has no "recently opened" data plane: sessions.list rows carry no
      // openedAt / visit order, and `updatedAt` is the last human prompt, not
      // an open. The official current-session check is `retainedBy.mainView > 0`
      // (dsh-client-ui-workspace/src/client/shortcuts.ts), and `publishRetention`
      // pushes every main-view switch through `sessions.list.subscribe`, so
      // diffing that id is the closest thing to an "opened" event and covers
      // sidebar / official search / palette alike. Seed with the id already in
      // the main view at startup. Still page-level transient like recentFiles;
      // execute() records its own row too, and pushRecentSession dedupes.
      ctx.effect(() => {
        let lastMainViewId = currentSessionId(actions.sessionsSnapshot());
        if (lastMainViewId !== undefined) actions.recordRecentSession(lastMainViewId);
        return actions.subscribeSessions(() => {
          const id = currentSessionId(actions.sessionsSnapshot());
          if (id === lastMainViewId) return;
          lastMainViewId = id;
          if (id !== undefined) actions.recordRecentSession(id);
        });
      }, 'imroc-palette: main-view session MRU');

      // With the palette closed, Ctrl+K / Ctrl+J scroll the active session,
      // Ctrl+U / Ctrl+D jump to its edges, Ctrl+I focuses the composer and
      // Ctrl+- returns to the previous session without opening the palette.
      // A window-capture listener runs before any
      // focused input/textarea, so the gesture works even with the caret in
      // the composer; the official scrollport and composer both have stable
      // data attributes (no CSS Modules hash classes).
      ctx.effect(() => {
        const consume = event => {
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        };
        const listener = event => {
          if (store.getSnapshot().open) return;
          if (typeof document === 'undefined') return;
          // A host dialog only owns these keys while focus is actually inside
          // it: a persistent/empty data-shortcut-modal attribute (drawer-mode
          // sidebar, hidden dialog) must not disable the gesture page-wide.
          const modal = document.querySelector('[data-shortcut-modal]');
          if (modal && modal.getAttribute('data-shortcut-modal') !== 'palette' &&
              modal.clientHeight > 0 && modal.contains(document.activeElement)) return;
          if (composerFocusKey(event)) {
            const input = document.querySelector('[data-composer-input]');
            if (!input || input.getBoundingClientRect().height === 0) return;
            if (typeof input.focus === 'function') input.focus();
            consume(event);
            return;
          }
          if (previousSessionKey(event)) {
            // MRU is a deduped, newest-first list of opened sessions, so the
            // first entry that is not the current one is "the previous one".
            // execute() reuses the palette's own session path (openSession +
            // recordRecentSession + revealSession) and records the target,
            // which makes a second Ctrl+- return to where we came from.
            // Consume even with no history: Ctrl+- is the browser zoom-out key
            // and must not zoom the page when there is nowhere to go back to.
            const id = previousSessionId(actions.recentSessionIds(),
              currentSessionId(actions.sessionsSnapshot()));
            if (id !== null) actions.execute({ kind: 'session', id });
            consume(event);
            return;
          }
          const dir = scrollDirection(event);
          const edge = scrollEdge(event);
          if (dir === 0 && edge === null) return;
          const scrollport = findScrollport(document);
          if (!scrollport) return;
          // The host's useChatViewport pins the transcript to a reading anchor
          // (and to the tail while the session is running). Its onIntent listens
          // for READING_INTENTS on the scrollport and only counts keydown with
          // SCROLL_KEYS (arrows / PageUp/Down / Home/End / Space) as a reading
          // gesture; none of our bare-Ctrl scroll keys are in that set. Without
          // an intent, scrolling is visually cancelled by the host's reclaim/follow in the
          // next frame — exactly "one row flashes, nothing scrolls", and why a
          // mouse click (pointerdown, also a READING_INTENT) made it work again.
          // Emit a non-bubbling, non-cancelable scroll key on the scrollport so
          // the official viewport releases its pin before we scroll. Our own
          // window-capture listener ignores this synthetic key as well.
          emitReadingIntent(document, scrollport);
          const reduced = typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          const behavior = reduced ? 'auto' : 'smooth';
          if (edge !== null) {
            // Land exactly on the transcript edges: the floor is
            // scrollHeight - clientHeight, not scrollHeight. Equivalent to
            // Home/End without moving the caret or the focus.
            const top = edge === 'top' ? 0 : Math.max(0, scrollport.scrollHeight - scrollport.clientHeight);
            if (typeof scrollport.scrollTo === 'function') scrollport.scrollTo({ top, behavior });
            else scrollport.scrollTop = top;
          } else {
            const step = Math.max(120, Math.round(scrollport.clientHeight * 0.6));
            if (typeof scrollport.scrollBy === 'function') {
              scrollport.scrollBy({ top: dir * step, behavior });
            } else {
              scrollport.scrollTop += dir * step;
            }
          }
          consume(event);
        };
        window.addEventListener('keydown', listener, true);
        return () => window.removeEventListener('keydown', listener, true);
      }, 'imroc-palette: conversation scroll');

      const toggle = filter => {
        const state = store.getSnapshot();
        if (state.open && (filter === undefined || state.filter === filter)) actions.close();
        else store.set({ open: true, filter: filter || 'all', query: '' });
      };

      ctx.slots.inject('shell.overlay', () => {
        // Registration is best effort: a future official command occupying
        // Mod+Shift+Comma would make `register` throw, and an exception escaping
        // this slot factory fails the Cordis fiber and unloads this whole client
        // half (panel, dictionary and styles). Fall back to a running palette
        // without the catalog command instead: register() never wrote it when
        // the validation loop threw.
        let disposeCommand = () => {};
        try {
          disposeCommand = ctx.shortcuts.register({
            id: COMMAND_ALL,
            label: () => t('command.openAll'),
            aliases: ['palette', 'command palette', '命令面板', '搜索'],
            defaults: PALETTE_DEFAULTS,
            regions: ['page', 'editable'],
            modals: ['palette'],
            resolve: () => ({ status: 'handled', run: () => toggle('all') }),
          });
        } catch (error) {
          console.error('command-palette: shortcut registration failed', error);
        }
        // Cmd+K is deliberately not an editable binding: the Web shortcut
        // whitelist rejects a single primary modifier on KeyK. Reserve it as
        // a read-only fixed action and observe the arbitrated input instead —
        // only on macOS, where ⌘K is actually delivered to the renderer.
        const macFixed = fixedShortcutAvailable(ctx.shortcuts.platform);
        const disposeFixed = macFixed ? ctx.shortcuts.registerFixed({
          id: COMMAND_SESSIONS,
          label: () => t('command.openSessions'),
          keys: ['⌘', 'K'],
          bindings: [{ code: 'KeyK', modifiers: ['primary'] }],
          group: 'application',
        }) : () => {};
        const disposeObserver = macFixed ? ctx.shortcuts.observeFixedInput(input => {
          if (input.type !== 'keydown') return;
          const gesture = input.gesture;
          if (gesture.composing || gesture.defaultPrevented || gesture.repeat) return;
          if (ctx.shortcuts.runtime !== 'web' || ctx.shortcuts.platform !== 'macos') return;
          if (gesture.code === 'KeyK' && gesture.meta && !gesture.control && !gesture.alt && !gesture.shift) {
            input.consume();
            toggle('sessions');
          }
        }) : () => {};
        const disposeOverlay = ctx.slots.register({
          name: 'shell.overlay',
          id: 'imroc-command-palette',
          order: 10,
          locale: NS,
          inject: () => ({ hooks: { palette: store }, paletteStore: store, actions, t }),
        }, Palette);
        return () => {
          disposeCommand();
          disposeFixed();
          disposeObserver();
          disposeOverlay();
        };
      });
    }

    const plugin = {
      apply,
      inject: ['slots', 'shortcuts', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'sidebarRight', 'remote', 'contextMenus'],
    };
    // Pure helpers exposed for node --test (no DOM required).
    plugin.__test = { fold, subsequenceScore, pinyinForms, pinyinFormScore, pinyinScore, scoreRow, rankRows, orderSessions, orderWorkspaces, orderActions, settingsSectionRows, panelRows, fileRows, fileCandidates, basenameOf, projectLabel, pushRecent, recentFileRows, pushRecentSession, recentSessionRank, sessionStateRank, compareRowRank, jumpTargets, scrollDirection, scrollEdge, composerFocusKey, previousSessionKey, previousSessionId, findScrollport, emitReadingIntent, SESSION_RECENT_LIMIT, SESSION_RECENT_FALLBACK, emptyStateKey, groupLabel, relativeTime, paletteKey, sessionFlags, workspaceOfSession, FILTERS, PALETTE_DEFAULTS, fixedShortcutAvailable, nextActiveOnOpen, allowHoverSelection, CSS, COPY_SESSION_ACTION_ID, fileReferencesOf, pinyinTable: PINYIN };
    return plugin;
  },
});
