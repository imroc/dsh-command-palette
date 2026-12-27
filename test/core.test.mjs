import assert from 'node:assert/strict';
import test from 'node:test';

// The client half is a ModuleLoader closure factory: capture the factory
// without a DOM, then exercise the pure helpers exported as __test.
let captured;
globalThis.window = {
  __ModuleLoader__: { load(spec) { captured = spec; } },
};
await import('../lib/client.js');
const plugin = captured.factory(() => ({}));
const t = plugin.__test;

const row = (key, title, updatedAt, extra = {}) => ({ key, title, detail: '', keywords: '', updatedAt, ...extra });

test('ModuleLoader id matches the package name', () => {
  assert.equal(captured.id, '@imrocchan/dsh-command-palette');
  assert.equal(typeof plugin.apply, 'function');
  assert.ok(plugin.inject.includes('shortcuts'));
  assert.ok(plugin.inject.includes('remote'));
  assert.ok(!plugin.inject.includes('remote.fileReferences'), 'no version-specific associated key in inject');
});

test('fileReferences prefers the 0.4 colon key and falls back to the legacy dot key', () => {
  const service = { list: () => ({ ok: true, value: [] }) };
  const calls = [];
  const modern = { get(key) { calls.push(key); return key === 'remote:fileReferences' ? service : undefined } };
  assert.equal(t.fileReferencesOf(modern), service);
  assert.deepEqual(calls, ['remote:fileReferences']);
  const legacy = { get(key) { return key === 'remote.fileReferences' ? service : undefined } };
  assert.equal(t.fileReferencesOf(legacy), service);
  assert.equal(t.fileReferencesOf(undefined), undefined);
  assert.equal(t.fileReferencesOf({}), undefined);
});

test('fold normalizes width, case and whitespace', () => {
  assert.equal(t.fold('  ＤＳＨ  Session '), 'dsh session');
  assert.equal(t.fold(undefined), '');
});

test('scoreRow ranks prefix above substring above subsequence', () => {
  const prefix = t.scoreRow(row('a', 'compact session', 0), 'comp');
  const substring = t.scoreRow(row('a', 'my compact session', 0), 'comp');
  const subsequence = t.scoreRow(row('a', 'c o m p a c t', 0), 'cmp');
  assert.ok(prefix > substring);
  assert.ok(substring > 0);
  assert.ok(subsequence > 0 && subsequence < prefix);
  assert.ok(t.scoreRow(row('a', 'unrelated', 0), 'zzzz') < 0);
});

test('rankRows keeps recency order for an empty query', () => {
  const rows = [row('a', 'A', 100), row('b', 'B', 300), row('c', 'C', 200)];
  assert.deepEqual(t.rankRows(rows, '', 0).map(r => r.key), ['b', 'c', 'a']);
  assert.deepEqual(t.rankRows(rows, '', 2).map(r => r.key), ['b', 'c']);
});

test('rankRows filters by name and honors the limit', () => {
  const rows = [row('a', 'alpha', 100), row('b', 'beta', 300), row('c', 'alphabet', 200)];
  // Both titles prefix-match, so the recency tie-break puts the newer row first.
  assert.deepEqual(t.rankRows(rows, 'alpha', 0).map(r => r.key), ['c', 'a']);
  assert.deepEqual(t.rankRows(rows, 'alpha', 1).map(r => r.key), ['c']);
});

test('orderSessions excludes blank, archived and subagent rows by default', () => {
  const list = {
    ids: ['old', 'new', 'blank', 'arch', 'sub'],
    byId: {
      old: { displayTitle: 'Old', updatedAt: 100, running: false },
      new: { displayTitle: 'New', updatedAt: 900, running: true },
      blank: { displayTitle: '', updatedAt: 999, blank: true },
      arch: { displayTitle: 'Archived', updatedAt: 800 },
      sub: { displayTitle: 'Sub', updatedAt: 700, origin: 'subagent' },
    },
  };
  const options = { archivedSessionIds: ['arch'], currentSessionId: 'new', includeSubagents: false, workspaceLabel: () => 'ws' };
  assert.deepEqual(t.orderSessions(list, options).map(r => r.id), ['new', 'old']);
  assert.equal(t.orderSessions(list, options)[0].running, true);
  assert.equal(t.orderSessions(list, options)[0].current, true);
  assert.deepEqual(t.orderSessions(list, { ...options, includeSubagents: true }).map(r => r.id), ['new', 'sub', 'old']);
});

test('orderWorkspaces uses the newest session activity', () => {
  const snapshot = {
    items: [
      { workspaceId: 'w1', title: 'One', path: '/one', sessionIds: ['s1'] },
      { workspaceId: 'w2', title: 'Two', path: '/two', sessionIds: ['s2'] },
    ],
  };
  const list = { byId: { s1: { updatedAt: 10 }, s2: { updatedAt: 90 } } };
  assert.deepEqual(t.orderWorkspaces(snapshot, list).map(r => r.id), ['w2', 'w1']);
});

test('orderActions skips own commands and conflicted bindings', () => {
  const catalog = [
    { id: 'palette.openAll', label: 'Mine', aliases: [], keys: [], issue: null, conflicts: [] },
    { id: 'session.new', label: 'New', aliases: ['new'], keys: ['⌘', 'N'], issue: null, conflicts: [] },
    { id: 'broken', label: 'Broken', aliases: [], keys: [], issue: 'reserved', conflicts: [] },
  ];
  assert.deepEqual(t.orderActions(catalog, ['palette.openAll', 'palette.openSessions']).map(r => r.id), ['session.new']);
});

test('relativeTime renders compact ages', () => {
  const now = 1_000_000;
  assert.equal(t.relativeTime(now - 5_000, now), '5s');
  assert.equal(t.relativeTime(now - 120_000, now), '2m');
  assert.equal(t.relativeTime(now - 7_200_000, now), '2h');
  assert.equal(t.relativeTime(now - 3 * 86_400_000, now), '3d');
  assert.equal(t.relativeTime(0, now), '');
});

const keyInfo = (overrides = {}) => {
  const calls = { active: [], close: 0, choose: [], filter: [], copy: [], jump: [] };
  const info = {
    visible: [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
    active: 0,
    close: () => { calls.close++; },
    choose: row => calls.choose.push(row && row.key),
    copy: row => calls.copy.push(row && row.key),
    jump: number => { calls.jump.push(number); return true; },
    cycleFilter: delta => calls.filter.push(delta),
    setActive: fn => calls.active.push(fn(0)),
    input: null,
    ...overrides,
  };
  const event = (key, extra = {}) => {
    const e = {
      key, isComposing: false, defaultPrevented: false, keyCode: 0,
      ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
      prevented: 0, stopped: 0, immediate: 0,
      preventDefault() { this.prevented++; },
      stopPropagation() { this.stopped++; },
      stopImmediatePropagation() { this.immediate++; },
      ...extra,
    };
    return e;
  };
  return { info, calls, event };
};

test('paletteKey: arrows, Escape and Enter', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('ArrowDown'), info), true);
  assert.equal(t.paletteKey(event('ArrowUp'), info), true);
  assert.deepEqual(calls.active, [1, 2]);
  const esc = event('Escape');
  assert.equal(t.paletteKey(esc, info), true);
  assert.equal(calls.close, 1);
  assert.ok(esc.prevented > 0 && esc.stopped > 0);
  assert.equal(t.paletteKey(event('Enter'), info), true);
  assert.deepEqual(calls.choose, ['a']);
});

test('paletteKey: Ctrl+K up / Ctrl+J down', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('k', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('j', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.active, [2, 1]);
  // Meta+K is the Cmd+K launcher, not a palette-internal move.
  assert.equal(t.paletteKey(event('k', { metaKey: true }), info), false);
  assert.equal(t.paletteKey(event('j', { metaKey: true, ctrlKey: true }), info), false);
});

test('paletteKey: Ctrl+H / Ctrl+L switch filters in both directions', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('h', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('l', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.filter, [-1, 1]);
  // Only a bare Ctrl qualifies: Meta, Alt, Shift and plain typing pass through.
  assert.equal(t.paletteKey(event('h', { metaKey: true }), info), false);
  assert.equal(t.paletteKey(event('l', { ctrlKey: true, shiftKey: true }), info), false);
  assert.equal(t.paletteKey(event('h'), info), false);
  assert.deepEqual(calls.filter, [-1, 1]);
});

test('paletteKey: Ctrl+C copies the selected row, selected text keeps native copy', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('c', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.copy, ['a']);
  // A real text selection in the input must still reach the browser's copy.
  const selected = keyInfo({ input: { selectionStart: 0, selectionEnd: 3 } });
  assert.equal(t.paletteKey(selected.event('c', { ctrlKey: true }), selected.info), false);
  assert.deepEqual(selected.calls.copy, []);
  // Without a copy callback (or with a modifier) the key is not consumed.
  const noCopy = keyInfo({ copy: undefined });
  assert.equal(t.paletteKey(noCopy.event('c', { ctrlKey: true }), noCopy.info), false);
  assert.equal(t.paletteKey(event('c', { ctrlKey: true, metaKey: true }), info), false);
  assert.equal(t.paletteKey(event('c'), info), false);
  assert.deepEqual(calls.copy, ['a']);
});

