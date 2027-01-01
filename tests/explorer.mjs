import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { preferences } from '../src/options.ts';

test('explorer rules track nested indexes even without mounted file rows', () => {
  const bundle = buildSync({
    entryPoints: ['src/navigation.ts'], bundle: true, write: false,
    external: ['obsidian'], format: 'cjs',
  });
  const mod = { exports: {} };
  new Function('module', 'require', 'CSS', bundle.outputFiles[0].text)(
    mod, () => ({}), { escape: (value) => value.replaceAll('"', '\\"') },
  );
  const folders = ['/', 'A', 'A/附件', 'B/附件', 'A/"quoted"'];
  const vault = {
    getAllFolders: () => folders.map(path => ({ path, isRoot: () => path === '/' })),
    getFileByPath: () => null,
  };
  const prefs = preferences(null);
  const nav = new mod.exports.Navigation({ vault }, prefs, () => {});
  const rules = nav.explorerRules();
  assert.equal(rules.split('\n').length, 4);
  for (const path of ['A/A.md', 'A/附件/附件.md', 'B/附件/附件.md', 'A/\\"quoted\\"/\\"quoted\\".md']) {
    assert.ok(rules.includes('.nav-file-title[data-path="' + path + '"]'));
  }
  folders[2] = 'A/New';
  assert.ok(!nav.explorerRules().includes('A/附件/附件.md'));
  assert.ok(nav.explorerRules().includes('A/New/New.md'));
  prefs.hideFolderNote = false;
  assert.equal(nav.explorerRules(), '');
});
