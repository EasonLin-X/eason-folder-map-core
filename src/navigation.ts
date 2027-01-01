import { MarkdownView, App, Platform, TFolder, TFile } from 'obsidian';
import { indexFor, leaf, parent } from './indexes.ts';
import type { Prefs } from './options.ts';

export function notePath(folder: string, settings: Prefs) {
  const title = settings.folderNoteName.replaceAll('{{folder_name}}', leaf(folder));
  if (!title || /[\\/]/.test(title) || title === '..' || title === '.') return '';
  const dir = settings.storageLocation === 'parentFolder' ? parent(folder) : folder;
  return (dir ? dir + '/' : '') + title + settings.folderNoteType;
}
export function linked(app: App, path: string, s: Prefs) {
  if (!path || path === '/') return null;
  const preferred = notePath(path, s);
  const dot = preferred.lastIndexOf('.');
  for (const key of [
    preferred,
    ...s.supportedFileTypes.map((ext) => preferred.slice(0, dot) + '.' + ext),
  ]) {
    const doc = app.vault.getFileByPath(key);
    if (doc) return doc;
  }
  return null;
}

const marks = ['efm-hidden', 'efm-line', 'efm-strong', 'efm-em', 'efm-current', 'efm-no-arrow'];
const explorer = '.workspace-leaf-content[data-type="file-explorer"]';
const crumb = '.view-header-breadcrumb';
export class Navigation {
  app: App;
  prefs: Prefs;
  open: (folder: string, create: boolean) => Promise<void>;
  constructor(app: App, prefs: Prefs, open: (folder: string, create: boolean) => Promise<void>) {
    this.app = app;
    this.prefs = prefs;
    this.open = open;
  }
  path(el: Element) {
    const nav = el.closest('.nav-folder-title');
    if (nav?.closest(explorer)) return nav.getAttribute('data-path');
    const segment = el.closest(crumb);
    if (!segment) return null;
    const pieces = [...(segment.parentElement?.querySelectorAll(crumb) ?? [])];
    return pieces
      .slice(0, pieces.indexOf(segment) + 1)
      .map((x) => x.textContent?.trim())
      .join('/');
  }
  click(event: MouseEvent) {
    const s = this.prefs,
      target = event.target as Element | null;
    if (
      !target?.closest ||
      event.button !== 0 ||
      event.shiftKey ||
      target.closest('.collapse-icon')
    )
      return;
    const isPath = !!target.closest(crumb);
    if (isPath ? !s.openFolderNoteOnClickInPath : s.efmNativeFolders) return;
    if (Platform.isMobile && s.disableOpenFolderNoteOnClick) return;
    if (!isPath && !s.stopWhitespaceCollapsing && !target.closest('.nav-folder-title-content'))
      return;
    const path = this.path(target);
    if (!path || !this.app.vault.getFolderByPath(path)) return;
    const mod = Platform.isMacOS ? event.metaKey : event.ctrlKey;
    const create = !linked(this.app, path, s);
    if (
      create
        ? !(s.altKey ? event.altKey : mod)
        : !isPath && ((s.openWithCtrl && !mod) || (s.openWithAlt && !event.altKey))
    )
      return;
    if (!s.enableCollapsing || isPath) {
      event.stopPropagation();
      event.preventDefault();
    }
    if (isPath && s.openSidebar[Platform.isMobile ? 'mobile' : 'desktop'])
      this.app.workspace.leftSplit.expand();
    void this.open(path, create);
  }
  // Match paths even when the explorer mounts or recycles rows after expansion.
  explorerRules() {
    if (!this.prefs.hideFolderNote) return '';
    const paths = new Set<string>();
    for (const folder of this.app.vault.getAllFolders()) {
      if (folder.isRoot()) continue;
      paths.add(indexFor(folder.path));
      const custom = linked(this.app, folder.path, this.prefs);
      if (custom) paths.add(custom.path);
    }
    return [...paths].map((path) => {
      const attr = `[data-path="${CSS.escape(path)}"]`;
      return `${explorer} .nav-file${attr}, ${explorer} .nav-file-title${attr}, ${explorer} .nav-file:has(> .nav-file-title${attr}) { display: none !important; }`;
    }).join('\n');
  }
  decorate(doc: Document, reset = false) {
    const s = this.prefs,
      active = this.app.workspace.getActiveFile();
    for (const viewLeaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = viewLeaf.view;
      if (!(view instanceof MarkdownView) || view.containerEl.ownerDocument !== doc) continue;
      const root = view.containerEl;
      const file = view.file;
      const tags: unknown = file && this.app.metadataCache.getFileCache(file)?.frontmatter?.tags;
      const managed =
        !reset &&
        file &&
        file.path === indexFor(parent(file.path)) &&
        Array.isArray(tags) &&
        tags.includes('folder-index');
      root.classList.toggle('efm-index', !!managed);
      const title = root.querySelector<HTMLElement>('.inline-title');
      const showTitle = managed && title && title.getClientRects().length > 0;
      for (const line of root.querySelectorAll('.cm-line, .markdown-preview-view h1')) {
        const text = line.textContent?.trim() ?? '';
        const heading = text.replace(/^#\s+/, '');
        const duplicate =
          showTitle &&
          line.matches('h1, .HyperMD-header-1') &&
          (heading === file?.basename || heading === '1' + file?.basename);
        line.classList.toggle(
          'efm-generated',
          !!managed && (!!duplicate || /^<!-- (lin|eason)-folder-map:(start|end) -->$/.test(text)),
        );
      }
    }
    const selectors = [
      explorer + ' .nav-folder-title',
      crumb,
      '.view-header-title',
    ];
    for (const el of doc.querySelectorAll<HTMLElement>(selectors.join(','))) {
      el.classList.remove(...marks);
      if (reset) continue;
      if (el.matches('.view-header-title')) {
        if (
          s.hideFolderNoteNameInPath &&
          active &&
          active.path === indexFor(parent(active.path)) &&
          el.textContent === active.basename
        )
          el.classList.add('efm-hidden');
        continue;
      }
      const folder = this.path(el);
      if (!folder) continue;
      const file = linked(this.app, folder, s);
      const inPath = el.matches(crumb);
      if (!inPath) {
        const f = this.app.vault.getFolderByPath(folder);
        const empty = f?.children.every(
          (c) =>
            c === file ||
            (c instanceof TFolder &&
              s.ignoreAttachmentFolder &&
              ['附件', 'attachments'].includes(c.name.toLowerCase())),
        );
        el.classList.toggle(
          'efm-no-arrow',
          !!empty && (s.hideCollapsingIconForEmptyFolders || (!!file && s.hideCollapsingIcon)),
        );
      }
      if (!(file instanceof TFile)) continue;
      el.classList.toggle('efm-line', inPath ? s.underlineFolderInPath : s.underlineFolder);
      el.classList.toggle('efm-strong', inPath ? s.boldNameInPath : s.boldName);
      el.classList.toggle('efm-em', inPath ? s.cursiveNameInPath : s.cursiveName);
      el.classList.toggle('efm-current', !inPath && s.highlightFolder && active === file);
    }
  }
}