test('paletteKey: plain typing and IME are never consumed', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('a'), info), false);
  assert.equal(t.paletteKey(event('ArrowDown', { isComposing: true }), info), false);
  assert.equal(t.paletteKey(event('Process'), info), false);
  assert.equal(t.paletteKey(event('Escape', { keyCode: 229 }), info), false);
  assert.deepEqual(calls.active, []);
  assert.equal(calls.close, 0);
});

test('paletteKey: an upstream preventDefault no longer disables the palette', () => {
  const { info, calls, event } = keyInfo();
  const esc = event('Escape', { defaultPrevented: true });
  assert.equal(t.paletteKey(esc, info), true);
  assert.equal(calls.close, 1);
  // Consumed keys are also muted for later listeners on the same capture node.
  assert.ok(esc.prevented > 0 && esc.stopped > 0 && esc.immediate > 0);
  // Widening the guard must not weaken IME protection.
  assert.equal(t.paletteKey(event('Escape', { defaultPrevented: true, isComposing: true }), info), false);
  assert.equal(calls.close, 1);
});

test('paletteKey: left/right switch filters only at caret edges', () => {
  const { info, calls, event } = keyInfo({ input: { selectionStart: 0, value: 'abc' } });
  assert.equal(t.paletteKey(event('ArrowLeft'), info), true);
  assert.deepEqual(calls.filter, [-1]);
  assert.equal(t.paletteKey(event('ArrowRight'), info), false);
  assert.equal(t.paletteKey(event('Tab', { shiftKey: true }), info), true);
  assert.deepEqual(calls.filter, [-1, -1]);
});

// ------------------------------------------------------------------ pinyin
test('pinyinForms yields full spelling, initials and mixed-script forms', () => {
  assert.deepEqual(t.pinyinForms('命令'), { full: 'mingling', initials: 'ml', hanzi: 2 });
  assert.deepEqual(t.pinyinForms('DSH 命令面板'), { full: 'dshminglingmianban', initials: 'dshmlmb', hanzi: 4 });
  // NFKC + lowercase + punctuation removal happens before romanization.
  assert.deepEqual(t.pinyinForms('  ＤＳＨ－命令 '), { full: 'dshmingling', initials: 'dshml', hanzi: 2 });
  assert.deepEqual(t.pinyinForms('plain ascii'), { full: 'plainascii', initials: 'plainascii', hanzi: 0 });
  // An unknown Hanzi is a barrier, not a silent gap that could bridge a match.
  assert.deepEqual(t.pinyinForms('龘命令'), { full: '#mingling', initials: '#ml', hanzi: 2 });
});

test('pinyin table is a small, tone-less, single-reading map', () => {
  const keys = Object.keys(t.pinyinTable);
  assert.ok(keys.length > 200 && keys.length < 400);
  assert.ok(keys.every(key => /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]$/u.test(key)));
  assert.ok(keys.every(key => /^[a-z]+$/.test(t.pinyinTable[key])));
  assert.equal(t.pinyinTable['命'], 'ming');
  assert.equal(t.pinyinTable['令'], 'ling');
});

test('pinyin full-spelling hits stay between the recency baseline and literal hits', () => {
  const target = row('p', '命令', 999);
  const full = t.scoreRow(target, 'mingling');
  assert.ok(full > 1 && full < 1.1);
  assert.equal(t.pinyinScore(target, 'mingling'), full);
  // The weakest literal tier is a keywords subsequence at 1.1; pinyin never wins.
  assert.ok(t.scoreRow(row('l', 'mingling', 1), 'mingling') > full);
  assert.ok(t.scoreRow(target, '命令') > full);
  assert.ok(full > t.scoreRow(target, ''));
});

test('pinyin initials hits rank below full-spelling hits', () => {
  const forms = t.pinyinForms('命令');
  assert.equal(t.pinyinFormScore('mingling', forms), 1.09);
  assert.equal(t.pinyinFormScore('ml', forms), 1.05);
  const target = row('p', '命令', 0);
  assert.ok(t.scoreRow(target, 'ml') > 1 && t.scoreRow(target, 'ml') < 1.1);
  assert.ok(t.scoreRow(target, 'mingling') > t.scoreRow(target, 'ml'));
  assert.ok(t.rankRows([target], 'ml', 0).map(r => r.key).includes('p'));
});

test('pinyin matches mixed Chinese/English titles and queries', () => {
  const target = row('m', 'DSH 命令面板', 0);
  assert.ok(t.scoreRow(target, 'dshml') > 1);
  assert.ok(t.scoreRow(target, 'dshmingling') > 1);
  assert.equal(t.scoreRow(target, 'dsh'), 5); // literal prefix still wins
  assert.ok(t.pinyinScore(target, 'dsh') > 1); // ...and the pinyin path also hits
  // The query itself is romanized, so a Chinese+pinyin query can match too.
  assert.ok(t.scoreRow(row('q', '命令 DSH 调试', 0), '命令dsh') > 1);
  // Same-syllable character in the query still reaches the romanized form.
  assert.ok(t.scoreRow(row('h', '命令面板', 0), '面版') > 1);
});

test('pinyin tier also covers detail and keywords fields', () => {
  assert.ok(t.scoreRow(row('d', 'Session', 0, { detail: '命令面板' }), 'mingling') > 1);
  assert.ok(t.scoreRow(row('k', 'Session', 0, { keywords: '命令面板' }), 'ml') > 1);
});

test('pinyin negative cases: order, unknown letters and ASCII-only fields', () => {
  const target = row('p', '命令面板', 0);
  assert.equal(t.pinyinScore(target, 'lingming'), -1); // reversed syllables
  assert.equal(t.pinyinScore(target, 'zzzz'), -1);
  assert.equal(t.scoreRow(target, 'zzzz'), -1);
  assert.equal(t.pinyinScore(row('a', 'plain ascii', 0), 'ml'), -1);
  assert.equal(t.pinyinScore(row('a', '命令面板', 0), '#'), -1); // barrier in query
});

test('pinyin boundaries: empty query, pure ASCII, no-table Hanzi', () => {
  assert.equal(t.pinyinScore(row('a', '命令', 0), ''), -1);
  assert.equal(t.scoreRow(row('a', '命令', 0), ''), 1); // recency baseline unchanged
  assert.deepEqual(t.pinyinForms('龘'), { full: '#', initials: '#', hanzi: 0 });
  assert.equal(t.pinyinScore(row('a', '龘', 0), 'mingling'), -1);
  assert.equal(t.scoreRow(row('a', '龘', 0), 'mingling'), -1);
  assert.equal(t.scoreRow(row('a', 'mingling', 0), 'mingling'), 5); // pure ASCII stays literal
});

// ------------------------------------------------------------------ unread
const statusMap = flags => new Map(Object.entries(flags).map(([id, unread]) =>
  [id, { running: false, pendingInteraction: null, completionUnread: unread }]));
const unreadList = {
  ids: ['u-new', 'u-old', 'r-new', 'r-old', 'blank', 'arch', 'sub'],
  byId: {
    'u-new': { displayTitle: 'Unread new', updatedAt: 900 },
    'u-old': { displayTitle: 'Unread old', updatedAt: 100 },
    'r-new': { displayTitle: 'Read new', updatedAt: 800 },
    'r-old': { displayTitle: 'Read old', updatedAt: 50 },
    blank: { displayTitle: '', updatedAt: 999, blank: true },
    arch: { displayTitle: 'Archived', updatedAt: 998 },
    sub: { displayTitle: 'Sub', updatedAt: 997, origin: 'subagent' },
  },
};
const unreadOptions = (extra = {}) => ({
  archivedSessionIds: ['arch'],
  currentSessionId: 'r-new',
  includeSubagents: false,
  workspaceLabel: () => 'ws',
  status: statusMap({ 'u-new': true, 'u-old': true, 'r-new': false, blank: true, arch: true, sub: true }),
  ...extra,
});

test('orderSessions marks completionUnread, sorts unread first and keeps filters', () => {
  const rows = t.orderSessions(unreadList, unreadOptions());
  // current session is always first; then unread tier, then newest-updatedAt.
  assert.deepEqual(rows.map(r => r.id), ['r-new', 'u-new', 'u-old', 'r-old']);
  assert.deepEqual(rows.map(r => r.unread), [false, true, true, false]);
  assert.equal(rows.find(r => r.id === 'r-new').current, true);
  // Status entries for excluded rows must not loosen blank/archived/subagent filters.
  const withSub = t.orderSessions(unreadList, unreadOptions({ includeSubagents: true }));
  assert.deepEqual(withSub.map(r => r.id), ['r-new', 'sub', 'u-new', 'u-old', 'r-old']);
  assert.deepEqual(withSub.map(r => r.unread), [false, true, true, true, false]);
});

test('orderSessions defends against missing, undefined and non-Map status sources', () => {
  const expected = ['r-new', 'u-new', 'u-old', 'r-old'];
  for (const status of [undefined, null, {}, { get: null }, new Map(), statusMap({}), 'nope']) {
    const rows = t.orderSessions(unreadList, unreadOptions({ status }));
    assert.deepEqual(rows.map(r => r.id), expected);
    assert.ok(rows.every(r => r.unread === false));
  }
});

