# MarkRWP

在 Chrome 里阅读、编辑和审阅本地 Markdown 文件。支持 `.md`、`.mdx` 和 `.markdown`，可以在分栏中对照源码与预览，也可以直接打开 Obsidian 笔记。

MarkRWP 是基于 [Markside](https://github.com/ericjy/markside) 的个人定制版。Chrome 扩展列表中仍显示 **Markside**，安装本版请使用本仓库的构建产物。

## 安装与预览

使用 [Node.js 24](.nvmrc) 和 [pnpm 10.28.2](package.json)。在仓库根目录运行以下命令。

```bash
nvm use
npm install --global pnpm@10.28.2
pnpm install --frozen-lockfile
pnpm build
```

1. 打开 `chrome://extensions`，开启**开发者模式**。
2. 选择**加载已解压的扩展程序**，打开 `build/chrome-mv3-prod`。
3. 进入扩展详情，开启**允许访问文件网址**。
4. 将本地的 [Obsidian 样式总览](sample/rendering/obsidian/Obsidian样式总览.md) 拖入 Chrome，切换到**分栏**，对照左侧写法和右侧效果。

保留[示例目录](sample/rendering/obsidian)中的配套文件。在文件树中授权该目录后，可按文件名跨目录查找笔记，也能检索其他笔记中的标签。

## 阅读、编辑与审阅

| 操作 | 用法 |
| --- | --- |
| 阅读 | 在预览中点击大纲标题跳转，点击右侧箭头折叠子章节。用 `⌘ P` 或 `Ctrl+P` 切换文件。 |
| 编辑 | 选择源码或分栏。拖动分隔条调整宽度，滚动任意一侧查看对应段落。 |
| 保存 | 用 `⌘ S` 或 `Ctrl+S` 写回原文件。首次保存时按提示授权文件夹。自动保存默认关闭，覆盖前会检查磁盘上的改动。 |
| 审阅 | 选中文字添加评论或替换建议，也可写整体备注。复制反馈，或发送给已启动的本地 agent。审阅记录保存在同目录的 `<文件名>.review.json`。 |

## Obsidian 写法

将以下内容保存到示例目录中的新笔记，即可查看属性、折叠提示框、块引用和图片。

```markdown
---
title: 北岬观测记录
tags: [观测, 观测/潮位]
已复核: true
---

# 晨间记录

清晨六点，潮位为 ==0.60 m==。[[海湾手记#晨间记录|查看原文]]

> [!info]- 展开现场清单
> ![[海湾手记#^packing]]

![[潮位图.svg|360]]
```

- **链接与嵌入**　用 `[[#晨间记录]]` 跳到本文标题，用 `[[海湾手记#^dawn]]` 定位段落。加上 `!` 可直接嵌入内容。表格里的别名分隔符写成 `\|`。
- **提示框**　`-` 默认收起，`+` 默认展开。普通问题用 `> [!question] 问题`。单独占据首行的 `> [!QUESTION]` 保留旧版交互式审阅卡。
- **附件**　图片可指定宽度或宽高。用 `![[观测简报.pdf#page=3]]` 打开指定页。音视频、Bases 和查询块仅作兼容性对照，暂不提供内嵌播放或查询。

## 本定制版的主要改动

- **阅读与导航**　优化大纲、分栏同步滚动和段落间距。文内锚点就地跳转，网页及其他文件默认在新标签页打开。
- **Markdown 与 Obsidian**　支持 YAML 属性、标签检索、高亮、隐藏注释、嵌套提示框和跨笔记嵌入。表格按内容分配列宽并自动换行，嵌套任务保留层级。
- **图片与图表**　同段多图并排，图片与 Mermaid 支持缩放、平移、重置和展开。流程图默认完整显示，连线同侧等距、按需避让，长标签自动换行。
- **编辑与审阅**　优化源码工具栏、表情选择、字数统计和悬停提示，修复拼音输入中断及光标跳转。未内置的代码语言自动回退。

## 开发与验证

```bash
pnpm dev        # 加载 build/chrome-mv3-dev
pnpm typecheck
pnpm test
pnpm build      # 输出到 build/chrome-mv3-prod
```

生产构建更新后，在扩展管理页重新加载扩展，再刷新已打开的文档。使用 Node 24 避免 Node 22 下的 Plasmo 构建问题。生成的 Shiki 和 CodeMirror 包无需提交。

扩展基于 Plasmo、React 和 TypeScript。Markdown 由 markdown-it 和 DOMPurify 处理，代码、公式和图表分别使用 Shiki、KaTeX、Pele 与 Vega-Lite。

[用户指南](docs/user-guide.md) · [系统设计](docs/system-design.md) · [Chrome 手动检查](docs/manual-test.md) · [架构决策](docs/adr/)

## 隐私与许可

本地阅读、编辑和审阅无需账号，无遥测。网页预览默认关闭，启用时申请网站权限。分享快照需主动确认上传。

本项目沿用 [MIT 许可证](LICENSE)，Copyright © 2026 Jing Yang。再分发时请保留版权及许可声明。Markside 名称、Logo、商店发行版及商标归原作者所有。
