# MarkRWP

**本地 Markdown 阅读、审阅与编辑的 Chrome 扩展**，基于开源项目 [Markside](https://github.com/ericjy/markside) 的个人定制版。

在浏览器里直接打开本地 `.md` / `.mdx` / `.markdown` 文件，享受排版良好的预览、代码高亮、图表和公式；像在文档里批注一样写 Review，再把反馈交给 coding agent。所有普通阅读与编辑都在本机完成，没有账号，也没有遥测。

> 本项目 fork 自 Markside（MIT License，Copyright © 2026 Jing Yang）。原项目名称、Logo、商店发行版及商标归原作者所有；本仓库是非官方的个人定制版本。

## 功能

- **Markdown 预览**：表格、任务列表、GitHub Alerts、脚注、Wikilinks、Frontmatter、目录大纲、相对链接。
- **代码与图表**：Shiki 代码高亮与复制按钮、Mermaid 流程图（Pele 渲染，支持缩放/平移/展开）、Vega-Lite 图表、KaTeX 数学公式。
- **三种模式**：Preview、Source、Split；Source 使用 CodeMirror，Split 支持拖动分隔条。
- **Review 审阅**：在段落上添加锚定评论、文本替换建议和整体备注，一键复制成 agent 可用的提示词；通过文档旁的 `<document>.review.json` 与本地 agent 往返。
- **文件导航**：文件树、面包屑、文档大纲、`Cmd+P` / `Ctrl+P` 快速切换、Wikilink 与相对链接跳转。
- **安全保存**：`Cmd+S` / `Ctrl+S` 写回原文件；Auto Save 可选且默认关闭；覆盖前检测磁盘上的外部修改。
- **更多文件类型**：文本/代码文件用源码编辑器打开，图片使用内置查看器。
- **本地优先**：本地阅读、编辑和 Review 数据都留在本机；快照分享为可选的 Beta 功能。
- **主题与语言**：浅色/深色主题，多语言界面。

## 本定制版的主要改动

- 图片与图表交互优化：支持指定图片尺寸、缩放、平移、展开与重置，Mermaid 默认适配图框并完整显示。
- Preview / Split / Source 模式与大纲交互优化，预览默认显示大纲，分栏时源码与预览按段落对齐、同步滚动。文档中的网页和其他文件链接默认在新标签页打开。
- 优化表情选择、字数统计和源码编辑，修复审阅面板拼音输入中断和光标跳到末尾的问题。
- 统一的自定义 tooltip 样式。
- Markdown 渲染增强：`\(...\)` 行内公式、同段多图并排、段落间距优化。支持 Obsidian 提示框（别名、自定义标题、折叠）、高亮、隐藏注释、标签检索和 YAML 属性，可跨目录引用笔记、章节和块，嵌入图片与 PDF。表格铺满正文，按内容分配列宽，超宽时自动换行。流程图同侧等距接线，优先直连、按需避让，长标签按节点宽度换行。
- Shiki 未内置语言的优雅回退（例如 `svg` 代码块按 XML 高亮），不再抛错。
- 多语言文案、主题与样式的细节调整。
- 相应测试与文档更新。

## 技术栈

| 领域 | 技术 |
| --- | --- |
| 扩展框架 | Plasmo 0.90.5、Chrome Manifest V3 |
| UI | React 18、TypeScript、Tailwind CSS、Radix UI |
| Markdown | markdown-it、DOMPurify、KaTeX |
| 代码高亮 | Shiki（预打包） |
| 编辑器 | CodeMirror 6（预打包） |
| 图表 | Pele（Mermaid）、ELK（流程图布局）、Vega-Lite |
| 存储 | IndexedDB、`chrome.storage` |

## 本地开发

要求 Node 24（见 `.nvmrc`）和 pnpm 10.28.2（见 `package.json`）。

```bash
nvm use
npm install --global pnpm@10.28.2
pnpm install --frozen-lockfile
pnpm dev
```

然后在 `chrome://extensions` 中以“加载已解压的扩展程序”方式加载 `build/chrome-mv3-dev`，并在扩展详情中开启 **允许访问文件网址**（Allow access to file URLs）。

生产构建：

```bash
pnpm build        # 输出到 build/chrome-mv3-prod
```

测试与类型检查：

```bash
pnpm typecheck
pnpm test
```

> 注意：不要使用 Node 22，Plasmo 构建可能出现段错误。Shiki、CodeMirror 等生成的 bundle 不提交到仓库。

## 目录结构

```text
contents/       内容脚本入口
components/     内容应用与界面组件
hooks/          内容应用状态与行为
lib/            渲染、存储、文件访问、测试等核心逻辑
background.ts   本地文件读取中继与后台任务
popup.tsx       扩展弹窗
options.tsx     设置页
tabs/           新建草稿等页面
cli/            可选的 markside CLI
scripts/        构建与发布脚本
docs/           用户指南、系统设计与 ADR
```

## 隐私

- 普通本地文件的阅读、编辑与 Review 数据都留在本机。
- 没有分析、遥测或账号。
- 网站上的 Markdown 预览默认关闭，开启时才会请求对应站点权限。
- 快照分享是显式操作，内容不会在未确认时上传。

## 许可证与致谢

本项目沿用上游的 [MIT License](LICENSE)，Copyright © 2026 Jing Yang。

- 上游项目：[ericjy/markside](https://github.com/ericjy/markside)
- 使用或再分发时请保留 `LICENSE` 中的版权与许可声明，并注明本项目基于 Markside。
