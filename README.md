# 学习笔记

记录学习与成长的个人笔记站。基于 Vue 3 + Vite 构建，是一个纯前端的单页应用（SPA）：没有后端和数据库，用 Markdown 写文章、用 Jupyter Notebook 记录实验，用 GitHub Actions 自动部署到 GitHub Pages。

目前包含 CPU / LLVM / 编译原理 / AscendNPU IR / CRTP 等学习笔记、`.ipynb` Notebook 文档，以及一个可交互的 **NPU Unified Buffer 模拟页**。

## 功能

- **文章列表**：按日期倒序排列，支持顶部分类导航。
- **分类与搜索**：分类根据 `doc/` 的文件夹结构自动生成；文章页的文档侧栏支持按标题、简介、分类和标签搜索，在文章页按 `⌘K` / `Ctrl K` 可聚焦搜索框。
- **Markdown 阅读**：支持 frontmatter、表格、带语法高亮和「复制」按钮的代码块（额外支持 LLVM 语法）、文章锚点目录、上一篇 / 下一篇、阅读进度条和返回顶部。文档内相对路径引用的本地图片会自动解析。
- **Notebook 阅读**：自动发现 `doc/` 下的 Jupyter Notebook，在浏览器里展示 Markdown、代码单元和已保存的输出，不需要 Python 内核；用法见下文「写 Notebook（`.ipynb`）」。
- **路由**：使用 hash 路由，阅读地址为 `#/<文章文件名>`（不含 `.md` 或 `.ipynb`）。

## 本地运行

需要 Node.js `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）。

```bash
npm install
npm run dev
```

终端会打印本地地址（Vite 默认 `http://localhost:5173`）。文章和图片均由 `import.meta.glob` 自动收集，无需在代码中手动登记。

```bash
npm run build    # 生产构建，产物输出到 dist/
npm run preview  # 本地预览构建产物
```

> 本地执行 `npm run build` 只用于预览和排查问题，不是发布的前提。托管在 GitHub Pages 的自动构建由 CI 完成。

## 写文章

在 `doc/` 下新建 Markdown 文件，例如 `doc/设计模式/新笔记.md`，访问 `#/新笔记` 阅读。Markdown 与 Notebook 都无需手动注册，由 Vite 的 `import.meta.glob` 自动发现；新文件在重新构建（或开发服务器刷新/重启）后出现。

### Frontmatter（可选）

文件开头可用 YAML frontmatter 设置展示信息：

```md
---
title: 一篇新文章
date: 2026-12-18
description: 文章列表中显示的简短介绍。
tags:
  - 随笔
  - 学习
---

正文从这里开始，支持标准 Markdown。
```

| 字段 | 作用 | 省略时 |
| --- | --- | --- |
| `title` | 文章标题 | 使用去掉 `.md` 的文件名，`-`、`_` 替换为空格 |
| `date` | 展示日期（建议使用 `YYYY-MM-DD`），也用于文章列表排序 | 不显示日期；无日期的文章排在带日期的文章之后 |
| `description` | 列表和文章页显示的简介 | 依次回退到 `excerpt` 字段、正文第一个非标题段落 |
| `tags` | 标签数组，用于搜索 | 无标签 |

> 新版站点**没有** `cover` 和 `category` 这两个 frontmatter 字段。封面不会渲染，分类完全由文件夹路径决定；写上它们也不会生效。

### 分类和链接

- 分类就是文章相对 `doc/` 的目录路径，多级目录用 `/` 连接，例如 `doc/源码/LLVM.md` 的分类为 `源码`；直接放在 `doc/` 根目录下的文章归为「无分类」。
- 顶部导航使用当前已有文章的完整分类路径（例如 `源码` 与 `编译原理` 平级），没有按上层目录聚合。
- 文章的 URL 标识来自**文件名**（去掉扩展名）。不同文件夹下的同名文件、或同名的 `.md` 与 `.ipynb` 会共用同一个阅读地址，请保持文件名唯一。
- 旧版阅读链接 `#/post/<文章标识>` 会自动跳转到新地址；旧的 UB 入口 `#/ub` 会跳转到 `#/unified-buffer`。

### 图片

文章图片放在 `doc/images/`，从文章所在目录用相对路径引用；也可以直接使用图片 URL。例如在 `doc/设计模式/新笔记.md` 中引用 `doc/images/通用微处理器架构.png`：

```md
![通用微处理器架构](../images/通用微处理器架构.png)
```

支持 `png / jpg / jpeg / gif / webp / svg / avif`。路径中有空格等内容时建议使用 `%20` 等 URL 编码，例如 `../images/AscendNPU%20IR%20架构.png`。图片会在构建时作为站点资源打包，无需手动上传到图床。

## 写 Notebook（`.ipynb`）