test('orderSessions counts only a strict completionUnread === true', () => {
  const status = new Map([
    ['u-new', { completionUnread: true }],
    ['u-old', { completionUnread: 1 }],
    ['r-new', { completionUnread: 'true' }],
    ['r-old', { completionUnread: true }],
  ]);
  const rows = t.orderSessions(unreadList, unreadOptions({ status }));
  assert.deepEqual(rows.map(r => r.id), ['r-new', 'u-new', 'r-old', 'u-old']);
  assert.deepEqual(rows.map(r => r.unread), [false, true, true, false]);
});

test('rankRows agrees with orderSessions for an empty query', () => {
  const base = t.orderSessions(unreadList, unreadOptions());
  assert.deepEqual(t.rankRows(base, '', 0).map(r => r.key), base.map(r => r.key));
  assert.deepEqual(t.rankRows(base, '', 2).map(r => r.key), base.slice(0, 2).map(r => r.key));
  // Non-session rows have no rank fields: they stay in the last tier, after
  // current / unread sessions, and keep the old recency tie-break among themselves.
  const mixed = [row('w', 'Workspace', 990), ...base, row('a', 'Action', 0)];
  assert.deepEqual(t.rankRows(mixed, '', 0).map(r => r.key), [
    'session:r-new', 'session:u-new', 'session:u-old', 'w', 'session:r-old', 'a',
  ]);
});

test('rankRows keeps unread ahead for a literal/pinyin query, group ranking intact', () => {
  const rows = [
    row('lit-read', 'mingling', 800, { unread: false }),
    row('py-unread', '命令面板', 10, { unread: true }),
    row('lit-unread', 'mingling project', 20, { unread: true }),
    row('py-read', '命令', 900, { unread: false }),
    row('nohit', '无关会话', 999, { unread: false }),
  ];
  assert.deepEqual(t.rankRows(rows, 'mingling', 0).map(r => r.key),
    ['lit-unread', 'py-unread', 'lit-read', 'py-read']);
  assert.deepEqual(t.rankRows(rows.filter(r => r.unread), 'mingling', 0).map(r => r.key),
    ['lit-unread', 'py-unread']);
  assert.deepEqual(t.rankRows(rows.filter(r => !r.unread), 'mingling', 0).map(r => r.key),
    ['lit-read', 'py-read']);
  assert.deepEqual(t.rankRows(rows, 'mingling', 3).map(r => r.key),
    ['lit-unread', 'py-unread', 'lit-read']);
  // Unread is a partition, not a score bonus: scoring itself is untouched.
  assert.equal(t.scoreRow(row('x', '命令', 0, { unread: true }), 'mingling'),
    t.scoreRow(row('x', '命令', 0), 'mingling'));
});

test('rankRows keeps the unread partition and recency inside a filtered subset', () => {
  const base = t.orderSessions(unreadList, unreadOptions()).map(r => ({ ...r, title: `Report ${r.title}` }));
  assert.deepEqual(t.rankRows(base, 'report', 0).map(r => r.id), ['r-new', 'u-new', 'u-old', 'r-old']);
  assert.deepEqual(t.rankRows(base, 'report', 0).map(r => r.unread), [false, true, true, false]);
  assert.deepEqual(t.rankRows(base, 'report', 3).map(r => r.id), ['r-new', 'u-new', 'u-old']);
});

test('rankRows keeps literal > pinyin > filtered, with recency tie-break', () => {
  const rows = [
    row('p1', '命令面板', 100),
    row('l', 'mingling', 1),
    row('p2', '命令', 900),
    row('n', '无关会话', 500),
  ];
  assert.deepEqual(t.rankRows(rows, 'mingling', 0).map(r => r.key), ['l', 'p2', 'p1']);
  assert.deepEqual(t.rankRows(rows, 'mingling', 2).map(r => r.key), ['l', 'p2']);
  assert.deepEqual(t.rankRows(rows, '', 0).map(r => r.key), ['p2', 'n', 'p1', 'l']);
});

// ------------------------------------------------- status badges / sidebar locate
test('sessionFlags reads rc.5 shape by capability and defends against bad sources', () => {
  const rc5 = new Map([['a', { running: true, pendingInteraction: null, completionUnread: false }]]);
  assert.deepEqual(t.sessionFlags(rc5, 'a'), { pending: false, failed: false, unread: false });
  assert.deepEqual(t.sessionFlags(rc5, 'missing'), { pending: false, failed: false, unread: false });
  for (const bad of [undefined, null, {}, { get: null }, new Map(), 'nope']) {
    assert.deepEqual(t.sessionFlags(bad, 'a'), { pending: false, failed: false, unread: false });
  }
  // pendingInteraction is null on rc.5 idle sessions, a truthy descriptor when waiting.
  const waiting = new Map([['a', { pendingInteraction: { kind: 'approval' } }]]);
  assert.equal(t.sessionFlags(waiting, 'a').pending, true);
  assert.equal(t.sessionFlags(new Map([['a', { pendingInteraction: false }]]), 'a').pending, false);
  assert.equal(t.sessionFlags(new Map([['a', { pendingInteraction: 0 }]]), 'a').pending, false);
  // unread stays strictly === true, so numeric/string lookalikes do not leak in.
  assert.equal(t.sessionFlags(new Map([['a', { completionUnread: 1 }]]), 'a').unread, false);
  assert.equal(t.sessionFlags(new Map([['a', { completionUnread: 'true' }]]), 'a').unread, false);
});

test('sessionFlags lights up master completionFailed and the error-id fallback', () => {
  const master = new Map([['a', { completionFailed: true, pendingInteraction: null, completionUnread: false }]]);
  assert.equal(t.sessionFlags(master, 'a').failed, true);
  // A lookalike value is not a failure; capability probe stays strict.
  assert.equal(t.sessionFlags(new Map([['a', { completionFailed: 'true' }]]), 'a').failed, false);
  // Hosts that report errors outside the status map use the optional Set channel.
  const errors = new Set(['a']);
  assert.equal(t.sessionFlags(new Map(), 'a', errors).failed, true);
  assert.equal(t.sessionFlags(new Map(), 'b', errors).failed, false);
  assert.equal(t.sessionFlags(new Map(), 'a', { has: null }).failed, false);
  assert.equal(t.sessionFlags(new Map(), 'a').failed, false);
});

test('orderSessions exposes pending/failed flags without changing unread ranking', () => {
  const status = new Map([
    ['u-new', { pendingInteraction: { kind: 'approval' }, completionUnread: true }],
    ['u-old', { completionUnread: true }],
    ['r-new', { completionFailed: true }],
    ['r-old', {}],
  ]);
  const rows = t.orderSessions(unreadList, unreadOptions({ status, errorSessionIds: new Set(['r-old']) }));
  // current > pending > unread > other status > plain.
  assert.deepEqual(rows.map(r => r.id), ['r-new', 'u-new', 'u-old', 'r-old']);
  assert.equal(rows.find(r => r.id === 'u-new').pending, true);
  assert.equal(rows.find(r => r.id === 'r-new').failed, true);
  assert.equal(rows.find(r => r.id === 'r-old').failed, true);
  assert.ok(rows.every(r => r.pending === true || r.pending === false));
  assert.ok(rows.every(r => r.failed === true || r.failed === false));
  // Badge flags never loosen blank/archived/subagent filtering.
  const withSub = t.orderSessions(unreadList, unreadOptions({ status, includeSubagents: true }));
  assert.deepEqual(withSub.map(r => r.id), ['r-new', 'u-new', 'u-old', 'sub', 'r-old']);
});

test('workspaceOfSession finds the owning workspace by sessionIds', () => {
  const workspaces = { items: [
    { workspaceId: 'w1', sessionIds: ['s1', 's2'] },
    { workspaceId: 'w2', sessionIds: [] },
  ] };
  assert.equal(t.workspaceOfSession(workspaces, 's2'), 'w1');
  assert.equal(t.workspaceOfSession(workspaces, 'nope'), undefined);
  assert.equal(t.workspaceOfSession(undefined, 's2'), undefined);
  assert.equal(t.workspaceOfSession({}, 's2'), undefined);
  // The found id feeds `overflow:<id>` / `data-row-key` lookups in revealSession.
  assert.equal(`overflow:${t.workspaceOfSession(workspaces, 's1')}`, 'overflow:w1');
});

// ------------------------------------------------- remote result / project label
test('fileCandidates unpacks rc.5 RemoteResult and keeps legacy shapes', () => {
  const value = [{ path: 'a.ts', kind: 'file' }];
  assert.deepEqual(t.fileCandidates({ ok: true, value }), value);
  assert.deepEqual(t.fileCandidates({ ok: false, error: 'x' }), []);
  assert.deepEqual(t.fileCandidates({ ok: true, value: 'bad' }), []);
  assert.deepEqual(t.fileCandidates(value), value);
  assert.deepEqual(t.fileCandidates({ items: value }), value);
  for (const bad of [undefined, null, 0, 'x', {}]) assert.deepEqual(t.fileCandidates(bad), []);
});

