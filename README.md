# 学习笔记

记录学习与成长的个人笔记站。基于 Vue 3 + Vite 构建，是一个纯前端的单页应用（SPA）：没有后端和数据库，用 Markdown 写文章，用 GitHub Actions 自动部署到 GitHub Pages。

目前包含 CPU / LLVM / 编译原理 / AscendNPU IR / CRTP 等学习笔记，以及一个可交互的 **NPU Unified Buffer 模拟页**。

## 功能

- **文章列表**：按日期倒序排列，支持顶部分类导航。
- **分类与搜索**：分类根据 `doc/` 的文件夹结构自动生成；文章页的文档侧栏支持按标题、简介、分类和标签搜索，在文章页按 `⌘K` / `Ctrl K` 可聚焦搜索框。
- **Markdown 阅读**：支持 frontmatter、表格、带语法高亮和「复制」按钮的代码块（额外支持 LLVM 语法）、文章锚点目录、上一篇 / 下一篇、阅读进度条和返回顶部。文档内相对路径引用的本地图片会自动解析。
- **路由**：使用 hash 路由，阅读地址为 `#/<文章文件名>`（不含 `.md`）。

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

在 `doc/` 下新建 Markdown 文件，例如 `doc/设计模式/新笔记.md`，访问 `#/新笔记` 阅读。文章无需手动注册。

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
- 文章的 URL 标识来自**文件名**（去掉 `.md`）。不同文件夹下的同名文件会共用同一个阅读地址，请保持文件名唯一。
- 旧版阅读链接 `#/post/<文章标识>` 会自动跳转到新地址；旧的 UB 入口 `#/ub` 会跳转到 `#/unified-buffer`。

### 图片

文章图片放在 `doc/images/`，从文章所在目录用相对路径引用；也可以直接使用图片 URL。例如在 `doc/设计模式/新笔记.md` 中引用 `doc/images/通用微处理器架构.png`：

```md
![通用微处理器架构](../images/通用微处理器架构.png)
```

支持 `png / jpg / jpeg / gif / webp / svg / avif`。路径中有空格等内容时建议使用 `%20` 等 URL 编码，例如 `../images/AscendNPU%20IR%20架构.png`。图片会在构建时作为站点资源打包，无需手动上传到图床。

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
├── index.html                  # HTML 入口
├── package.json                # 依赖与脚本
├── package-lock.json           # CI 使用的锁文件
├── vite.config.js              # Vite 插件配置
├── doc/                        # Markdown 文章，按文件夹自动分类
│   ├── images/                 # 文档图片
│   ├── 源码/ LLVM.md
│   ├── 编译原理/               # LLVM、AscendNPU IR 等
│   ├── 设计模式/ CRTP.md
│   └── …                       # AICS / Infra / Plan / 日常 / 量化
└── src/
    ├── main.js                 # 应用入口
    ├── App.vue                 # 列表、搜索、分类侧栏、Markdown 阅读与目录
    ├── style.css               # 全站样式
    └── components/
        └── UbBoard.vue         # NPU Unified Buffer 模拟页
```

技术栈：Vue 3、Vite 8、markdown-it（Markdown 渲染）、highlight.js（代码高亮）、yaml（解析 frontmatter）。
