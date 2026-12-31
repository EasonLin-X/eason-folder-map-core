import {
  TFile,
  TFolder,
  MarkdownRenderChild,
  parseYaml,
  debounce,
  stringifyYaml,
  normalizePath,
} from 'obsidian';
import type EasonFolderMap from './main.ts';
import { compare, parent, indexFor, reference } from './indexes.ts';
import type { Prefs } from './options.ts';

type Options = Prefs['defaultOverview'];
type Node = { file: TFolder | TFile; children: Node[] };
function collect(dir: TFolder, source: string, o: Options, depth = 1): Node[] {
  if (depth > Math.min(30, o.depth)) return [];
  const items: Node[] = [];
  const allowed = new Set(o.includeTypes);
  for (const file of dir.children) {
    if (file.path === source) continue;
    if (file instanceof TFolder) {
      const children = collect(file, source, o, depth + 1);
      if (!allowed.has('folder')) items.push(...children);
      else if (children.length || o.showEmptyFolders || file.children.length)
        items.push({ file, children });
    } else if (file instanceof TFile) {
      if (!o.showFolderNotes && file.path === indexFor(dir.path)) continue;
      const kind =
        file.extension === 'md'
          ? 'markdown'
          : /^(png|jpg|jpeg|gif|webp|svg)$/i.test(file.extension)
            ? 'image'
            : file.extension;
      if (allowed.has('all') || allowed.has(kind) || allowed.has(file.extension))
        items.push({ file, children: [] });
    }
  }
  return items.sort(({ file: a }, { file: b }) => {
    if (a instanceof TFolder !== b instanceof TFolder) return a instanceof TFolder ? -1 : 1;
    const sign = o.sortByAsc ? 1 : -1;
    if (o.sortBy !== 'name' && a instanceof TFile && b instanceof TFile) {
      const key = o.sortBy === 'created' ? 'ctime' : 'mtime';
      return sign * (a.stat[key] - b.stat[key]);
    }
    return sign * compare(a.name, b.name);
  });
}
export function registerOverview(core: EasonFolderMap) {
  const { vault, workspace } = core.app;
  const folder = (path: string, source: string) =>
    path ? vault.getFolderByPath(normalizePath(path)) : vault.getFolderByPath(parent(source) || '/');
  core.addCommand({
    id: 'insert-folder-overview',
    name: core.t('插入目录概览', 'Insert folder overview'),
    editorCallback: (editor, view) => {
      if (!view.file) return;
      const options = core.config.defaultOverview;
      const dir = folder(options.folderPath, view.file.path);
      if (!dir) return;
      const lines = ['```folder-overview', stringifyYaml(options).trim(), '```'];
      if (options.useActualLinks) {
        const links = (nodes: Node[]) => {
          for (const { file, children } of nodes) {
            const note = file instanceof TFolder ? vault.getFileByPath(indexFor(file.path)) : file;
            if (note && note.path !== view.file?.path)
              lines.push(
                options.useWikilinks
                  ? reference(note.path)
                  : core.app.fileManager.generateMarkdownLink(note, view.file?.path ?? ''),
              );
            links(children);
          }
        };
        if (options.hideLinkList) lines.push('<span class="efmap-links">');
        links(collect(dir, view.file.path, options));
        if (options.hideLinkList) lines.push('</span>');
      }
      editor.replaceSelection(lines.join('\n') + '\n');
    },
  });
  core.registerMarkdownCodeBlockProcessor('folder-overview', (source, el, ctx) => {
    let o: Options;
    try {
      o = { ...core.config.defaultOverview, ...(parseYaml(source) as Partial<Options>) };
      if (!Array.isArray(o.includeTypes)) throw Error();
    } catch {
      el.setText(core.t('概览设置格式有误', 'Invalid overview settings'));
      return;
    }
    if (o.hideFolderOverview) return;
    const child = new MarkdownRenderChild(el);
    ctx.addChild(child);
    const expanded = new Map<string, boolean>();
    const render = () => {
      el.empty();
      const dir = folder(o.folderPath, ctx.sourcePath);
      if (!dir) {
        el.setText(core.t('未找到文件夹', 'Folder not found'));
        return;
      }
      el.addClass('efmap-overview');
      if (o.showTitle) el.createEl('h3', { text: o.title.replaceAll('{{folderName}}', () => dir.name) });
      const draw = (rows: Node[], container: HTMLElement) => {
        for (const { file, children } of rows) {
          if (file instanceof TFolder) {
            if (o.style === 'explorer') {
              const d = container.createEl('details');
              d.open = expanded.get(file.path) ?? !o.alwaysCollapse;
              d.ontoggle = () => {
                if (o.storeFolderCondition) expanded.set(file.path, d.open);
              };
              const label = d.createEl('summary', { text: file.name });
              if (o.disableCollapseIcon) label.addClass('efmap-plain');
              draw(children, d.createDiv());
            } else {
              container.createEl('strong', { text: file.name });
              draw(children, container.createDiv());
            }
          } else {
            const a = container.createEl('a', {
              text: o.disableFileTag || file.extension === 'md' ? file.basename : file.name,
              cls: 'internal-link',
            });
            a.dataset.href = file.path;
            a.draggable = o.allowDragAndDrop;
            a.ondragstart = (e) => e.dataTransfer?.setData('text/plain', reference(file.path));
            a.onclick = (e) => {
              e.preventDefault();
              void workspace.openLinkText(file.path, ctx.sourcePath, e.metaKey || e.ctrlKey);
            };
          }
        }
      };
      draw(collect(dir, ctx.sourcePath, o), el);
    };
    render();
    if (o.autoSync) {
      const redraw = debounce(render, 300, true);
      child.register(() => redraw.cancel());
      child.registerEvent(vault.on('rename', redraw));
      child.registerEvent(vault.on('create', redraw));
      child.registerEvent(vault.on('delete', redraw));
    }
  });
}