把 Jupyter 保存的 **nbformat 4** `.ipynb` 文件放进 `doc/` 下的任意分类目录即可，例如 `doc/test/hello.ipynb` 会自动出现在「test」分类和文章列表中，地址为 `#/hello`。它和 Markdown 共用分类、搜索、左侧文档树、右侧标题目录、上一篇 / 下一篇等能力。

### 标题、简介与更新时间

- **标题**：直接使用 **Notebook 文件名（去掉 `.ipynb`）**，例如 `doc/test/hello.ipynb` 的标题是 `hello`，中文、空格等文件名内容会保留。文件内容里的首个标题或 `metadata.title` 不会改写页面标题。
- **更新时间**：使用**文件的创建日期**（本地时区，显示为 `YYYY-MM-DD`），并作为文章列表的排序依据；它**不是**文件的最后修改时间，也不是 Notebook 内置的 kernel 或 cell 时间。
  - 新建但尚未提交的文件（`git status` 中尚未跟踪）取当前文件系统的创建时间。
  - 已被 Git 跟踪的文件，因为在新机器或 CI 检出时文件系统创建时间会变成检出时间，构建时改用该文件**最早一次加入 Git 的提交日期**作为稳定回退；因此 `git add/commit` 后显示的日期可能从本机创建日变成提交日。
  - 日期在 Vite 构建时由 `build/notebook-meta.js` 注入构建产物，GitHub Pages 等纯静态环境无需服务端即可显示；若要改变已跟踪文件的展示日期，需要修改它的创建记录或最早加入 Git 的历史。
- **简介**：取第一个 Markdown 单元中首段纯文本（不把标题或代码当简介）；没有时留空。标签不读取 Notebook 元数据，所以 Notebook 暂无标签。

### 支持的显示内容

- **Markdown 单元**：正常渲染 Markdown（加粗、列表、表格、链接、行内代码、代码围栏、标题锚点等）；`attachment:` 图片附件支持 `png / jpeg / gif / webp`，也可用相对路径引用 `doc/images/` 下的图片。标题 id 会跨单元去重，并由文章右侧目录导航。
- **代码单元**：按 Notebook 的 language 信息做语法高亮，显示 `In [执行序号]` 和带复制按钮的代码块；没有执行过的代码单元显示 `In [ ]`。单元源码始终按纯文本展示，**不会在浏览器里执行**。
- **已保存的输出**：
  - `stream`（stdout / stderr）和 `error`（traceback）以等宽文本显示，支持常见 ANSI 终端颜色；stderr 与错误用浅红底区分。
  - `execute_result` / `display_data` 支持清洗后展示 `text/html`；`image/svg+xml` 清洗后内嵌显示，`image/png`、`image/jpeg`、`image/gif`、`image/webp` 以 data URI 显示；也支持 `text/markdown`、`text/plain`、`application/json`，以及按纯文本展示的 `text/latex / text/csv / text/tab-separated-values`。同一输出含多种 MIME 时，按 HTML → SVG → 位图 → Markdown → JSON → 纯文本的优先级选一种显示。
  - 每个代码单元的输出区最多显示 **360 px** 高（窄屏 `≤ 768px` 为 **300 px**）；超出后可在输出区里用鼠标滚轮、触控板或触摸上下滚动，并显示「上下滚动查看全部输出」的提示。短输出保持自然高度，不出现滚动条或提示；仅超出时输出区可用 Tab 聚焦并用方向键滚动。输出区的限高不影响代码块和正文。
  - `raw` 单元按纯文本显示；无输出的代码单元、空输出会被跳过。交互式 Widget（`application/vnd.jupyter.widget*`）仅显示不可交互的提示，其他无法显示的 MIME 会回退到可显示的纯文本或给出说明。
- **安全**：Notebook 的 HTML / SVG 富输出会先经过 DOMPurify 清洗（移除脚本、事件属性、嵌入框架、`style` 等）；代码、纯文本输出和未识别的单元内容不会作为 HTML 注入。Markdown 正文仍不解析原始 HTML。

### 限制

- 只静态读取已有的 `.ipynb` JSON，不会启动或连接 Jupyter Kernel，不能运行、修改或保存代码与输出。要看最新输出，请先在 Jupyter 里运行并保存文件。
- 只支持 nbformat 4 的 JSON 格式（体积上限 8 MB）；损坏的 JSON、旧版 `nbformat` 或缺少 `cells` 会被显示为一条文章内错误提示，不影响其他文章。未知类型的单个单元会提示并跳过，其余单元继续显示。
- JavaScript / 插件 / Widget 的交互、动画、`set_next_input` 等实时行为不支持；它面向静态阅读，不是完整的 JupyterLab 渲染器。

## NPU Unified Buffer 模拟页