test('basenameOf matches the official workspaceTitleOf helper', () => {
  assert.equal(t.basenameOf('/data/dev/agents/dsh-agent'), 'dsh-agent');
  assert.equal(t.basenameOf('/data/dev/agents/dsh-agent/'), 'dsh-agent');
  assert.equal(t.basenameOf('C:\\dev\\repo'), 'repo');
  assert.equal(t.basenameOf('/'), '');
  assert.equal(t.basenameOf(''), '');
  assert.equal(t.basenameOf(undefined), '');
});

test('projectLabel prefers WorkspaceView.title and falls back to cwd basename', () => {
  const workspaces = { items: [
    { workspaceId: 'w1', title: 'DSH 专家', path: '/data/dev/agents/dsh-agent', sessionIds: ['s1'] },
    { workspaceId: 'w2', title: '', path: '/data/dev/x', sessionIds: ['s2'] },
  ] };
  assert.equal(t.projectLabel(workspaces, 's1', '/data/dev/agents/dsh-agent'), 'DSH 专家');
  assert.equal(t.projectLabel(workspaces, 's2', '/data/dev/x'), 'x');
  assert.equal(t.projectLabel(workspaces, 'unknown', '/data/dev/agents/dsh-agent'), 'dsh-agent');
  assert.equal(t.projectLabel(undefined, 's1', '/tmp/proj'), 'proj');
  assert.equal(t.projectLabel({}, 's1', undefined), '');
});

test('fileRows skips directory candidates and keeps files', () => {
  const rows = t.fileRows([
    { path: 'src', kind: 'directory' },
    { path: 'src/app.ts', kind: 'file' },
    { path: 'README.md' },
  ], 's1', 'proj');
  assert.deepEqual(rows.map(r => r.id), ['src/app.ts', 'README.md']);
});

// ------------------------------------------------- recent files / empty state
test('fileRows builds a uniform row with project in detail and keywords', () => {
  const rows = t.fileRows([{ path: 'src/app.ts', kind: 'file' }, { path: 'README.md', kind: 'file' }], 's1', 'dsh-agent');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].key, 'file:s1:src/app.ts');
  assert.equal(rows[0].kind, 'file');
  assert.equal(rows[0].id, 'src/app.ts');
  assert.equal(rows[0].sessionId, 's1');
  assert.equal(rows[0].project, 'dsh-agent');
  assert.equal(rows[0].detail, 'dsh-agent');
  assert.equal(rows[0].keywords, 'src/app.ts dsh-agent');
  assert.equal(rows[0].recent, false);
  assert.equal(rows[0].updatedAt, 0);
  // Same path twice is one row; malformed entries and non-arrays are dropped.
  assert.equal(t.fileRows([{ path: 'a' }, { path: 'a' }, null, {}, { path: 3 }], 's1', 'p').length, 1);
  assert.deepEqual(t.fileRows(undefined, 's1', 'p'), []);
  assert.deepEqual(t.fileRows({ items: [] }, 's1', 'p'), []);
  assert.equal(t.fileRows([{ path: 'a' }], 's1', undefined)[0].project, '');
});

test('pushRecent prepends, dedupes by session+path and caps', () => {
  const a = { path: 'a', sessionId: 's1', project: 'p1', ts: 10 };
  const b = { path: 'b', sessionId: 's1', project: 'p1', ts: 20 };
  assert.deepEqual(t.pushRecent([a], b, 40).map(e => e.path), ['b', 'a']);
  // Reopening 'a' moves it to the front instead of duplicating it.
  const reopened = t.pushRecent([b, a], { ...a, ts: 30 }, 40);
  assert.deepEqual(reopened.map(e => e.path), ['a', 'b']);
  assert.equal(reopened[0].ts, 30);
  // Same path in a different session is a different file.
  assert.equal(t.pushRecent([a], { ...a, sessionId: 's2' }, 40).length, 2);
  assert.deepEqual(t.pushRecent([a, b, { ...a, sessionId: 's2' }], { path: 'c', sessionId: 's1' }, 2).map(e => e.path), ['c', 'a']);
  assert.deepEqual(t.pushRecent([a, b], { path: 'c', sessionId: 's1' }, 1).map(e => e.path), ['c']);
  // Defensive: no mutation, bad input is a no-op copy.
  const original = [a, b];
  t.pushRecent(original, { path: 'c', sessionId: 's1' }, 40);
  assert.equal(original.length, 2);
  assert.deepEqual(t.pushRecent(null, { path: 'x', sessionId: 's1' }, 40).map(e => e.path), ['x']);
  assert.deepEqual(t.pushRecent(original, null, 40).map(e => e.path), ['a', 'b']);
  assert.deepEqual(t.pushRecent(original, { path: '', sessionId: 's1' }, 40).map(e => e.path), ['a', 'b']);
});

test('recentFileRows is newest-first, deduped, capped and defensive', () => {
  const recent = [
    { path: 'old.ts', sessionId: 's1', project: 'p1', ts: 100 },
    { path: 'new.ts', sessionId: 's1', project: 'p1', ts: 900 },
    { path: 'mid.ts', sessionId: 's2', project: 'p2', ts: 500 },
    { path: 'old.ts', sessionId: 's1', project: 'p1', ts: 950 },
    null, {}, { path: 3, sessionId: 's1' },
  ];
  const rows = t.recentFileRows(recent, 0);
  assert.deepEqual(rows.map(r => r.id), ['old.ts', 'new.ts', 'mid.ts']);
  assert.equal(rows[0].updatedAt, 950);
  assert.equal(rows[0].group, 'group.recentFiles');
  assert.equal(rows[0].recent, true);
  assert.equal(rows[0].detail, 'p1');
  assert.equal(rows[2].project, 'p2');
  assert.deepEqual(t.recentFileRows(recent, 2).map(r => r.id), ['old.ts', 'new.ts']);
  assert.deepEqual(t.recentFileRows(undefined, 0), []);
  assert.deepEqual(t.recentFileRows({}, 0), []);
});

test('rankRows keeps recent files by timestamp without touching session ranking', () => {
  const rows = [
    row('f:old', 'a.ts', 100, { recent: true }),
    row('s:1', 'Session', 500),
    row('f:new', 'b.ts', 900, { recent: true }),
  ];
  assert.deepEqual(t.rankRows(rows, '', 0).map(r => r.key), ['f:new', 's:1', 'f:old']);
  assert.deepEqual(t.rankRows(rows, '', 2).map(r => r.key), ['f:new', 's:1']);
});

test('emptyStateKey gives the Files filter its own copy', () => {
  assert.equal(t.emptyStateKey('files', ''), 'files.hint');
  assert.equal(t.emptyStateKey('files', '   '), 'files.hint');
  assert.equal(t.emptyStateKey('files', undefined), 'files.hint');
  assert.equal(t.emptyStateKey('files', 'app'), 'files.noResults');
  assert.equal(t.emptyStateKey('all', ''), 'empty');
  assert.equal(t.emptyStateKey('sessions', 'x'), 'empty');
});

test('groupLabel honors a custom group and keeps the running suffix', () => {
  const t2 = key => `<${key}>`;
  assert.equal(t.groupLabel(t2, 'file', [{ group: 'group.recentFiles' }]), '<group.recentFiles>');
  assert.equal(t.groupLabel(t2, 'file', [{}]), '<group.files>');
  assert.equal(t.groupLabel(t2, 'session', [{ running: true }, { running: true }]), '<group.sessions> · 2');
  // A custom group never adds the running suffix (only sessions do).
  assert.equal(t.groupLabel(t2, 'file', [{ group: 'group.recentFiles', running: true }]), '<group.recentFiles>');
});

// ------------------------------------------------------- pages / settings sections
test('FILTERS exposes the Pages category after Actions', () => {
  assert.deepEqual(t.FILTERS, ['all', 'sessions', 'workspaces', 'files', 'actions', 'pages']);
});

test('settingsSectionRows projects official slot entries in order, without duplicates', () => {
  const entries = [
    { id: 'plugins', order: 15, label: '内置插件' },
    { id: 'general', order: 0, label: '通用设置' },
    { id: 'models', order: 10, label: '模型' },
    { id: 'plugins', order: 15, label: '内置插件' },
    { id: '', order: 1, label: 'broken' },
    { id: 'empty-label', order: 20, label: '' },
  ];
  const rows = t.settingsSectionRows(entries, '设置分区');
  assert.deepEqual(rows.map(r => r.id), ['general', 'models', 'plugins', 'empty-label']);
  assert.deepEqual(rows.map(r => r.title), ['通用设置', '模型', '内置插件', 'empty-label']);
  assert.ok(rows.every(r => r.kind === 'page' && r.group === 'group.settingsSections'));
  assert.ok(rows.every(r => r.detail === '设置分区' && r.key === `page:${r.id}` && r.sectionId === r.id));
  assert.ok(rows[2].keywords.includes('plugins') && rows[2].keywords.includes('内置插件'));
});

test('settingsSectionRows is defensive and keeps scoreable keywords', () => {
  assert.deepEqual(t.settingsSectionRows(null), []);
  assert.deepEqual(t.settingsSectionRows(undefined, 'x'), []);
  assert.deepEqual(t.settingsSectionRows([null, {}, { id: 7 }, { id: 'ok' }]), [
    {
      key: 'page:ok', kind: 'page', id: 'ok', title: 'ok', detail: '',
      keywords: 'ok ok ', updatedAt: 0, order: 0, sectionId: 'ok', group: 'group.settingsSections',
    },
  ]);
});

