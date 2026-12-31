import { migrate } from './operations.ts';
import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from 'obsidian';
import type EasonFolderMap from './main.ts';
import type { Prefs } from './options.ts';
import { compare } from './indexes.ts';

type Flag = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
export class Panel extends PluginSettingTab {
  private core: EasonFolderMap;
  private expanded = false;
  private section: string;
  constructor(app: App, core: EasonFolderMap) {
    super(app, core);
    this.core = core;
    this.section = core.config.persistentSettingsTab.afterRestart ? core.config.settingsTab : 'general';
  }
  hide() {
    this.expanded = false;
    if (!this.core.config.persistentSettingsTab.afterChangingTab) this.section = 'general';
  }
  getSettingDefinitions(): SettingDefinitionItem[] {
    const { t } = this.core;
    return [
      {
        id: 'map-preferences',
        name: t('图谱根文件夹', 'Graph roots'),
        aliases: [
          'Eason Folder Map',
          t('隐藏同名笔记', 'Hide folder notes'),
          t('高级选项', 'Advanced options'),
        ],
        render: (setting) => {
          const root = setting.settingEl;
          root.removeClass('setting-item');
          this.draw(root);
        },
      },
    ];
  }
  private draw(root: HTMLElement) {
    const { core } = this,
      { config: s, t } = core;
    root.empty();
    root.addClass('efmap');
    let host = root.createDiv({ cls: 'efmap-controls' });
    const row = (zh: string, en: string) => new Setting(host).setName(t(zh, en));
    const save = (sync = false) => core.save(sync);
    const toggle = (key: Flag, zh: string, en: string) =>
      row(zh, en).addToggle((c) =>
        c.setValue(s[key]).onChange(async (on) => {
          s[key] = on;
          await save();
          if (key === 'hideFolderNote') this.update();
        }),
      );
    const select = (
      r: Setting,
      value: string,
      choices: Record<string, string>,
      apply: (value: string) => void,
      sync = false,
    ) =>
      r.addDropdown((d) =>
        d
          .addOptions(choices)
          .setValue(value)
          .onChange(async (v) => {
            apply(v);
            await save(sync);
            this.update();
          }),
      );
    const heading = (zh: string, en: string) => new Setting(host).setName(t(zh, en)).setHeading();
    select(
      row('语言', 'Language'),
      s.efmLanguage,
      { zh: '简体中文', en: 'English' },
      (v) => (s.efmLanguage = v),
      true,
    );
    const dirs = this.app.vault
      .getAllFolders()
      .filter((dir) => !dir.isRoot() && dir.parent?.isRoot())
      .map((dir) => dir.path)
      .sort(compare);
    const custom = s.efmRoots !== null;
    const roots = row('图谱根文件夹', 'Graph roots').setDesc(
      custom
        ? t(
            '可多选。取消勾选会移除该分支的自动链接，保留笔记和手动链接。',
            'Unchecked branches keep notes and manual links. Generated links are cleared.',
          )
        : t(
            '每个一级文件夹独立建立层级，新增的一级文件夹也会自动纳入。',
            'Each top-level folder is a separate tree. New folders are included automatically.',
          ),
    );
    select(
      roots,
      custom ? 'pick' : 'all',
      { all: t('全部一级文件夹', 'All top-level folders'), pick: t('手动选择', 'Choose folders') },
      (v) => (s.efmRoots = v === 'all' ? null : dirs.slice()),
      true,
    );
    if (custom) {
      const list = host.createDiv({ cls: 'efmap-roots' });
      for (const dir of dirs) {
        const label = list.createEl('label');
        const input = label.createEl('input', { type: 'checkbox' });
        input.checked = !!s.efmRoots?.includes(dir);
        label.createSpan({ text: dir });
        input.onchange = () => {
          const set = new Set(s.efmRoots);
          if (input.checked) set.add(dir);
          else set.delete(dir);
          s.efmRoots = Array.from(set);
          void save(true);
        };
      }
      if (!dirs.length) list.setText(t('暂无一级文件夹', 'No top-level folders yet'));
    }
    toggle('efmAuto', '自动更新直属目录', 'Auto-sync direct children');
    toggle('hideFolderNote', '隐藏同名笔记', 'Hide folder notes');
    row('目录图谱', 'Folder map')
      .setDesc(
        t(
          '从一级文件夹开始建立链接，跳过库根目录。',
          'Start at top-level folders and skip the vault root.',
        ),
      )
      .addButton((b) =>
        b
          .setButtonText(t('刷新目录', 'Refresh'))
          .setCta()
          .onClick(() => core.enqueue(true)),
      );
    const detail = root.createEl('details', { cls: 'efmap-more' });
    detail.open = this.expanded;
    detail.ontoggle = () => {
      if (detail.isConnected) this.expanded = detail.open;
    };
    detail.createEl('summary', { text: t('高级选项', 'Advanced options') });
    host = detail.createDiv();
    toggle('efmCanvas', '收录白板', 'Include canvases');
    const tabs: Record<string, string> = {
      general: t('常规', 'General'),
      folder_overview: t('目录概览', 'Folder overview'),
      exclude_folders: t('排除规则', 'Exclusions'),
      file_explorer: t('文件列表', 'File explorer'),
      path: t('路径', 'Path'),
    };
    if (!Object.hasOwn(tabs, this.section)) this.section = 'general';
    const bar = detail.createEl('nav');
    for (const [key, title] of Object.entries(tabs)) {
      const btn = bar.createEl('button', { text: title });
      btn.setAttribute('aria-pressed', String(this.section === key));
      btn.onclick = () => {
        this.expanded = true;
        this.section = key;
        s.settingsTab = key;
        void core.saveData(s);
        this.update();
      };
    }
    host = detail.createDiv();
    switch (this.section) {
      case 'general': {
        row('文件夹笔记命名模板', 'Folder note name template')
          .setDesc(
            t(
              '使用 {{folder_name}} 表示文件夹名。更改模板会暂停目录同步。',
              'Keep {{folder_name}} for automatic indexing.',
            ),
          )
          .addText((c) => {
            c.setValue(s.folderNoteName);
            c.inputEl.onchange = () => {
              s.folderNoteName = c.getValue().trim() || '{{folder_name}}';
              void save();
            };
          })
          .addButton((b) =>
            b.setButtonText(t('批量重命名', 'Rename existing')).onClick(() => migrate(core, false)),
          );
        select(
          row('新建文件夹笔记的默认类型', 'New folder note type').setDesc(
            t('目录同步需要 Markdown。', 'Indexing requires Markdown.'),
          ),
          s.folderNoteType,
          { '.md': 'Markdown', '.canvas': t('白板', 'Canvas'), '.base': t('数据库', 'Base') },
          (v) => (s.folderNoteType = v),
        );
        row('支持的文件类型', 'Supported file types').addText((c) => {
          c.setValue(s.supportedFileTypes.join(', '));
          c.inputEl.onchange = () => {
            s.supportedFileTypes = c
              .getValue()
              .split(/[,， ]+/)
              .filter((x) => /^[a-z0-9]+$/i.test(x));
            void save();
          };
        });
        row('模板路径', 'Template path').addText((c) =>
          c
            .setValue(s.templatePath)
            .setPlaceholder(t('模板路径', 'Template path'))
            .onChange(async (v) => {
              s.templatePath = v;
              await core.saveData(s);
            }),
        );
        select(
          row('存放位置', 'Storage location').setDesc(
            t('目录同步需要存放在文件夹内部。', 'Indexing requires inside-folder storage.'),
          ),
          s.storageLocation,
          {
            insideFolder: t('文件夹内', 'Inside folder'),
            parentFolder: t('上级文件夹内', 'Parent folder'),
          },
          (v) => (s.storageLocation = v),
        ).addButton((b) =>
          b.setButtonText(t('迁移笔记', 'Move notes')).onClick(() => migrate(core, true)),
        );
        heading('快捷键', 'Shortcuts');
        const keys = {
          mod: t('Cmd / Ctrl + 单击', 'Cmd / Ctrl + click'),
          alt: t('Option / Alt + 单击', 'Option / Alt + click'),
        };
        select(
          row('创建文件夹笔记的按键', 'Create note shortcut'),
          s.altKey ? 'alt' : 'mod',
          keys,
          (v) => {
            s.ctrlKey = v === 'mod';
            s.altKey = !s.ctrlKey;
          },
        );
        select(
          row('点击文件夹时', 'Folder click'),
          s.efmNativeFolders ? 'native' : s.openWithCtrl ? 'mod' : s.openWithAlt ? 'alt' : 'click',
          {
            native: t('仅展开或折叠', 'Only expand or collapse'),
            click: t('单击打开', 'Open on click'),
            ...keys,
          },
          (v) => {
            s.efmNativeFolders = v === 'native';
            s.openByClick = v === 'click';
            s.openWithCtrl = v === 'mod';
            s.openWithAlt = v === 'alt';
          },
        );
        heading('打开与同步', 'Opening and sync');
        select(
          row('已删除的文件夹笔记', 'Deleted folder notes'),
          s.deleteFilesAction,
          {
            trash: t('使用系统回收站设置', 'Use default trash'),
            obsidianTrash: t('移到库内回收站', 'Move to vault trash'),
          },
          (v) => (s.deleteFilesAction = v),
        );
        toggle('openInNewTab', '默认在新标签页打开', 'Open in a new tab');
        toggle('focusExistingTab', '优先切换到已打开的标签页', 'Focus an existing tab');
        toggle('syncFolderName', '同步文件夹名称', 'Sync folder names');
        toggle('syncMove', '移动文件夹时同步移动笔记', 'Move folder notes with folders');
        heading('自动创建', 'Automation');
        row('为所选文件夹创建笔记', 'Create missing folder notes').addButton((b) =>
          b.setButtonText(t('批量创建', 'Create missing')).onClick(() => core.createMissing()),
        );
        toggle('autoCreate', '新建文件夹时创建', 'Create on folder creation');
        toggle('autoCreateForFiles', '新建笔记时创建', 'Create on note creation');
        toggle('autoCreateFocusFiles', '创建后自动打开', 'Open after creation');
        heading('设置页记忆', 'Remember settings');
        for (const key of ['afterRestart', 'afterChangingTab'] as const) {
          const r =
            key === 'afterRestart'
              ? row('重启后恢复设置页', 'Restore tab on restart')
              : row('会话内记住设置页', 'Remember tab during session');
          r.addToggle((c) =>
            c.setValue(s.persistentSettingsTab[key]).onChange(async (v) => {
              s.persistentSettingsTab[key] = v;
              await core.saveData(s);
            }),
          );
        }
        break;
      }
      case 'folder_overview': {
        const o = s.defaultOverview;
        heading('新建概览的默认设置', 'New overview defaults');
        row('标题', 'Title').addText((c) =>
          c.setValue(o.title).onChange(async (v) => {
            o.title = v;
            await core.saveData(s);
          }),
        );
        row('概览文件夹路径', 'Folder path').addText((c) =>
          c.setValue(o.folderPath).onChange(async (v) => {
            o.folderPath = v;
            await core.saveData(s);
          }),
        );
        row('显示深度', 'Depth').addSlider((c) =>
          c
            .setLimits(1, 12, 1)
            .setValue(o.depth)
            .onChange(async (v) => {
              o.depth = v;
              await core.saveData(s);
            }),
        );
        select(
          row('概览样式', 'Overview style'),
          o.style,
          { explorer: t('文件树', 'Tree'), list: t('列表', 'List') },
          (v) => (o.style = v),
        );
        select(
          row('排序方式', 'Sort by'),
          o.sortBy,
          {
            name: t('名称', 'Name'),
            created: t('创建时间', 'Created'),
            modified: t('修改时间', 'Modified'),
          },
          (v) => (o.sortBy = v),
        );
        row('包含类型', 'Included types').addText((c) =>
          c.setValue(o.includeTypes.join(', ')).onChange(async (v) => {
            o.includeTypes = v.split(/[,， ]+/);
            await core.saveData(s);
          }),
        );
        for (const [k, zh, en] of [
          ['showTitle', '显示标题', 'Show title'],
          ['sortByAsc', '升序', 'Ascending'],
          ['showEmptyFolders', '显示空文件夹', 'Show empty folders'],
          ['showFolderNotes', '显示文件夹笔记', 'Show folder notes'],
          ['alwaysCollapse', '默认折叠全部层级', 'Collapse folders'],
          ['disableFileTag', '隐藏文件类型', 'Hide extensions'],
          ['disableCollapseIcon', '隐藏折叠图标', 'Hide arrows'],
          ['storeFolderCondition', '记住折叠状态', 'Remember expansion'],
          ['autoSync', '自动同步', 'Auto-sync'],
          ['allowDragAndDrop', '允许拖放', 'Allow dragging'],
          ['useActualLinks', '使用实际链接', 'Insert real links'],
          ['useWikilinks', '使用双链语法', 'Use wikilinks'],
        ] as const)
          row(zh, en).addToggle((c) =>
            c.setValue(o[k]).onChange(async (v) => {
              o[k] = v;
              await core.saveData(s);
            }),
          );
        break;
      }
      case 'exclude_folders': {
        for (const key of ['excludeFolders', 'whitelistFolders'] as const) {
          heading(
            key === 'excludeFolders' ? '排除文件夹' : '白名单文件夹',
            key === 'excludeFolders' ? 'Exclude folders' : 'Include exceptions',
          );
          const rules = s[key];
          rules.forEach((rule, i) => {
            row(rule.path || rule.string || '', rule.path || rule.string || '').addButton((c) =>
              c.setButtonText(t('移除', 'Remove')).onClick(async () => {
                rules.splice(i, 1);
                await save(true);
                this.update();
              }),
            );
          });
          let path = '';
          row('文件夹路径', 'Folder path')
            .setDesc(
              t(
                '输入库内路径，或使用 * 匹配文件夹名。包含子目录。',
                'Enter a path or use * in a folder name. Includes descendants.',
              ),
            )
            .addText((c) =>
              c.onChange((v) => {
                path = v.trim();
              }),
            )
            .addButton((b) =>
              b.setButtonText(t('添加', 'Add')).onClick(async () => {
                if (!path || rules.some((x) => x.path === path)) return;
                rules.push({ path, subFolders: true });
                await save(true);
                this.update();
              }),
            );
        }
        break;
      }
      case 'file_explorer':
        toggle('hideFolderNote', '隐藏文件夹笔记', 'Hide folder notes');
        toggle('disableOpenFolderNoteOnClick', '移动端禁用点按打开', 'Disable tap to open on mobile');
        toggle('enableCollapsing', '打开笔记时折叠文件夹', 'Toggle folder when opening note');
        toggle('stopWhitespaceCollapsing', '点击名称附近也可打开', 'Open from the entire row');
        heading('显示样式', 'Appearance');
        toggle('highlightFolder', '高亮当前文件夹', 'Highlight current folder');
        toggle('underlineFolder', '文件夹名称加下划线', 'Underline folder names');
        toggle('boldName', '文件夹名称加粗', 'Bold folder names');
        toggle('cursiveName', '文件夹名称斜体', 'Italic folder names');
        toggle('hideCollapsingIcon', '隐藏仅含索引的文件夹箭头', 'Hide arrows on index-only folders');
        toggle(
          'hideCollapsingIconForEmptyFolders',
          '为空文件夹隐藏折叠图标',
          'Hide arrows on empty folders',
        );
        toggle('ignoreAttachmentFolder', '忽略附件文件夹', 'Ignore attachment folders');
        break;
      case 'path':
        toggle('openFolderNoteOnClickInPath', '通过路径打开文件夹笔记', 'Open from breadcrumbs');
        toggle('hideFolderNoteNameInPath', '在路径中隐藏同名笔记', 'Hide repeated note name in path');
        for (const key of ['desktop', 'mobile'] as const) {
          const r =
            key === 'desktop'
              ? row('打开时显示侧栏（桌面端）', 'Show sidebar on desktop')
              : row('打开时显示侧栏（移动端）', 'Show sidebar on mobile');
          r.addToggle((c) =>
            c.setValue(s.openSidebar[key]).onChange(async (v) => {
              s.openSidebar[key] = v;
              await save();
            }),
          );
        }
        heading('显示样式', 'Appearance');
        toggle('underlineFolderInPath', '路径中的文件夹加下划线', 'Underline folder names');
        toggle('boldNameInPath', '路径中的文件夹加粗', 'Bold folder names');
        toggle('cursiveNameInPath', '路径中的文件夹名称斜体', 'Italic folder names');
    }
  }
}
