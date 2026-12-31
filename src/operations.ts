import { Modal, Notice, Setting, TFile, TFolder, normalizePath } from 'obsidian';
import type EasonFolderMap from './main.ts';
import { notePath } from './navigation.ts';
import { parent } from './indexes.ts';

type Step = { file: TFile; from: string; to: string };
class Preview extends Modal {
  constructor(
    private core: EasonFolderMap,
    private title: string,
    private paths: string[],
    private action: () => Promise<void>,
  ) {
    super(core.app);
  }
  onOpen() {
    this.setTitle(this.title);
    const { t } = this.core;
    const body = this.contentEl.createDiv({ cls: 'efmap-preview' });
    for (const path of this.paths) body.createEl('p', { text: path });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(t('取消', 'Cancel')).onClick(() => this.close()))
      .addButton((b) =>
        b
          .setCta()
          .setButtonText(t('确认', 'Confirm'))
          .onClick(async () => {
            this.close();
            try {
              await this.action();
            } catch {
              new Notice(t('操作已停止，请检查目标路径。', 'Stopped. Check destination paths.'));
            }
          }),
      );
  }
}
export function migrate(core: EasonFolderMap, move: boolean) {
  const { app, t, config } = core;
  const old = { ...config };
  if (move)
    old.storageLocation = config.storageLocation === 'parentFolder' ? 'insideFolder' : 'parentFolder';
  else old.folderNoteName = config.oldFolderNoteName;
  const steps: Step[] = [];
  const targets = new Set<string>();
  for (const dir of app.vault.getAllFolders()) {
    if (dir.isRoot()) continue;
    const from = notePath(dir.path, old),
      to = notePath(dir.path, config);
    const file = app.vault.getFileByPath(from);
    if (!file || !to || from === to) continue;
    if (targets.has(to) || app.vault.getAbstractFileByPath(to)) {
      new Notice(t('目标路径冲突，未移动任何文件。', 'Conflicting paths. No files moved.'));
      return;
    }
    targets.add(to);
    steps.push({ file, from, to });
  }
  if (!steps.length) {
    new Notice(t('没有可迁移的笔记。', 'No matching notes.'));
    return;
  }
  new Preview(
    core,
    t('确认批量更改文件路径', 'Confirm file path changes'),
    steps.map((x) => x.from + ' → ' + x.to),
    async () => {
      for (const { file, from, to } of steps) {
        if (file.path !== from || app.vault.getAbstractFileByPath(to)) throw Error('Path changed');
        await app.fileManager.renameFile(file, to);
      }
      config.oldFolderNoteName = config.folderNoteName;
      await core.save();
    },
  ).open();
}
export function noteCommands(core: EasonFolderMap) {
  const { app, t, config: s } = core;
  const convert = (wrap: boolean) => {
    const file = app.workspace.getActiveFile();
    if (!file || !file.parent || (!wrap && file.parent.isRoot())) return;
    const folder = wrap ? normalizePath(parent(file.path) + '/' + file.basename) : file.parent.path;
    const to = notePath(folder, { ...s, folderNoteType: '.' + file.extension });
    if (
      !to ||
      app.vault.getAbstractFileByPath(to) ||
      (wrap && app.vault.getAbstractFileByPath(folder))
    ) {
      new Notice(t('同名目标已存在或名称无效。', 'Destination exists or name is invalid.'));
      return;
    }
    const from = file.path;
    new Preview(core, t('设为文件夹笔记', 'Use as folder note'), [from + ' → ' + to], async () => {
      if (from !== file.path || app.vault.getAbstractFileByPath(to)) throw Error('Path changed');
      if (wrap) await app.vault.createFolder(folder);
      await app.fileManager.renameFile(file, to);
    }).open();
  };
  core.addCommand({
    id: 'wrap-note',
    name: t('以当前笔记创建文件夹', 'Create a folder for this note'),
    callback: () => convert(true),
  });
  core.addCommand({
    id: 'make-index',
    name: t('将当前笔记设为上级文件夹笔记', 'Use this note as its folder index'),
    callback: () => convert(false),
  });
  core.addCommand({
    id: 'index-selection',
    name: t('从选中内容创建文件夹笔记', 'Create a folder note from selection'),
    editorCallback: (editor, view) => {
      const title = editor.getSelection().trim();
      if (!title || /[\\/:*?"<>|\r\n]/.test(title) || /^\.+$/.test(title) || !view.file) return;
      const folder = normalizePath(parent(view.file.path) + '/' + title);
      if (app.vault.getAbstractFileByPath(folder)) return;
      new Preview(core, t('创建文件夹和笔记', 'Create folder and note'), [folder], async () => {
        await app.vault.createFolder(folder);
        await core.browse(folder, true);
      }).open();
    },
  });
  core.registerEvent(
    app.workspace.on('file-menu', (menu, dir) => {
      if (!(dir instanceof TFolder) || dir.isRoot()) return;
      const file = app.vault.getFileByPath(notePath(dir.path, s));
      if (!file) return;
      menu.addItem((item) =>
        item
          .setIcon('trash-2')
          .setTitle(t('移除文件夹笔记', 'Trash folder note'))
          .onClick(() => {
            const remove = async () => {
              if (app.vault.getFileByPath(notePath(dir.path, s)) !== file) return;
              if (s.deleteFilesAction === 'obsidianTrash') await app.vault.trash(file, false);
              else await app.fileManager.trashFile(file);
            };
            new Preview(
              core,
              t('将文件移入回收站', 'Move file to trash'),
              [file.path, t('自动更新开启时会重新生成索引。', 'Sync can recreate this index.')],
              remove,
            ).open();
          }),
      );
    }),
  );
}