test('scoreRow ranks a settings section by its label, id and detail', () => {
  const rows = t.settingsSectionRows([{ id: 'plugins', order: 15, label: '内置插件' }], '设置分区');
  assert.ok(t.scoreRow(rows[0], '插件') > 1);
  assert.ok(t.scoreRow(rows[0], 'plugins') > 1);
  assert.ok(t.scoreRow(rows[0], '设置') > 1);
  assert.equal(t.scoreRow(rows[0], 'zzzz'), -1);
});

test('rankRows keeps settings sections behind live sessions on an empty query', () => {
  const pages = t.settingsSectionRows([{ id: 'plugins', order: 15, label: '内置插件' }], '设置分区');
  const rows = [...pages, row('s:1', 'session', 500), row('a:1', 'action', 0)];
  assert.deepEqual(t.rankRows(rows, '', 0).map(r => r.key), ['s:1', 'a:1', 'page:plugins']);
  assert.deepEqual(t.rankRows(rows, '插件', 0).map(r => r.key), ['page:plugins']);
  assert.deepEqual(t.rankRows(rows, '', 2).map(r => r.key), ['s:1', 'a:1']);
});

test('panelRows exposes the Plugins main panel as a curated page row', () => {
  const dict = { 'page.plugins': '插件', 'page.panel': '主面板' };
  const rows = t.panelRows(key => dict[key]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    key: 'panel:plugins', kind: 'page', id: 'plugins', title: '插件', detail: '主面板',
    keywords: 'plugins 插件 主面板', updatedAt: 0, order: -1, panel: true, group: 'group.panels',
  });
  assert.ok(t.scoreRow(rows[0], 'plugins') > 1);
  assert.ok(t.scoreRow(rows[0], '插件') > 1);
});

test('rankRows preserves the official settings-section nav order without touching other rows', () => {
  const pages = t.settingsSectionRows([
    { id: 'plugins', order: 15, label: '内置插件' },
    { id: 'general', order: 0, label: '通用设置' },
    { id: 'models', order: 10, label: '模型' },
  ], '设置分区');
  assert.deepEqual(t.rankRows(pages, '', 0).map(r => r.id), ['general', 'models', 'plugins']);
  // Rows without `order` (sessions, actions, files) still tie-break by key.
  const mixed = [row('a:2', 'x', 0), row('a:1', 'y', 0), ...pages];
  assert.deepEqual(t.rankRows(mixed, '', 0).map(r => r.key),
    ['a:1', 'a:2', 'page:general', 'page:models', 'page:plugins']);
});

test('emptyStateKey gives the Pages filter its own hint', () => {
  assert.equal(t.emptyStateKey('pages', ''), 'pages.hint');
  assert.equal(t.emptyStateKey('pages', '  '), 'pages.hint');
  assert.equal(t.emptyStateKey('pages', undefined), 'pages.hint');
  assert.equal(t.emptyStateKey('pages', 'plugins'), 'empty');
  assert.equal(t.emptyStateKey('files', 'app'), 'files.noResults');
  assert.equal(t.emptyStateKey('all', ''), 'empty');
});

test('groupLabel resolves the settings-section group and the Pages default', () => {
  const t2 = key => `<${key}>`;
  const pages = t.settingsSectionRows([{ id: 'plugins', order: 15, label: '内置插件' }]);
  assert.equal(t.groupLabel(t2, 'page', pages), '<group.settingsSections>');
  assert.equal(t.groupLabel(t2, 'page', [{}]), '<group.pages>');
});

test('palette defaults add linux/windows Web profiles without touching macOS', () => {
  const d = t.PALETTE_DEFAULTS;
  assert.deepEqual(d['web:macos'], { code: 'KeyP', modifiers: ['primary', 'shift'] });
  assert.deepEqual(d['desktop:macos'], { code: 'KeyP', modifiers: ['primary', 'shift'] });
  assert.deepEqual(d['web:linux'], { code: 'Comma', modifiers: ['primary', 'shift'] });
  assert.deepEqual(d['web:windows'], { code: 'Comma', modifiers: ['primary', 'shift'] });
  assert.deepEqual(Object.keys(d).sort(), ['desktop:macos', 'web:linux', 'web:macos', 'web:windows']);
});

test('non-mac defaults pick the free whitelisted Mod+Shift+Comma binding', () => {
  // rc.5 isWebBindingAllowed admits Mod+Slash / Mod+Shift+Comma /
  // Mod+Shift+Period on Linux; shortcuts.open owns Mod+Slash and
  // inspector.toggle owns Mod+Shift+Period. A conflicting or rejected default
  // makes shortcuts.register() throw and takes down the shell.overlay occupant.
  const whitelist = new Set(['primary+Slash', 'primary+shift+Comma', 'primary+shift+Period']);
  for (const profile of ['web:linux', 'web:windows']) {
    const b = t.PALETTE_DEFAULTS[profile];
    assert.ok(whitelist.has([...b.modifiers, b.code].join('+')));
    assert.equal(b.code, 'Comma');
  }
  assert.notDeepEqual(t.PALETTE_DEFAULTS['web:linux'], { code: 'Slash', modifiers: ['primary'] });
  assert.notDeepEqual(t.PALETTE_DEFAULTS['web:linux'], { code: 'Period', modifiers: ['primary', 'shift'] });
});

test('no default binding uses the bare primary+KeyK rejected by the Web whitelist', () => {
  for (const b of Object.values(t.PALETTE_DEFAULTS)) {
    assert.ok(!(b.code === 'KeyK' && b.modifiers.length === 1 && b.modifiers[0] === 'primary'));
  }
});

test('the fixed ⌘K action is advertised only on macOS', () => {
  assert.equal(t.fixedShortcutAvailable('macos'), true);
  assert.equal(t.fixedShortcutAvailable('linux'), false);
  assert.equal(t.fixedShortcutAvailable('windows'), false);
  assert.equal(t.fixedShortcutAvailable(undefined), false);
});

test('time slot is fixed-width and right-aligned so badge dots never shift', () => {
  // "3m" vs "10m" used to change the width of the content-sized .icp-right,
  // moving the status badge (and its dot) horizontally between rows.
  const rule = t.CSS.split('\n').find(line => line.startsWith('.icp-time{'));
  assert.ok(rule, 'icp-time rule exists');
  assert.ok(rule.includes('width:32px'));
  assert.ok(rule.includes('flex:none'));
  assert.ok(rule.includes('text-align:right'));
});

test('badge capsule uses a theme-stable border, not the invisible layer background', () => {
  // In the light theme layer-1/2/3 are all #fff (same as the panel), so a
  // background-colored pill vanished on normal rows and appeared only on the
  // selected row's accent background, making the status column look misaligned.
  const rule = t.CSS.split('\n').find(line => line.startsWith('.icp-badge{'));
  assert.ok(rule, 'icp-badge rule exists');
  assert.ok(rule.includes('border:1px solid var(--dsw-alias-border-l1)'));
  assert.ok(rule.includes('background:transparent'));
  assert.ok(!rule.includes('background:var(--dsw-alias-bg-layer-1)'));
  assert.ok(t.CSS.includes('.icp-badge[data-tone=project]'));
});

test('opening always starts at the first row and ignores the initial hover', () => {
  // The Palette stays mounted while closed (returns null, not unmounted), so
  // active must reset on open — not only on query/filter/row-count changes —
  // or Cmd+K reopens with the previously selected row.
  assert.equal(t.nextActiveOnOpen(6), 0);
  assert.equal(t.nextActiveOnOpen(0), 0);
  // A panel appearing under a stationary pointer fires mouseover on the row
  // beneath the cursor; hover must not steal row 0 until a real pointermove.
  assert.equal(t.allowHoverSelection(true), false);
  assert.equal(t.allowHoverSelection(false), true);
});

// ------------------------------------------------- five-level session ordering
const priorityOptions = (extra = {}) => ({
  archivedSessionIds: [],
  includeSubagents: false,
  workspaceLabel: () => 'ws',
  ...extra,
});

test('orderSessions pins the current session to recentRank 0 even when stale and plain', () => {
  const list = {
    ids: ['cur', 'pending', 'unread', 'running'],
    byId: {
      cur: { displayTitle: 'Current', updatedAt: 1 },
      pending: { displayTitle: 'Pending', updatedAt: 900 },
      unread: { displayTitle: 'Unread', updatedAt: 800 },
      running: { displayTitle: 'Running', updatedAt: 700, running: true },
    },
  };
  const status = new Map([
    ['pending', { pendingInteraction: { kind: 'approval' } }],
    ['unread', { completionUnread: true }],
  ]);
  const rows = t.orderSessions(list, priorityOptions({ currentSessionId: 'cur', status }));
  assert.deepEqual(rows.map(r => r.id), ['cur', 'pending', 'unread', 'running']);
  assert.equal(rows[0].current, true);
  assert.equal(rows[0].recentRank, 0);
  assert.equal(rows[0].stateRank, 3);
  assert.ok(rows.slice(1).every(r => r.recentRank === t.SESSION_RECENT_FALLBACK && r.current === false));
  assert.ok(rows.slice(1).every(r => r.updatedAt > rows[0].updatedAt));
  // The shared comparator agrees: the current layer wins before any status tier.
  assert.ok(t.compareRowRank(rows[0], rows[1]) < 0);
  assert.ok(t.compareRowRank(rows[1], rows[0]) > 0);
});

