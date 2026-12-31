// Interchange format for managed sections in Markdown notes.
export type Group = 'branch' | 'note' | 'board';
export type Entry = { path: string; group: Group };
export type Branch = { path: string; index: string; selected: boolean; items: Entry[] };
export type Rule = { path?: string; string?: string; subFolders?: boolean; type?: string };
export interface Scope {
  efmRoots: string[] | null;
  efmCanvas: boolean;
  excludeFolders: Rule[];
  whitelistFolders: Rule[];
}
export const leaf = (path: string) => path.substring(path.lastIndexOf('/') + 1);
export const parent = (path: string) => path.substring(0, Math.max(0, path.lastIndexOf('/')));
export const indexFor = (path: string) => path + '/' + leaf(path) + '.md';
const collator = new Intl.Collator('zh-CN', { numeric: true });
export const compare = (a: string, b: string) => collator.compare(a, b);

function matches(path: string, rules: Rule[]) {
  return rules.some((rule) => {
    const key = (rule.path || rule.string || '').trim().replace(/^\/+|\/+$/g, '');
    if (!key) return false;
    if (rule.type === 'pattern' || key.includes('*')) {
      const glob = key
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
      return (rule.subFolders === false ? [leaf(path)] : path.split('/')).some((name) =>
        new RegExp('^' + glob + '$', 'i').test(name),
      );
    }
    return path === key || (rule.subFolders !== false && path.startsWith(key + '/'));
  });
}
export function plan(folders: string[], documents: string[], config: Scope) {
  const result = new Map<string, Branch>();
  for (const path of folders) {
    if (!path || path === '/') continue;
    const root = path.split('/')[0];
    const allowed = config.efmRoots === null || config.efmRoots.includes(root);
    const selected =
      allowed && (!matches(path, config.excludeFolders) || matches(path, config.whitelistFolders));
    result.set(path, { path, index: indexFor(path), selected, items: [] });
  }
  for (const branch of result.values()) {
    const owner = result.get(parent(branch.path));
    if (owner?.selected && branch.selected) owner.items.push({ path: branch.index, group: 'branch' });
  }
  for (const path of documents) {
    const owner = result.get(parent(path));
    if (!owner?.selected || path === owner.index) continue;
    if (/\.md$/i.test(path)) owner.items.push({ path, group: 'note' });
    else if (config.efmCanvas && /\.canvas$/i.test(path)) owner.items.push({ path, group: 'board' });
  }
  return result;
}

const headers = {
  branch: ['子文件夹', 'Folders'],
  note: ['笔记', 'Notes'],
  board: ['白板', 'Canvases'],
};
export function reference(path: string) {
  const target = path.replace(/\.md$/i, '');
  if (/[|#[\]^<>]/.test(path)) {
    const uri = path
      .split('/')
      .map((segment) => encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29'))
      .join('/');
    return '[' + leaf(target).replace(/([[\]])/g, '\\$1') + '](' + uri + ')';
  }
  return '[[' + target + '|' + leaf(target) + ']]';
}
function list(items: Entry[], english: boolean, eol: string) {
  const rows: string[] = [];
  for (const group of ['branch', 'note', 'board'] as const) {
    const names = items
      .filter((item) => item.group === group)
      .map((item) => item.path)
      .sort(compare);
    if (names.length)
      rows.push(
        '',
        '## ' + headers[group][Number(english)],
        '',
        ...names.map((path) => '- ' + reference(path)),
      );
  }
  return ['', ...rows, ''].join(eol) + eol;
}
const delimiter = /^<!-- (lin|eason)-folder-map:(start|end) -->[ \t]*(?=\r?$)/gm;
export function controlled(text: string) {
  return Array.from(text.matchAll(delimiter)).length > 0;
}
export function rewrite(text: string, branch: Branch, english: boolean) {
  const markers = Array.from(text.matchAll(delimiter));
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  if (!markers.length) {
    if (!branch.selected) return text;
    const pad = !text || text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
    return (
      text +
      pad +
      '<!-- eason-folder-map:start -->' +
      list(branch.items, english, eol) +
      '<!-- eason-folder-map:end -->' +
      eol
    );
  }
  const [open, close] = markers;
  if (markers.length !== 2 || open[1] !== close[1] || open[2] !== 'start' || close[2] !== 'end')
    throw Error('Invalid index markers');
  const begin = open.index + open[0].length;
  const previous = text.slice(begin, close.index);
  for (const line of previous.split(/\r?\n/)) {
    if (
      line.trim() &&
      !/^(?:## (?:子文件夹|笔记|白板|Folders|Notes|Canvases)|- (?:\[\[.+\]\]|\[.+\]\(.+\)))$/.test(line)
    )
      throw Error('Unrecognized content inside index');
  }
  return text.substring(0, begin) + list(branch.items, english, eol) + text.substring(close.index);
}
export function seed(path: string) {
  const name = leaf(path);
  const bucket = Array.from(name).reduce((total, ch) => (total + ch.charCodeAt(0)) % 8, 0) + 1;
  return [
    '---',
    'tags:',
    '  - folder-index',
    '  - folder-color-' + bucket,
    '---',
    '',
    '# ' + name,
    '',
    '',
  ].join('\n');
}
