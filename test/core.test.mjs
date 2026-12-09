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
