import { noteCommands } from './operations.ts';
import { Plugin, Notice, TFolder, normalizePath, Menu, debounce } from 'obsidian';
import { plan, seed, controlled, rewrite, leaf } from './indexes.ts';
import { preferences, type Prefs } from './options.ts';
import { Navigation, notePath, linked } from './navigation.ts';
import { Panel } from './panel.ts';
import { registerOverview } from './overview.ts';

export default class EasonFolderMap extends Plugin {
  config!: Prefs;
  private nav!: Navigation;
  private active = false;
  private revision = 0;
  private chain = Promise.resolve();
  private planned = new Set<string>();
  private seen = new Set<Document>();
  private rules = new Map<Document, HTMLStyleElement>();
  private refreshRules = debounce(() => {
    if (!this.active) return;
    const css = this.nav.explorerRules();
    for (const style of this.rules.values()) {
      if (style.textContent !== css) style.textContent = css;
    }
  }, 50, false);
  private request = debounce(() => this.enqueue(), 650, true);
  private paint = debounce(
    () => {
      if (this.active) for (const doc of this.seen) this.nav.decorate(doc);
    },
    65,
    false,
  );
  t = (zh: string, en: string) => (this.config.efmLanguage === 'en' ? en : zh);
  async onload() {
    this.config = preferences((await this.loadData()) as Partial<Prefs> | null);
    this.active = true;
    this.nav = new Navigation(this.app, this.config, (path, create) => this.browse(path, create));
    this.addSettingTab(new Panel(this.app, this));
    this.addCommand({
      id: 'refresh-tree',
      name: this.t('刷新所选目录', 'Refresh selected indexes'),
      callback: () => this.enqueue(true),
    });
    this.addCommand({
      id: 'show-index',
      name: this.t('打开当前文件夹笔记', 'Open current folder note'),
      callback: () => {
        const dir = this.app.workspace.getActiveFile()?.parent;
        if (dir && !dir.isRoot()) void this.browse(dir.path, true);
      },
    });
    this.addCommand({
      id: 'create-indexes',
      name: this.t('为所选文件夹创建笔记', 'Create selected folder notes'),
      callback: () => this.createMissing(),
    });
    registerOverview(this);
    noteCommands(this);
    this.app.workspace.onLayoutReady(() => {
      if (!this.active) return;
      const { workspace, vault } = this.app;
      this.watch(activeDocument);
      this.registerEvent(workspace.on('window-open', (_, win) => this.watch(win.document)));
      this.registerEvent(workspace.on('window-close', (_, win) => {
        this.seen.delete(win.document);
        this.rules.get(win.document)?.remove();
        this.rules.delete(win.document);
      }));
      this.registerEvent(workspace.on('layout-change', this.paint));
      this.registerEvent(workspace.on('file-open', this.paint));
      this.registerEvent(
        workspace.on('file-menu', (menu, file) => {
          if (file instanceof TFolder && !file.isRoot()) this.folderMenu(menu, file);
        }),
      );
      this.registerEvent(
        vault.on('rename', (f, from) => {
          if (f instanceof TFolder) this.renamed(f, from);
          this.changed();
        }),
      );
      this.registerEvent(
        vault.on('delete', (f) => {
          if (f instanceof TFolder) this.moveRoot(f.path);
          this.changed();
        }),
      );
      this.registerEvent(
        vault.on('create', (f) => {
          if (this.planned.has(f.path)) return;
          const dir = f instanceof TFolder ? f : f.parent;
          if (
            dir &&
            !dir.isRoot() &&
            (f instanceof TFolder ? this.config.autoCreate : this.config.autoCreateForFiles) &&
            this.allowed(dir) &&
            !linked(this.app, dir.path, this.config)
          )
            void this.createCustom(dir.path, this.config.autoCreateFocusFiles);
          this.changed();
        }),
      );
      this.changed();
    });
  }
  onunload() {
    this.active = false;
    this.revision++;
    this.request.cancel();
    this.paint.cancel();
    this.refreshRules.cancel();
    for (const style of this.rules.values()) style.remove();
    this.rules.clear();
    for (const doc of this.seen) this.nav.decorate(doc, true);
    this.seen.clear();
  }
  private watch(doc: Document) {
    if (this.seen.has(doc)) return;
    this.seen.add(doc);
    const style = doc.createElement('style');
    style.textContent = this.nav.explorerRules();
    doc.head.appendChild(style);
    this.rules.set(doc, style);
    this.registerDomEvent(doc, 'click', (e) => this.nav.click(e), true);
    const observer = new MutationObserver((changes) => {
      if (
        changes.some((c) => {
          const el = c.target as Element;
          return !!el.closest?.(
            '.nav-files-container,.view-header,.workspace-tabs,.cm-content,.markdown-preview-view',
          );
        })
      )
        this.paint();
    });
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-path'],
    });
    this.register(() => observer.disconnect());
    this.paint();
  }
  async save(sync = false) {
    this.revision++;
    this.refreshRules();
    await this.saveData(this.config);
    this.paint();
    if (sync) this.enqueue(true);
    else if (this.config.efmAuto) this.request();
  }
  private changed() {
    this.refreshRules();
    this.paint();
    if (this.config.efmAuto) this.request();
  }
  private moveRoot(old: string, next?: string) {
    const roots = this.config.efmRoots;
    if (!roots?.includes(old)) return;
    this.config.efmRoots = roots.filter((x) => x !== old);
    if (next && !next.includes('/')) this.config.efmRoots.push(next);
    void this.save();
  }
  private renamed(folder: TFolder, old: string) {
    this.moveRoot(old, folder.path);
    const s = this.config;
    if (leaf(old) === folder.name ? !s.syncMove : !s.syncFolderName) return;
    const previous = notePath(old, s);
    const before =
      s.storageLocation === 'insideFolder' ? folder.path + '/' + leaf(previous) : previous;
    const after = notePath(folder.path, s);
    const file = this.app.vault.getFileByPath(before);
    if (!file || !after || before === after || this.app.vault.getAbstractFileByPath(after)) return;
    this.schedule(async () => {
      if (this.app.vault.getAbstractFileByPath(after) || file.path !== before) return;
      await this.app.fileManager.renameFile(file, after);
    });
  }
  private folderMenu(menu: Menu, dir: TFolder) {
    const doc = linked(this.app, dir.path, this.config);
    menu.addItem((item) =>
      item
        .setIcon('folder-open')
        .setTitle(
          doc
            ? this.t('打开文件夹笔记', 'Open folder note')
            : this.t('创建文件夹笔记', 'Create folder note'),
        )
        .onClick(() => this.browse(dir.path, true)),
    );
    menu.addItem((item) =>
      item
        .setIcon('list-tree')
        .setTitle(this.t('刷新目录', 'Refresh indexes'))
        .onClick(() => this.enqueue(true)),
    );
  }
  async browse(path: string, create: boolean) {
    const file = linked(this.app, path, this.config);
    if (!file) {
      if (create) await this.createCustom(path, true);
      return;
    }
    const workspace = this.app.workspace;
    if (this.config.focusExistingTab) {
      const open = workspace
        .getLeavesOfType('markdown')
        .find((l) => l.getViewState().state?.file === file.path);
      if (open) {
        await workspace.revealLeaf(open);
        return;
      }
    }
    await workspace.getLeaf(this.config.openInNewTab ? 'tab' : false).openFile(file);
  }
  private allowed(dir: TFolder) {
    return plan([dir.path], [], this.config).get(dir.path)?.selected === true;
  }
  private async make(path: string, folder: string) {
    const { vault } = this.app;
    if (!path || this.planned.has(path) || vault.getAbstractFileByPath(path)) return;
    this.planned.add(path);
    try {
      const template = this.config.templatePath.trim();
      let content = path.endsWith('.canvas')
        ? '{"nodes":[],"edges":[]}'
        : path.endsWith('.md')
          ? seed(folder)
          : '';
      if (template && path.endsWith('.md')) {
        const source = vault.getFileByPath(normalizePath(template));
        if (!source) throw Error('Missing template');
        content = (await vault.read(source)).replaceAll('{{folder_name}}', () => leaf(folder));
      }
      if (this.active && vault.getFolderByPath(folder) && !vault.getAbstractFileByPath(path))
        return await vault.create(path, content);
    } finally {
      this.planned.delete(path);
    }
  }
  private async createCustom(folder: string, show: boolean) {
    try {
      const made = await this.make(notePath(folder, this.config), folder);
      if (made && show) await this.browse(folder, false);
      this.changed();
    } catch {
      new Notice(
        this.t('未能创建笔记，请检查模板路径。', 'Could not create note. Check the template.'),
      );
    }
  }
  createMissing() {
    this.schedule(async () => {
      for (const dir of this.app.vault.getAllFolders()) {
        if (!this.active) return;
        if (!dir.isRoot() && this.allowed(dir) && !linked(this.app, dir.path, this.config))
          await this.make(notePath(dir.path, this.config), dir.path);
      }
      this.changed();
    });
  }
  private schedule(task: () => Promise<void>) {
    this.chain = this.chain
      .then(async () => {
        if (this.active) await task();
      })
      .catch((error: unknown) => {
        console.error('Eason Folder Map', error);
        new Notice(
          this.t(
            '目录操作中断，已保留现有笔记。',
            'Folder operation interrupted. Check the console.',
          ),
        );
      });
  }
  enqueue(manual = false) {
    this.schedule(() => this.refresh(manual));
  }
  private async refresh(manual: boolean) {
    const s = this.config;
    if (!manual && !s.efmAuto) return;
    if (
      s.folderNoteName !== '{{folder_name}}' ||
      s.folderNoteType !== '.md' ||
      s.storageLocation !== 'insideFolder'
    ) {
      if (manual)
        new Notice(
          this.t(
            '自动目录需要文件夹内同名 Markdown 笔记。',
            'Use same-name Markdown notes inside folders.',
          ),
        );
      return;
    }
    const version = this.revision;
    const { vault } = this.app;
    const branches = plan(
      vault.getAllFolders().map((f) => f.path),
      vault.getFiles().map((f) => f.path),
      s,
    );
    let writes = 0,
      skipped = 0;
    const current = () => this.active && version === this.revision;
    for (const group of [...branches.values()].sort((a, b) => b.path.length - a.path.length)) {
      if (!current()) return;
      try {
        let doc = vault.getFileByPath(group.index);
        if (!doc && group.selected) {
          doc = (await this.make(group.index, group.path)) ?? null;
          if (doc) writes++;
        }
        if (!doc) continue;
        const file = doc;
        const replace = (text: string) => {
          if (!current() || file.path !== group.index || (!group.selected && !controlled(text)))
            return text;
          return rewrite(text, group, s.efmLanguage === 'en');
        };
        const text = await vault.read(file);
        if (text !== replace(text)) {
          await vault.process(file, replace);
          writes++;
        }
      } catch {
        skipped++;
      }
    }
    this.paint();
    if (manual || skipped)
      new Notice(
        this.t(
          `已检查 ${branches.size} 个目录，写入 ${writes} 次，跳过 ${skipped} 个异常项。`,
          `${branches.size} folders checked, ${writes} writes, ${skipped} issues skipped.`,
        ),
      );
  }
}
