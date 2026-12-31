import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, reference, rewrite, seed, controlled } from '../src/indexes.ts';
import { preferences } from '../src/options.ts';
const dirs = ['/', 'A', 'A/B', 'A/B/C', 'D', 'D/B'];
const files = [
  'Home.md',
  'A/A.md',
  'A/a1.md',
  'A/B/B.md',
  'A/B/C/example.md',
  'D/B/example.md',
  'A/B/map.canvas',
];
const all = () => plan(dirs, files, preferences(null));
const edges = (b) => b.items.map((item) => item.path);
test('independent roots, immediate children, no self links', () => {
  const m = all();
  assert(!m.has('/'));
  assert.deepEqual(edges(m.get('A')), ['A/B/B.md', 'A/a1.md']);
  assert.deepEqual(edges(m.get('A/B')), ['A/B/C/C.md', 'A/B/map.canvas']);
  assert.deepEqual(edges(m.get('D')), ['D/B/B.md']);
  assert(![...m.values()].flatMap(edges).includes('Home.md'));
});
test('duplicate titles resolve to their full paths', () => {
  assert.equal(reference('A/B/C/example.md'), '[[A/B/C/example|example]]');
  assert.equal(reference('D/B/example.md'), '[[D/B/example|example]]');
  assert.equal(reference('D/Topic #1.md'), '[Topic #1](D/Topic%20%231.md)');
});
test('legacy sections retain markers, line endings and handwritten content', () => {
  const b = all().get('A');
  for (const id of ['lin', 'eason'])
    for (const nl of ['\n', '\r\n']) {
      const doc = [
        '# A',
        '[[Manual]]',
        '',
        '<!-- ' + id + '-folder-map:start -->',
        '',
        '## 子文件夹',
        '',
        '- [[A/B/B|B]]',
        '',
        '## 笔记',
        '',
        '- [[A/a1|a1]]',
        '',
        '<!-- ' + id + '-folder-map:end -->',
        'Keep me',
      ].join(nl);
      assert.equal(rewrite(doc, b, false), doc);
      const english = rewrite(doc, b, true);
      assert(english.includes('## Notes'));
      assert.equal(rewrite(english, b, false), doc);
    }
});
test('unselected branches clear only managed entries', () => {
  const b = all().get('A'),
    doc = rewrite('Intro [[Manual]]', b, false) + '\nClosing';
  const off = plan(dirs, files, preferences({ efmRoots: ['D'] })).get('A');
  const cleared = rewrite(doc, off, false);
  assert(cleared.includes('[[Manual]]'));
  assert(!cleared.includes('a1'));
  assert(cleared.endsWith('Closing'));
  assert.equal(rewrite(cleared, b, false), doc);
  assert.equal(rewrite('Intro', off, false), 'Intro');
});
test('unrecognized or invalid sections fail closed', () => {
  const b = all().get('A'),
    doc = rewrite(seed('A'), b, true);
  assert(controlled(doc));
  for (const text of [doc + doc, doc.split(':end')[0], doc.replace('## Notes', 'Handwritten')])
    assert.throws(() => rewrite(text, b, true));
});
test('paths, wildcard exclusions, whitelists, canvas setting and empty selection', () => {
  const m = plan(
    dirs,
    files,
    preferences({
      excludeFolders: [{ path: 'B*' }],
      whitelistFolders: [{ path: 'A/B' }],
      efmCanvas: false,
    }),
  );
  assert(!m.get('D/B').selected);
  assert(m.get('A/B/C').selected);
  assert(!edges(m.get('A/B')).some((p) => p.endsWith('.canvas')));
  assert([...plan(dirs, files, preferences({ efmRoots: [] })).values()].every((b) => !b.selected));
});
test('moves, renames and removals update exactly one list per affected folder', () => {
  const before = all(),
    after = plan(dirs, ['D/B/renamed.md'], preferences(null));
  assert(!edges(after.get('A')).includes('A/a1.md'));
  assert.deepEqual(edges(after.get('D/B')), ['D/B/renamed.md']);
  assert.deepEqual(edges(before.get('D')), edges(after.get('D')));
});
test('existing preferences override defaults without losing unknown keys', () => {
  const original = { efmAuto: false, efmRoots: ['D'], custom: 'keep' };
  const p = preferences(original);
  assert.equal(p.custom, 'keep');
  assert(!p.efmAuto);
  assert(p.efmNativeFolders && p.hideFolderNote && p.efmCanvas);
  assert.equal(p.efmLanguage, 'zh');
  assert.deepEqual(p.efmRoots, ['D']);
});