访问顶部导航「UB模拟」，或打开 `#/unified-buffer`。这是一个纯前端的内存可视化工具，**只做布局和容量占用演示，不模拟时序、带宽或真实访问请求**。

- **容量预设**：在 Ascend 910（192 KB）和 Ascend 950（384 KB）之间切换。固定结构为每 32 B 一个 Block、每 Bank 128 个 Block（4 KB）、每 Bank Group 3 个 Bank（12 KB / 384 Block）；910 对应 16 个 Bank Group，950 对应 32 个。
- **输入配置**：添加、删除输入，修改名称、数据类型（如 float / half / bfloat16 / fp8 / int8 等）和元素个数，可通过数字框、滑块或滑块滚轮调整。每个输入占用字节数为「元素个数 × 类型字节数」，再向上取整到 32 B Block。容量按型号固定，不能任意输入。
- **分配规则**：输入按列表顺序依次排在连续的逻辑 Block 区间内，显示会按 Bank 边界拆成多段色块。放不下的输入及其后面的输入会标记为「超出 UB 容量」，不会获得分配区间。内部碎片会单独标出「补齐到」的实际占用字节数。
- **悬停信息**：鼠标停在色块或 Block 上，可以查看所属 BG / Bank / Block、全局编号、地址范围、元素数、实际字节和补齐占用等。
- **本地保存**：当前芯片型号和输入配置保存在浏览器的 `localStorage` 中（键 `ub-sim-config-v1`），刷新后仍在；「UB 设置」悬浮面板可按住拖动。清除浏览器站点数据可重置。
- UI 提示的冲突规则为「同一 Bank Group 内：读读 / 写写冲突；同一 Bank 内：读写冲突」，页面仅作提示，不进行冲突检测或调度模拟。

> 容量取自前端预设，不会探测真实硬件；Ascend 950 的预设容量仍为占位值。如需调整规格或增加型号，修改 `src/components/UbBoard.vue` 中的 `CHIP_PRESETS`（容量需为 12 KB 的整数倍以保持 Bank Group 完整）。

## 部署到 GitHub Pages

本仓库按 **用户主页仓库** 配置：远程为 `20203246/20203246.github.io`，部署在根路径，访问地址为 <https://20203246.github.io/>。默认分支为 `master`。

1. 在仓库 **Settings → Pages → Build and deployment** 将 **Source** 设为 **GitHub Actions**（只需一次）。
2. 推送到 `master`，或到 **Actions** 手动运行「Deploy Vue to GitHub Pages」。
3. [`.github/workflows/main.yml`](.github/workflows/main.yml) 会执行：检出 → 安装 Node LTS → `npm ci` → `npm run build` → 上传 `dist/` → 部署。

`dist/` 已被 `.gitignore` 忽略，无需提交构建产物。修改依赖后请同步提交 `package-lock.json`，CI 使用 `npm ci`。

### 改用普通项目仓库时

如果部署地址变为 `https://<USERNAME>.github.io/<仓库名>/`，需要让构建使用仓库名前缀，否则静态资源路径会 404。可将 workflow 中的构建命令改为：

```yaml
run: npm run build -- --base=/${{ github.event.repository.name }}/
```

也可在 `vite.config.js` 里设置 `base: '/<仓库名>/'`。本地开发与预览不受部署子路径影响。

## 目录结构

```text
.
├── .github/workflows/main.yml  # GitHub Pages 自动部署
├── build/notebook-meta.js      # 构建时读取 Notebook 文件创建日期
├── index.html                  # HTML 入口
├── package.json                # 依赖与脚本
├── package-lock.json           # CI 使用的锁文件
├── vite.config.js              # Vite 插件配置
├── doc/                        # Markdown / .ipynb 文章，按文件夹自动分类
│   ├── images/                 # 文档图片
│   ├── 源码/ LLVM.md
│   ├── 编译原理/               # LLVM、AscendNPU IR 等
│   ├── 设计模式/ CRTP.md
│   ├── test/ hello.ipynb       # Notebook 示例
│   └── …                       # AICS / Infra / Plan / 日常 / 量化
└── src/
    ├── main.js                 # 应用入口
    ├── App.vue                 # 列表、搜索、分类侧栏、文章阅读与目录
    ├── markdown.js             # Markdown / Notebook 共用的渲染与高亮
    ├── notebook.js             # .ipynb 解析、输出渲染、ANSI 颜色与 HTML/SVG 净化
    ├── style.css               # 全站样式
    └── components/
        └── UbBoard.vue         # NPU Unified Buffer 模拟页
```

技术栈：Vue 3、Vite 8、markdown-it（Markdown 渲染）、highlight.js（代码高亮）、yaml（解析 frontmatter）、DOMPurify（净化 Notebook 富输出，不附带 Node 后端）。