test('orderSessions orders MRU hits 1..N and leaves misses at the fallback rank', () => {
  const list = {
    ids: ['s1', 's2', 's3', 's4'],
    byId: {
      s1: { displayTitle: 'One', updatedAt: 900 },
      s2: { displayTitle: 'Two', updatedAt: 800 },
      s3: { displayTitle: 'Three', updatedAt: 100 },
      s4: { displayTitle: 'Four', updatedAt: 700 },
    },
  };
  const recent = ['s3', 's1'];
  const rows = t.orderSessions(list, priorityOptions({ recentSessionIds: recent }));
  // s3 is MRU-first despite being the stalest; misses keep the updatedAt tie-break.
  assert.deepEqual(rows.map(r => r.id), ['s3', 's1', 's2', 's4']);
  assert.deepEqual(rows.map(r => r.recentRank),
    [1, 2, t.SESSION_RECENT_FALLBACK, t.SESSION_RECENT_FALLBACK]);
  assert.ok(rows.every(r => r.stateRank === 3 && r.current === false));
  // recentSessionRank reports the raw MRU index; 0 in a row is reserved for current.
  assert.equal(t.recentSessionRank(recent, 's3'), 0);
  assert.equal(t.recentSessionRank(recent, 's1'), 1);
  assert.equal(t.recentSessionRank(recent, 's2'), t.SESSION_RECENT_FALLBACK);
  assert.equal(t.recentSessionRank(undefined, 's3'), t.SESSION_RECENT_FALLBACK);
  assert.equal(t.recentSessionRank({}, 's3'), t.SESSION_RECENT_FALLBACK);
  // v0.1.20: the state layer is compared before MRU, so a pending miss
  // overtakes the MRU hits; inside the plain tier MRU order is unchanged.
  const status = new Map([['s2', { pendingInteraction: { kind: 'approval' } }]]);
  const withStatus = t.orderSessions(list, priorityOptions({ recentSessionIds: recent, status }));
  assert.deepEqual(withStatus.map(r => r.id), ['s2', 's3', 's1', 's4']);
  assert.equal(withStatus[0].stateRank, 0);
  assert.ok(t.compareRowRank(withStatus[0], withStatus[1]) < 0);
});

test('v0.1.20: status tier outranks MRU, MRU still orders inside one tier', () => {
  const list = {
    ids: ['plain-mru', 'pending-miss', 'unread-mru', 'plain-miss'],
    byId: {
      'plain-mru': { displayTitle: 'Plain MRU', updatedAt: 10 },
      'pending-miss': { displayTitle: 'Pending miss', updatedAt: 999 },
      'unread-mru': { displayTitle: 'Unread MRU', updatedAt: 5 },
      'plain-miss': { displayTitle: 'Plain miss', updatedAt: 998 },
    },
  };
  const status = new Map([
    ['pending-miss', { pendingInteraction: { kind: 'approval' } }],
    ['unread-mru', { completionUnread: true }],
  ]);
  const rows = t.orderSessions(list, priorityOptions({
    recentSessionIds: ['plain-mru', 'unread-mru'], status,
  }));
  assert.deepEqual(rows.map(r => r.id), ['pending-miss', 'unread-mru', 'plain-mru', 'plain-miss']);
  assert.deepEqual(rows.map(r => r.stateRank), [0, 1, 3, 3]);
  assert.deepEqual(rows.map(r => r.recentRank),
    [t.SESSION_RECENT_FALLBACK, 2, 1, t.SESSION_RECENT_FALLBACK]);
  // rankRows shares the same prefix, for an empty and a literal query.
  assert.deepEqual(t.rankRows(rows, '', 0).map(r => r.id), rows.map(r => r.id));
  assert.deepEqual(t.rankRows(rows, 'Plain', 0).map(r => r.id), ['plain-mru', 'plain-miss']);
});

test('pushRecentSession dedupes, caps and shrugs off bad input', () => {
  const original = ['a', 'b', 'c'];
  assert.deepEqual(t.pushRecentSession(original, 'd', 30).map(id => id), ['d', 'a', 'b', 'c']);
  // Reopening 'b' moves it to the front instead of duplicating it.
  assert.deepEqual(t.pushRecentSession(original, 'b', 30), ['b', 'a', 'c']);
  assert.deepEqual(original, ['a', 'b', 'c']); // no mutation
  assert.deepEqual(t.pushRecentSession(original, 'd', 2), ['d', 'a']);
  assert.deepEqual(t.pushRecentSession(original, 'd', 0), ['d', 'a', 'b', 'c']);
  // The default cap applies when limit is not positive.
  const full = Array.from({ length: t.SESSION_RECENT_LIMIT }, (_, i) => `s${i}`);
  const capped = t.pushRecentSession(full, 'new', t.SESSION_RECENT_LIMIT);
  assert.equal(capped.length, t.SESSION_RECENT_LIMIT);
  assert.equal(capped[0], 'new');
  assert.equal(capped.includes(`s${t.SESSION_RECENT_LIMIT - 1}`), false);
  assert.equal(t.pushRecentSession(full, 's5', t.SESSION_RECENT_LIMIT)[0], 's5');
  assert.equal(t.pushRecentSession(full, 's5', t.SESSION_RECENT_LIMIT).filter(id => id === 's5').length, 1);
  // Invalid ids return a copy of the original array; bad `recent` never throws.
  for (const bad of [undefined, null, 0, 1, {}, '', true]) {
    const copy = t.pushRecentSession(original, bad, 30);
    assert.deepEqual(copy, original);
    assert.notStrictEqual(copy, original);
  }
  for (const recent of [undefined, null, 0, 'x', {}]) {
    assert.deepEqual(t.pushRecentSession(recent, 'ok', 2), ['ok']);
  }
  assert.deepEqual(t.pushRecentSession(null, 7, 2), []);
});

