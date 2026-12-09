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
  const calls = { active: [], close: 0, choose: [], filter: [] };
  const info = {
    visible: [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
    active: 0,
    close: () => { calls.close++; },
    choose: row => calls.choose.push(row && row.key),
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

test('paletteKey: Ctrl+K up / Ctrl+J down (vim)', () => {
  const { info, calls, event } = keyInfo();
  assert.equal(t.paletteKey(event('k', { ctrlKey: true }), info), true);
  assert.equal(t.paletteKey(event('j', { ctrlKey: true }), info), true);
  assert.deepEqual(calls.active, [2, 1]);
  // Meta+K is the Cmd+K launcher, not a palette-internal move.
  assert.equal(t.paletteKey(event('k', { metaKey: true }), info), false);
  assert.equal(t.paletteKey(event('j', { metaKey: true, ctrlKey: true }), info), false);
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
  assert.deepEqual(rows.map(r => r.id), ['u-new', 'u-old', 'r-new', 'r-old']);
  assert.deepEqual(rows.map(r => r.unread), [true, true, false, false]);
  assert.equal(rows.find(r => r.id === 'r-new').current, true);
  // Status entries for excluded rows must not loosen blank/archived/subagent filters.
  const withSub = t.orderSessions(unreadList, unreadOptions({ includeSubagents: true }));
  assert.deepEqual(withSub.map(r => r.id), ['sub', 'u-new', 'u-old', 'r-new', 'r-old']);
  assert.deepEqual(withSub.map(r => r.unread), [true, true, true, false, false]);
});

test('orderSessions defends against missing, undefined and non-Map status sources', () => {
  const expected = ['u-new', 'r-new', 'u-old', 'r-old'];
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
  assert.deepEqual(rows.map(r => r.id), ['u-new', 'r-old', 'r-new', 'u-old']);
  assert.deepEqual(rows.map(r => r.unread), [true, true, false, false]);
});

test('rankRows agrees with orderSessions for an empty query', () => {
  const base = t.orderSessions(unreadList, unreadOptions());
  assert.deepEqual(t.rankRows(base, '', 0).map(r => r.key), base.map(r => r.key));
  assert.deepEqual(t.rankRows(base, '', 2).map(r => r.key), base.slice(0, 2).map(r => r.key));
  // Non-session rows have no `unread` field; they join the read partition.
  const mixed = [row('w', 'Workspace', 990), ...base, row('a', 'Action', 0)];
  assert.deepEqual(t.rankRows(mixed, '', 0).map(r => r.key), [
    'session:u-new', 'session:u-old', 'w', 'session:r-new', 'session:r-old', 'a',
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
  assert.deepEqual(t.rankRows(base, 'report', 0).map(r => r.id), ['u-new', 'u-old', 'r-new', 'r-old']);
  assert.deepEqual(t.rankRows(base, 'report', 0).map(r => r.unread), [true, true, false, false]);
  assert.deepEqual(t.rankRows(base, 'report', 3).map(r => r.id), ['u-new', 'u-old', 'r-new']);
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
  assert.deepEqual(rows.map(r => r.id), ['u-new', 'u-old', 'r-new', 'r-old']);
  assert.equal(rows.find(r => r.id === 'u-new').pending, true);
  assert.equal(rows.find(r => r.id === 'r-new').failed, true);
  assert.equal(rows.find(r => r.id === 'r-old').failed, true);
  assert.ok(rows.every(r => r.pending === true || r.pending === false));
  assert.ok(rows.every(r => r.failed === true || r.failed === false));
  // Badge flags never loosen blank/archived/subagent filtering.
  const withSub = t.orderSessions(unreadList, unreadOptions({ status, includeSubagents: true }));
  assert.deepEqual(withSub.map(r => r.id), ['u-new', 'u-old', 'sub', 'r-new', 'r-old']);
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
