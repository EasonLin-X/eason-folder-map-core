# Eason Folder Map

Represent folders in Obsidian’s native graph with Markdown links. Each folder indexes its direct notes, canvases and subfolders. Every first-level folder starts a separate branch. Ordinary notes need no parent field.

让文件夹层级直接出现在 Obsidian 原生关系图谱里。每个一级文件夹独立成树，目录只链接直属子项，普通笔记无需增加父级字段。

## Example · 示例

For a note at `Studio/Color/Palette.md`, the plugin creates the following chain.

```text
Studio/Studio.md → Studio/Color/Color.md → Studio/Color/Palette.md
```

The vault root has no generated note. Existing links still appear, and Obsidian controls graph layout. Folder clicks expand or collapse normally. Index notes are hidden in the file explorer by default.

库根目录不生成索引，手动链接继续保留。默认隐藏文件夹内的同名笔记，单击文件夹只展开或折叠。

## Installation · 安装

Back up your vault first. Disable any other folder note or index generator managing the same files. Download the install ZIP from [Releases](https://github.com/EasonLin-X/eason-folder-map-core/releases/latest), extract the `eason-folder-map` folder into `.obsidian/plugins/`, reload Obsidian and enable **Eason Folder Map**. Alternatively, place the three individual release files in that folder. Use the language dropdown to switch between Simplified Chinese and English.

安装前请备份笔记库，停用其他写入同一目录的插件。将发布页的安装包解压至库内的 `.obsidian/plugins/`，确认文件夹名为 `eason-folder-map`，重新加载并启用插件。升级时保留原有的 `data.json`。

## File changes · 注意事项

**Automatic sync starts when the plugin is enabled.** It creates Markdown notes named after their folders, or appends a managed section to existing same-name notes. Put personal text outside the section. A section is bounded by `<!-- eason-folder-map:start -->` and `<!-- eason-folder-map:end -->`. Existing sections with the earlier `lin-folder-map` identifier are updated in place. Malformed sections are skipped. Keep the default same-name Markdown format for graph sync.

- **Graph roots** includes all top-level folders by default. Choose folders to restrict the scope. Unchecking clears generated links in the entire branch while keeping the files. Rechecking rebuilds its lists.
- **Refresh** updates the lists immediately. Changes to folders and files trigger automatic updates. Folder renaming can rename the associated note. Obsidian may update references when a file is renamed.
- **Advanced options** includes canvas support, folder note behavior, overview rendering, exclusion patterns, explorer appearance and breadcrumbs. Folder overviews are optional. Use the insert command to add one to an active note. Only the rendered view updates dynamically. Links explicitly inserted alongside an overview are a snapshot.
- To uninstall, deselect all roots and refresh first if you want to clear generated listings. Removing the plugin leaves files intact.

**首次启用即自动同步。** 插件在文件夹内创建同名 Markdown 文件，若同名文件已存在则追加自动区域。请将手写内容放在区域外。保留原来两种目录标记，遇到标记异常则跳过。重命名文件夹时也会同步重命名对应的笔记。

「图谱根文件夹」默认全选。改为「手动选择」可勾选多个一级文件夹。取消勾选会清空整条分支的自动链接，保留索引文件和手写内容。重新勾选可恢复。可在「高级选项」调整白板、目录概览、排除规则、文件列表与路径。卸载前如需清除自动链接，请先取消全部勾选并刷新。插件不会自动删除索引文件。

## Privacy and compatibility

Works offline. No network requests, telemetry, external accounts or payments. File operations use the vault API. The explorer and breadcrumb appearance depends on the desktop interface. Mobile behavior is unverified.

This repository contains a new implementation of Eason Folder Map. It reads prior preference keys and Markdown markers for compatibility. No code from the earlier Folder notes adaptation is included. The former repository and releases retain their original licenses. Some advanced commands, integrations and custom overview options differ from version 1.

## Development

Use Node.js 22.18+ and npm. From the repository root run

```sh
npm ci
npm test
npm run lint
npm run build
```

The output is in `dist/eason-folder-map/`. Use an isolated vault for testing.

## License · 许可

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE) · Eason

This source-available license excludes Anthropic and the other parties defined in Section 2. Releases 2.0.0 through 2.0.3 retain their original MIT license.

本项目采用源码可见许可，排除 Anthropic 及第 2 条定义的其他主体。已发布的 2.0.0 至 2.0.3 版本保留原 MIT 许可。