test('orderSessions strictly layers pending > unread > running|failed > plain', () => {
  const list = {
    ids: ['p-new', 'p-old', 'u-new', 'u-old', 'f-new', 'r-old', 'n-new', 'n-old'],
    byId: {
      'p-new': { displayTitle: 'Pending new', updatedAt: 20 },
      'p-old': { displayTitle: 'Pending old', updatedAt: 10 },
      'u-new': { displayTitle: 'Unread new', updatedAt: 900 },
      'u-old': { displayTitle: 'Unread old', updatedAt: 800 },
      'f-new': { displayTitle: 'Failed new', updatedAt: 700 },
      'r-old': { displayTitle: 'Running old', updatedAt: 600, running: true },
      'n-new': { displayTitle: 'Plain new', updatedAt: 999 },
      'n-old': { displayTitle: 'Plain old', updatedAt: 998 },
    },
  };
  const status = new Map([
    ['p-new', { pendingInteraction: { kind: 'approval' }, completionUnread: true, completionFailed: true }],
    ['p-old', { pendingInteraction: {} }],
    ['u-new', { completionUnread: true, completionFailed: true }],
    ['u-old', { completionUnread: true }],
    ['f-new', { completionFailed: true }],
  ]);
  // No current and no MRU hits: every row shares the fallback recentRank.
  const rows = t.orderSessions(list, priorityOptions({ status, errorSessionIds: new Set(['r-old']) }));
  assert.deepEqual(rows.map(r => r.id),
    ['p-new', 'p-old', 'u-new', 'u-old', 'f-new', 'r-old', 'n-new', 'n-old']);
  assert.deepEqual(rows.map(r => r.stateRank), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.ok(rows.every(r => r.recentRank === t.SESSION_RECENT_FALLBACK && r.current === false));
  // Within a layer updatedAt descends; across layers even the stalest pending wins.
  assert.ok(rows[0].updatedAt > rows[1].updatedAt);
  assert.ok(rows[0].updatedAt < rows[6].updatedAt);
  assert.ok(t.compareRowRank(rows[0], rows[6]) < 0);
  // sessionStateRank normalizes bare rows and ignores non-boolean lookalikes.
  const bare = { key: 'action:x', kind: 'action', title: 'x', detail: '', keywords: '', updatedAt: 0 };
  assert.equal(t.sessionStateRank({}), 3);
  assert.equal(t.sessionStateRank(bare), 3);
  assert.equal(t.sessionStateRank({ ...bare, pending: 1, unread: 'true', running: 1, failed: 'yes' }), 3);
  assert.equal(t.sessionStateRank({ pending: true, unread: true, running: true }), 0);
  assert.equal(t.sessionStateRank({ unread: true, running: true }), 1);
  assert.equal(t.sessionStateRank({ failed: true }), 2);
  // compareRowRank derives the same ranks for rows without rank fields.
  assert.equal(t.compareRowRank(bare, rows[7]), 0);
  assert.equal(t.compareRowRank({ current: 1, recentRank: '0', stateRank: '0' }, bare), 0);
  assert.equal(t.compareRowRank(rows[6], rows[7]), 0);
});

test('rankRows agrees with orderSessions for an empty query, bare rows stay in the last tier', () => {
  const list = {
    ids: ['cur', 'mru', 'p', 'u', 'plain'],
    byId: {
      cur: { displayTitle: 'Current', updatedAt: 1 },
      mru: { displayTitle: 'MRU', updatedAt: 2 },
      p: { displayTitle: 'Pending', updatedAt: 900 },
      u: { displayTitle: 'Unread', updatedAt: 800 },
      plain: { displayTitle: 'Plain', updatedAt: 999 },
    },
  };
  const status = new Map([
    ['p', { pendingInteraction: { kind: 'approval' } }],
    ['u', { completionUnread: true }],
  ]);
  const base = t.orderSessions(list, priorityOptions({ currentSessionId: 'cur', recentSessionIds: ['mru'], status }));
  const keys = base.map(r => r.key);
  assert.deepEqual(keys, [
    'session:cur', 'session:p', 'session:u', 'session:mru', 'session:plain',
  ]);
  assert.deepEqual(t.rankRows(base, '', 0).map(r => r.key), keys);
  assert.deepEqual(t.rankRows(base, '', 3).map(r => r.key), keys.slice(0, 3));
  // Bare non-session rows carry no rank fields: fallback recentRank, stateRank 3.
  const bare = [
    { key: 'action:x', kind: 'action', title: 'x', detail: '', keywords: '', updatedAt: 0 },
    { key: 'action:y', kind: 'action', title: 'y', detail: '', keywords: '', updatedAt: 50 },
    { key: 'action:z', kind: 'action', title: 'z', detail: '', keywords: '', updatedAt: 10 },
  ];
  assert.ok(bare.every(r => t.sessionStateRank(r) === 3));
  assert.equal(t.compareRowRank(base[4], bare[0]), 0);
  assert.ok(t.compareRowRank(base[0], bare[0]) < 0);
  const mixed = [bare[0], ...base.slice(0, 2), bare[1], ...base.slice(2), bare[2]];
  const ordered = t.rankRows(mixed, '', 0);
  assert.deepEqual(ordered.map(r => r.key), [
    'session:cur', 'session:p', 'session:u', 'session:mru', 'session:plain',
    'action:y', 'action:z', 'action:x',
  ]);
  // Session order and bare-row internal order are both unchanged (zero impact).
  assert.deepEqual(ordered.filter(r => r.kind === 'session').map(r => r.key), t.rankRows(base, '', 0).map(r => r.key));
  assert.deepEqual(ordered.filter(r => r.key.startsWith('action:')).map(r => r.key),
    t.rankRows(bare, '', 0).map(r => r.key));
  assert.deepEqual(t.rankRows(mixed, '', 5).map(r => r.key), ordered.slice(0, 5).map(r => r.key));
});

test('rankRows keeps the state partition for a literal query without touching scoreRow', () => {
  const list = {
    ids: ['p', 'lit'],
    byId: {
      p: { displayTitle: 'Unrelated pending', updatedAt: 10, cwd: '/data/abc' },
      lit: { displayTitle: 'abc project', updatedAt: 900 },
    },
  };
  const status = new Map([['p', { pendingInteraction: { kind: 'approval' } }]]);
  const rows = t.orderSessions(list, priorityOptions({ status }));
  const query = 'abc';
  // The plain row is a literal title prefix (5), the pending row only a keywords hit.
  assert.ok(t.scoreRow(rows[1], query) > t.scoreRow(rows[0], query));
  assert.ok(t.scoreRow(rows[0], query) > 0);
  assert.deepEqual(rows.map(r => r.stateRank), [0, 3]);
  assert.ok(t.compareRowRank(rows[0], rows[1]) < 0);
  assert.deepEqual(t.rankRows(rows, query, 0).map(r => r.id), ['p', 'lit']);
  assert.deepEqual(t.rankRows(rows, query, 1).map(r => r.id), ['p']);
  // The partition is not a score bonus: scoring ignores rank/badge fields.
  const naked = row('x', rows[1].title, rows[1].updatedAt, { detail: rows[1].detail, keywords: rows[1].keywords });
  assert.equal(t.scoreRow(rows[1], query), t.scoreRow(naked, query));
  assert.equal(t.scoreRow({ ...naked, current: true, recentRank: 0, stateRank: 0, pending: true }, query),
    t.scoreRow(naked, query));
});

// ------------------------------------------ Ctrl+number session jump (v0.1.15)
const sessionRow = (key, extra = {}) => row(key, `Title ${key}`, 0, { kind: 'session', ...extra });

test('jumpTargets numbers session rows after the first, in visible order', () => {
  const visible = [
    sessionRow('session:cur', { current: true }),
    row('action:x', 'Action', 0, { kind: 'action' }),
    sessionRow('session:b'),
    sessionRow('session:c', { pending: true }),
    row('workspace:w', 'Workspace', 0, { kind: 'workspace' }),
    sessionRow('session:d'),
  ];
  // The first visible row is never numbered; non-session rows do not take a
  // number, so Ctrl+1 is the second row of the dropdown that is a session.
  assert.deepEqual(t.jumpTargets(visible).map(r => r.key),
    ['session:b', 'session:c', 'session:d']);
  assert.deepEqual(t.jumpTargets(visible.slice(0, 1)), []);
  assert.deepEqual(t.jumpTargets([]), []);
  assert.deepEqual(t.jumpTargets(undefined), []);
  assert.deepEqual(t.jumpTargets(null), []);
  // Number n targets out[n-1]; the first row is not part of the mapping.
  const targets = t.jumpTargets(visible);
  assert.equal(targets[0].key, 'session:b');
  assert.ok(targets.every(r => r.kind === 'session'));
  // Single-digit gesture: at most 9 targets, missing input never throws.
  const long = [sessionRow('session:cur'), ...Array.from({ length: 20 }, (_, i) => sessionRow(`session:s${i}`))];
  assert.equal(t.jumpTargets(long).length, 9);
  assert.deepEqual(t.jumpTargets(long, 3).map(r => r.key), ['session:s0', 'session:s1', 'session:s2']);
});

test('paletteKey: Ctrl+1..9 jumps to a numbered session', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('1', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('9', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.jump, [1, 9]);
  // Only a bare Ctrl qualifies; 0 and multi-digit strings are not gestures.
  assert.equal(t.paletteKey(event('0', { ctrlKey: true }), info), false);
  assert.equal(t.paletteKey(event('10', { ctrlKey: true }), info), false);
  assert.equal(t.paletteKey(event('1', { ctrlKey: true, metaKey: true }), info), false);
  assert.equal(t.paletteKey(event('1', { ctrlKey: true, shiftKey: true }), info), false);
  assert.equal(t.paletteKey(event('1', { ctrlKey: true, altKey: true }), info), false);
  assert.equal(t.paletteKey(event('1'), info), false);
  assert.deepEqual(calls.jump, [1, 9]);
  // No jump callback, or a number with no target, passes the key through.
  const noJump = keyInfo({ jump: undefined });
  assert.equal(t.paletteKey(noJump.event('1', { ctrlKey: true }), noJump.info), false);
  const miss = keyInfo({ jump: () => false });
  const missed = miss.event('7', { ctrlKey: true });
  assert.equal(t.paletteKey(missed, miss.info), false);
  assert.equal(missed.prevented, 0);
  assert.equal(missed.stopped, 0);
  assert.equal(missed.immediate, 0);
  // Existing chords still win and do not double-fire the jump.
  assert.equal(t.paletteKey(event('c', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('k', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.jump, [1, 9]);
  assert.deepEqual(calls.copy, ['a']);
});

test('CSS reserves a fixed-width jump-number slot for every row', () => {
  assert.match(t.CSS, /\.icp-index\{[^}]*width:18px/);
  assert.match(t.CSS, /\.icp-index\[data-set=true\]/);
});

// ------------------------------ closed-palette conversation scroll (v0.1.16)
const scrollEvent = (key, extra = {}) => ({
  key, keyCode: 0, isComposing: false,
  ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  ...extra,
});

test('scrollDirection maps bare Ctrl+K/J to up/down and guards IME and modifiers', () => {
  assert.equal(t.scrollDirection(scrollEvent('k', { ctrlKey: true })), -1);
  assert.equal(t.scrollDirection(scrollEvent('j', { ctrlKey: true })), 1);
  assert.equal(t.scrollDirection(scrollEvent('K', { ctrlKey: true })), -1);
  assert.equal(t.scrollDirection(scrollEvent('J', { ctrlKey: true })), 1);
  for (const extra of [
    {}, { metaKey: true }, { altKey: true }, { shiftKey: true },
    { ctrlKey: true, metaKey: true }, { ctrlKey: true, shiftKey: true },
  ]) {
    assert.equal(t.scrollDirection(scrollEvent('k', extra)), 0);
    assert.equal(t.scrollDirection(scrollEvent('j', extra)), 0);
  }
  assert.equal(t.scrollDirection(scrollEvent('k', { ctrlKey: true, isComposing: true })), 0);
  assert.equal(t.scrollDirection(scrollEvent('Process', { ctrlKey: true })), 0);
  assert.equal(t.scrollDirection(scrollEvent('j', { ctrlKey: true, keyCode: 229 })), 0);
  assert.equal(t.scrollDirection(scrollEvent('h', { ctrlKey: true })), 0);
  assert.equal(t.scrollDirection(scrollEvent('1', { ctrlKey: true })), 0);
});

test('scrollEdge maps bare Ctrl+U/D to top/bottom and guards IME and modifiers (v0.1.19)', () => {
  assert.equal(t.scrollEdge(scrollEvent('u', { ctrlKey: true })), 'top');
  assert.equal(t.scrollEdge(scrollEvent('d', { ctrlKey: true })), 'bottom');
  assert.equal(t.scrollEdge(scrollEvent('U', { ctrlKey: true })), 'top');
  assert.equal(t.scrollEdge(scrollEvent('D', { ctrlKey: true })), 'bottom');
  for (const extra of [
    {}, { metaKey: true }, { altKey: true }, { shiftKey: true },
    { ctrlKey: true, metaKey: true }, { ctrlKey: true, shiftKey: true },
  ]) {
    assert.equal(t.scrollEdge(scrollEvent('u', extra)), null);
    assert.equal(t.scrollEdge(scrollEvent('d', extra)), null);
  }
  assert.equal(t.scrollEdge(scrollEvent('u', { ctrlKey: true, isComposing: true })), null);
  assert.equal(t.scrollEdge(scrollEvent('Process', { ctrlKey: true })), null);
  assert.equal(t.scrollEdge(scrollEvent('d', { ctrlKey: true, keyCode: 229 })), null);
  assert.equal(t.scrollEdge(scrollEvent('k', { ctrlKey: true })), null);
  assert.equal(t.scrollEdge(scrollEvent('j', { ctrlKey: true })), null);
  // Edge keys never double as a step scroll, and step keys never jump to an edge.
  assert.equal(t.scrollDirection(scrollEvent('u', { ctrlKey: true })), 0);
  assert.equal(t.scrollDirection(scrollEvent('d', { ctrlKey: true })), 0);
  assert.equal(t.scrollEdge(scrollEvent('k', { ctrlKey: true })), null);
});

test('previousSessionKey accepts only bare Ctrl+- and guards IME and modifiers (v0.1.21)', () => {
  assert.equal(t.previousSessionKey(scrollEvent('-', { ctrlKey: true })), true);
  assert.equal(t.previousSessionKey(scrollEvent('_', { ctrlKey: true, code: 'Minus' })), true);
  for (const extra of [
    {}, { metaKey: true }, { altKey: true }, { shiftKey: true },
    { ctrlKey: true, metaKey: true }, { ctrlKey: true, shiftKey: true },
  ]) {
    assert.equal(t.previousSessionKey(scrollEvent('-', extra)), false);
  }
  assert.equal(t.previousSessionKey(scrollEvent('-', { ctrlKey: true, isComposing: true })), false);
  assert.equal(t.previousSessionKey(scrollEvent('Process', { ctrlKey: true })), false);
  assert.equal(t.previousSessionKey(scrollEvent('-', { ctrlKey: true, keyCode: 229 })), false);
  assert.equal(t.previousSessionKey(scrollEvent('k', { ctrlKey: true })), false);
  // No overlap with the other bare-ctrl gestures.
  assert.equal(t.scrollDirection(scrollEvent('-', { ctrlKey: true })), 0);
  assert.equal(t.scrollEdge(scrollEvent('-', { ctrlKey: true })), null);
  assert.equal(t.composerFocusKey(scrollEvent('-', { ctrlKey: true })), false);
});

test('previousSessionId picks the newest MRU entry that is not current (v0.1.21)', () => {
  assert.equal(t.previousSessionId(['cur', 'a', 'b'], 'cur'), 'a');
  assert.equal(t.previousSessionId(['a', 'cur', 'b'], 'cur'), 'a');
  assert.equal(t.previousSessionId(['a', 'b'], undefined), 'a');
  assert.equal(t.previousSessionId(['cur'], 'cur'), null);
  assert.equal(t.previousSessionId([], 'cur'), null);
  assert.equal(t.previousSessionId(null, 'cur'), null);
  assert.equal(t.previousSessionId(['', null, 7, 'b'], 'cur'), 'b');
  assert.equal(t.previousSessionId(['cur', 'cur', 'x'], 'cur'), 'x');
});

test('composerFocusKey accepts only bare Ctrl+I and guards IME', () => {
  assert.equal(t.composerFocusKey(scrollEvent('i', { ctrlKey: true })), true);
  assert.equal(t.composerFocusKey(scrollEvent('I', { ctrlKey: true })), true);
  for (const extra of [{}, { metaKey: true }, { shiftKey: true }, { altKey: true }, { ctrlKey: true, metaKey: true }]) {
    assert.equal(t.composerFocusKey(scrollEvent('i', extra)), false);
  }
  assert.equal(t.composerFocusKey(scrollEvent('i', { ctrlKey: true, isComposing: true })), false);
  assert.equal(t.composerFocusKey(scrollEvent('Process', { ctrlKey: true })), false);
  assert.equal(t.composerFocusKey(scrollEvent('i', { ctrlKey: true, keyCode: 229 })), false);
  assert.equal(t.composerFocusKey(scrollEvent('k', { ctrlKey: true })), false);
  assert.equal(t.scrollDirection(scrollEvent('i', { ctrlKey: true })), 0);
});

test('findScrollport prefers the official anchor, then the conversation body', () => {
  const anchor = { clientHeight: 900 };
  const doc = {
    querySelectorAll: () => [anchor], querySelector: () => null,
    activeElement: null, body: {}, documentElement: {}, defaultView: null,
  };
  assert.equal(t.findScrollport(doc), anchor);
  // A zero-height anchor is skipped; a later visible one still wins.
  const visible = { clientHeight: 700 };
  assert.equal(t.findScrollport({ ...doc, querySelectorAll: () => [{ clientHeight: 0 }, visible] }), visible);
  // No anchor: derive the scrollport from official conversation markers only.
  const body = { parentElement: null };
  const scrollBody = { clientHeight: 800, scrollHeight: 2000, parentElement: body };
  const marker = { parentElement: scrollBody };
  const doc2 = {
    querySelectorAll: () => [], querySelector: () => marker,
    activeElement: null, body, documentElement: {},
    defaultView: { getComputedStyle: () => ({ overflowY: 'auto' }) },
  };
  assert.equal(t.findScrollport(doc2), scrollBody);
  assert.equal(t.findScrollport({ ...doc2, querySelectorAll: () => [{ clientHeight: 0 }] }), scrollBody);
});

test('findScrollport never picks a scrollable card/sidebar from event.target (v0.1.18)', () => {
  const body = { parentElement: null };
  const sidebar = { clientHeight: 900, scrollHeight: 1600, parentElement: body };
  const cardWrap = { clientHeight: 300, scrollHeight: 900, parentElement: sidebar };
  const tableCell = { nodeType: 1, clientHeight: 20, scrollHeight: 20, parentElement: cardWrap };
  const doc = {
    querySelectorAll: () => [], querySelector: () => null,
    activeElement: tableCell, body, documentElement: {},
    defaultView: { getComputedStyle: () => ({ overflowY: 'auto' }) },
  };
  // Without official conversation markers there is nothing safe to scroll.
  assert.equal(t.findScrollport(doc, tableCell), null);
  // With the official anchor present, a target deep inside a genui table still
  // scrolls the conversation, never the table wrap or the sidebar.
  const anchor = { clientHeight: 900 };
  assert.equal(t.findScrollport({ ...doc, querySelectorAll: () => [anchor] }, tableCell), anchor);
});

test('emitReadingIntent sends only a non-bubbling scroll key to the scrollport (v0.1.18)', () => {
  const dispatched = [];
  class FakeKeyboardEvent {
    constructor(type, options) { Object.assign(this, { type }, options); }
  }
  const scrollport = { dispatchEvent: ev => { dispatched.push(ev); return true; } };
  const doc = { defaultView: { KeyboardEvent: FakeKeyboardEvent } };
  assert.equal(t.emitReadingIntent(doc, scrollport), true);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].type, 'keydown');
  assert.equal(dispatched[0].key, 'ArrowDown'); // one of the host's SCROLL_KEYS
  assert.equal(dispatched[0].bubbles, false);  // never reaches React/bubble handlers
  assert.equal(dispatched[0].cancelable, false);
  assert.equal(t.emitReadingIntent({ defaultView: null }, scrollport), false);
  assert.equal(t.emitReadingIntent(doc, null), false);
  assert.equal(dispatched.length, 1);
});

test('closed-palette scroll and open-palette selection use the same bare-ctrl gesture', () => {
  // When the palette is open, paletteKey still moves the selection with the
  // same keys; the scroll effect returns early on store.open and never fires.
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('k', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('j', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.active, [2, 1]);
  assert.equal(t.scrollDirection(scrollEvent('k', { ctrlKey: true })),
    -t.scrollDirection(scrollEvent('j', { ctrlKey: true })));
});
