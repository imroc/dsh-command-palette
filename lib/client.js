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
    const FILTERS = ['all', 'sessions', 'workspaces', 'files', 'actions'];
    const SESSION_LIMIT = 50;
    const WORKSPACE_LIMIT = 20;
    const ACTION_LIMIT = 30;
    const FILE_LIMIT = 20;
    const COMMAND_ALL = 'palette.openAll';
    const COMMAND_SESSIONS = 'palette.openSessions';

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
      'group.sessions': 'Recent sessions',
      'group.workspaces': 'Workspaces',
      'group.files': 'Files',
      'group.actions': 'Actions',
      'badge.running': 'Working',
      'badge.current': 'Current',
      'footer.up': 'select',
      'footer.vim': 'vim move',
      'footer.open': 'open',
      'footer.filter': 'switch filter',
      'footer.close': 'close',
      'footer.subagents': 'Show %n subagent sessions',
      'footer.hideSubagents': 'Hide subagent sessions',
      'empty': 'No matching results',
      'files.hint': 'Type to search files in the active session',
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
      'group.sessions': '近期会话',
      'group.workspaces': '工作区',
      'group.files': '文件',
      'group.actions': '操作',
      'badge.running': '工作中',
      'badge.current': '当前',
      'footer.up': '选择',
      'footer.vim': 'vim 上下',
      'footer.open': '打开',
      'footer.filter': '切换分类',
      'footer.close': '关闭',
      'footer.subagents': '显示 %n 个子代理会话',
      'footer.hideSubagents': '隐藏子代理会话',
      'empty': '没有匹配结果',
      'files.hint': '输入关键词搜索当前会话的文件',
    };

    // ---------------------------------------------------------------- pure helpers
    function fold(value) {
      return String(value === undefined || value === null ? '' : value)
        .normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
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

    /** Rank one row: prefix > substring > subsequence on title, then detail/keywords, then recency. */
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
      return best;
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
        if (a.score !== b.score) return b.score - a.score;
        const ar = a.row.updatedAt || 0;
        const br = b.row.updatedAt || 0;
        if (ar !== br) return br - ar;
        return String(a.row.key) < String(b.row.key) ? -1 : 1;
      });
      return (limit > 0 ? scored.slice(0, limit) : scored).map(entry => entry.row);
    }

    /** Sessions newest first, excluding blank / archived / subagent by default. */
    function orderSessions(list, options) {
      const archived = new Set(options.archivedSessionIds || []);
      const current = options.currentSessionId;
      const rows = [];
      for (const id of list.ids || []) {
        const row = list.byId[id];
        if (row === undefined || row.blank === true) continue;
        if (archived.has(id)) continue;
        if (!options.includeSubagents && row.origin === 'subagent') continue;
        rows.push({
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
        });
      }
      rows.sort((a, b) => b.updatedAt - a.updatedAt || (a.key < b.key ? -1 : 1));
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
      return t(`group.${kind === 'session' ? 'sessions' : kind + 's'}`) + suffix;
    }

    /**
     * Keyboard decisions for an open palette. Pure: the caller owns the native
     * document listener. Returns whether the event was consumed (so the caller
     * can preventDefault + stopPropagation, making the open palette own input).
     */
    function paletteKey(event, info) {
      if (event.isComposing || event.key === 'Process' || event.defaultPrevented) return false;
      const key = event.key;
      const lower = String(key).toLowerCase();
      const ctrl = event.ctrlKey === true && !event.metaKey && !event.altKey && !event.shiftKey;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const { visible, active, close, choose, cycleFilter, setActive, input } = info;
      let handled = true;
      if (key === 'Escape') close();
      else if (key === 'ArrowDown' || (ctrl && lower === 'j')) {
        if (visible.length) setActive(i => (i + 1) % visible.length);
      } else if (key === 'ArrowUp' || (ctrl && lower === 'k')) {
        if (visible.length) setActive(i => (i - 1 + visible.length) % visible.length);
      } else if (key === 'Enter') choose(visible[active]);
      else if (key === 'Tab') cycleFilter(event.shiftKey ? -1 : 1);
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
      }
      return handled;
    }

    // ---------------------------------------------------------------- tiny store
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
      '.icp-row[data-active=true]{background:var(--dsw-alias-bg-layer-1)}',
      '.icp-glyph{flex:none;width:20px;height:20px;color:var(--dsw-alias-label-secondary)}',
      '.icp-main{flex:1;min-width:0}',
      '.icp-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;line-height:22px}',
      '.icp-detail{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.icp-right{flex:none;display:flex;align-items:center;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12.5px;font-variant-numeric:tabular-nums}',
      '.icp-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-brand-primary);font-size:12px}',
      '.icp-badge[data-tone=current]{color:var(--dsw-alias-label-secondary)}',
      '.icp-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-brand-primary)}',
      '.icp-empty{padding:36px 12px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:14px}',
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
      const restoreRef = useRef(null);
      const lastOpen = useRef(false);

      const sessionsSnapshot = useSyncExternalStore(
        actions.subscribeSessions, actions.sessionsSnapshot, actions.sessionsSnapshot);
      const workspacesSnapshot = useSyncExternalStore(
        actions.subscribeWorkspaces, actions.workspacesSnapshot, actions.workspacesSnapshot);
      const catalog = useSyncExternalStore(
        actions.subscribeCatalog, actions.catalogSnapshot, actions.catalogSnapshot);

      const rows = useMemo(() => actions.buildRows(state.filter, {
        sessions: sessionsSnapshot,
        workspaces: workspacesSnapshot,
        catalog,
        includeSubagents,
        files,
        now,
      }), [state.filter, sessionsSnapshot, workspacesSnapshot, catalog, includeSubagents, files, now]);
      const visible = useMemo(() => rankRows(rows, state.query, actions.limitFor(state.filter)), [rows, state.query, state.filter]);

      useEffect(() => { setActive(0); }, [state.query, state.filter, visible.length]);
      useEffect(() => {
        if (state.open && !lastOpen.current) {
          restoreRef.current = document.activeElement;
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
        if (!state.open || state.filter === 'sessions' || state.filter === 'workspaces' || state.filter === 'actions') return undefined;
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

      // A native document-level capture listener, not React's synthetic
      // onKeyDown and not the renderer's optional Portal handler: those two
      // paths depend on how the slot mounts the component, and one of them made
      // arrows/Escape silently dead on the mac Web profile. The open palette
      // owns input, so consumed events stop here too.
      useEffect(() => {
        if (!state.open) return undefined;
        const listener = event => {
          try {
            paletteKey(event, {
              visible, active, close, choose, cycleFilter, setActive,
              input: inputRef.current,
            });
          } catch (error) {
            console.warn('[palette] key handler failed', error);
          }
        };
        document.addEventListener('keydown', listener, true);
        return () => document.removeEventListener('keydown', listener, true);
      }, [state.open, visible, active, close, choose, cycleFilter]);

      if (!state.open) return null;

      const groups = [];
      let currentKind = '';
      visible.forEach((row, index) => {
        if (row.kind !== currentKind) {
          currentKind = row.kind;
          const kindRows = visible.filter(item => item.kind === row.kind);
          groups.push(h('div', { className: 'icp-group', key: `group:${row.kind}` },
            groupLabel(t, row.kind, kindRows)));
        }
        const badges = [];
        if (row.running) badges.push(h('span', { className: 'icp-badge', key: 'running', 'data-tone': 'running' },
          h('span', { className: 'icp-dot' }), t('badge.running')));
        else if (row.current) badges.push(h('span', { className: 'icp-badge', key: 'current', 'data-tone': 'current' }, t('badge.current')));
        groups.push(h('div', {
          key: row.key,
          className: 'icp-row',
          'data-active': index === active ? 'true' : 'false',
          role: 'option',
          'aria-selected': index === active ? 'true' : 'false',
          onMouseEnter: () => setActive(index),
          onClick: () => choose(row),
        },
          h(Glyph, { className: 'icp-glyph', kind: row.kind }),
          h('div', { className: 'icp-main' },
            h('div', { className: 'icp-title' }, row.title),
            row.detail ? h('div', { className: 'icp-detail' }, row.detail) : null),
          h('div', { className: 'icp-right' },
            badges,
            row.updatedAt ? h('span', { key: 'time' }, relativeTime(row.updatedAt, now)) : null)));
      });

      const subagentCount = actions.subagentCount(sessionsSnapshot);
      const body = h('div', {
        className: 'icp-layer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('command.openAll'),
        'data-shortcut-modal': 'palette',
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
              ? h('div', { className: 'icp-empty' }, state.filter === 'files' && !state.query.trim() ? t('files.hint') : t('empty'))
              : groups),
          h('div', { className: 'icp-footer' },
            h('span', null, h('span', { className: 'icp-key' }, '↑'), h('span', { className: 'icp-key' }, '↓'), t('footer.up')),
            h('span', null, h('span', { className: 'icp-key' }, 'Ctrl+K'), h('span', { className: 'icp-key' }, 'Ctrl+J'), t('footer.vim')),
            h('span', null, h('span', { className: 'icp-key' }, '↵'), t('footer.open')),
            h('span', null, h('span', { className: 'icp-key' }, '←'), h('span', { className: 'icp-key' }, '→'), t('footer.filter')),
            h('span', null, h('span', { className: 'icp-key' }, 'Esc'), t('footer.close')),
            h('span', { className: 'icp-spacer' }),
            subagentCount > 0 ? h('button', {
              type: 'button', className: 'icp-toggle',
              onClick: () => setIncludeSubagents(value => !value),
            }, includeSubagents ? t('footer.hideSubagents') : t('footer.subagents').replace('%n', String(subagentCount))) : null)));

      return Portal !== null ? h(Portal, null, body) : body;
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

      const labelOf = (cwd) => {
        if (!cwd) return '';
        const parts = String(cwd).split(/[\\/]/u).filter(Boolean);
        return parts.length ? parts[parts.length - 1] : String(cwd);
      };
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
        setQuery: query => store.set({ query }),
        setFilter: filter => store.set({ filter }),
        close: () => store.set({ open: false, query: '' }),
        limitFor: filter => filter === 'all' ? SESSION_LIMIT : filter === 'sessions' ? SESSION_LIMIT : filter === 'workspaces' ? WORKSPACE_LIMIT : filter === 'actions' ? ACTION_LIMIT : FILE_LIMIT,
        subagentCount: snapshot => Object.keys(snapshot.byId || {}).filter(id => snapshot.byId[id].origin === 'subagent').length,
        buildRows(filter, input) {
          const out = [];
          if (filter === 'all' || filter === 'sessions') {
            out.push(...orderSessions(input.sessions, {
              archivedSessionIds: input.workspaces.archivedSessionIds,
              currentSessionId: currentSessionId(input.sessions),
              includeSubagents: input.includeSubagents,
              workspaceLabel: labelOf,
            }));
          }
          if (filter === 'all' || filter === 'workspaces') {
            out.push(...orderWorkspaces(input.workspaces, input.sessions));
          }
          if (filter === 'all' || filter === 'actions') {
            out.push(...orderActions(input.catalog, [COMMAND_ALL, COMMAND_SESSIONS]));
          }
          if (filter === 'all' || filter === 'files') {
            out.push(...(input.files || []));
          }
          return out;
        },
        lookupFiles(query, signal) {
          const snapshot = actions.sessionsSnapshot();
          const sessionId = currentSessionId(snapshot);
          const list = remote && remote.fileReferences ? remote.fileReferences.list : undefined;
          if (typeof list !== 'function' || sessionId === undefined) return Promise.resolve([]);
          return Promise.resolve(list(sessionId, query, signal)).then(result => {
            const candidates = Array.isArray(result) ? result : (result && Array.isArray(result.items) ? result.items : []);
            return candidates.slice(0, FILE_LIMIT).map(entry => ({
              key: `file:${sessionId}:${entry.path}`,
              kind: 'file',
              id: entry.path,
              title: entry.path,
              detail: labelOf(snapshot.byId[sessionId] && snapshot.byId[sessionId].cwd),
              keywords: String(entry.path),
              updatedAt: 0,
              sessionId,
            }));
          });
        },
        execute(row) {
          try {
            if (row.kind === 'session') uiWorkspace.openSession(row.id);
            else if (row.kind === 'workspace') void Promise.resolve(uiWorkspace.openWorkspace(row.id)).catch(error => console.warn('[palette] open workspace failed', error));
            else if (row.kind === 'file' && sidebarRight) sidebarRight.openResource(fileAddress(row.sessionId, row.id));
            else if (row.kind === 'action' && shortcuts && shortcuts.registry) {
              shortcuts.registry.invoke(row.id, { target: document.activeElement, region: 'page', modal: null });
            }
          } catch (error) {
            console.warn('[palette] action failed', error);
          }
        },
      };

      const toggle = filter => {
        const state = store.getSnapshot();
        if (state.open && (filter === undefined || state.filter === filter)) actions.close();
        else store.set({ open: true, filter: filter || 'all', query: '' });
      };

      ctx.slots.inject('shell.overlay', () => {
        const disposeCommand = ctx.shortcuts.register({
          id: COMMAND_ALL,
          label: () => t('command.openAll'),
          aliases: ['palette', 'command palette', '命令面板', '搜索'],
          defaults: {
            'web:macos': { code: 'KeyP', modifiers: ['primary', 'shift'] },
            'desktop:macos': { code: 'KeyP', modifiers: ['primary', 'shift'] },
          },
          regions: ['page', 'editable'],
          modals: ['palette'],
          resolve: () => ({ status: 'handled', run: () => toggle('all') }),
        });
        // Cmd+K is deliberately not an editable binding: the Web shortcut
        // whitelist rejects a single primary modifier on KeyK. Reserve it as
        // a read-only fixed action and observe the arbitrated input instead.
        const disposeFixed = ctx.shortcuts.registerFixed({
          id: COMMAND_SESSIONS,
          label: () => t('command.openSessions'),
          keys: ['⌘', 'K'],
          bindings: [{ code: 'KeyK', modifiers: ['primary'] }],
          group: 'application',
        });
        const disposeObserver = ctx.shortcuts.observeFixedInput(input => {
          if (input.type !== 'keydown') return;
          const gesture = input.gesture;
          if (gesture.composing || gesture.defaultPrevented || gesture.repeat) return;
          if (ctx.shortcuts.runtime !== 'web' || ctx.shortcuts.platform !== 'macos') return;
          if (gesture.code === 'KeyK' && gesture.meta && !gesture.control && !gesture.alt && !gesture.shift) {
            input.consume();
            toggle('sessions');
          }
        });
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
      inject: ['slots', 'shortcuts', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'sidebarRight', 'remote', 'remote.fileReferences'],
    };
    // Pure helpers exposed for node --test (no DOM required).
    plugin.__test = { fold, subsequenceScore, scoreRow, rankRows, orderSessions, orderWorkspaces, orderActions, relativeTime, paletteKey, FILTERS };
    return plugin;
  },
});
