# 慢慢写 · Vue 博客

基于 Vue 3 + Vite 的 Markdown 博客，通过 GitHub Actions 部署到 GitHub Pages。

## 本地运行

```bash
npm install
npm run dev
```

构建与预览：

```bash
npm run build
npm run preview
```

## 写文章

在 `doc/` 目录下新建 Markdown 文件。可用 YAML frontmatter 设置标题、日期、分类、简介、标签和封面：

```md
---
title: 一篇新文章
date: 2026-12-03
category: 随笔
description: 文章列表中显示的简短介绍。
tags:
  - 生活
cover: ./images/cover.jpg
---

正文支持标准 Markdown。
```

图片可放在文章旁的 `images/` 目录，再用相对路径引用：`![图片说明](./images/cover.jpg)`。封面和正文图片均支持相对路径；也可以直接使用图片 URL。

## 部署到 GitHub Pages

本仓库按 **用户主页仓库** 配置，仓库名为 `<USERNAME>.github.io`，部署后访问：

```
https://<USERNAME>.github.io/
```

### 1. 关联远程仓库并推送

```bash
git remote add origin git@github.com:<USERNAME>/<USERNAME>.github.io.git
git push -u origin master
```

（当前仓库默认分支为 `master`，workflow 监听的也是 `master`；若远程已有内容，请先处理。）

### 2. 开启 Pages（只需一次）

仓库页面 → **Settings → Pages** → **Build and deployment → Source** 选择 **GitHub Actions**。

### 3. 等待自动部署

推送到 `master` 分支会触发 [`.github/workflows/main.yml`](.github/workflows/main.yml)：安装依赖 → 构建 → 上传 `dist` → 部署。
也可以在 **Actions** 标签页手动运行「Deploy Vue to GitHub Pages」。

> 注意：**本地不需要执行 `npm run build`**。构建发生在 GitHub Actions 的云端机器上，
> 本地生成的 `dist/` 已被 `.gitignore` 忽略，不会上传。本地构建只用于自己预览/排错。

## 关于 `base`（重要）

- **用户主页仓库**（`<USERNAME>.github.io`，本仓库的情况）：部署在根路径 `/`，用默认的 `npm run build` 即可。
- **普通项目仓库**（例如名为 `githubweb`，访问 `https://<USERNAME>.github.io/githubweb/`）：部署在 `/<仓库名>/` 子路径下，
  Vite 默认按根路径 `/` 生成资源引用会导致 JS/CSS 404、页面白屏，必须把 workflow 的构建命令改成：

  ```yaml
  run: npm run build -- --base=/${{ github.event.repository.name }}/
  ```

  本地 `npm run dev` 不受影响。

## 目录结构

```
├── .github/workflows/main.yml  # Pages 自动部署
├── .gitignore
├── index.html
├── package.json
├── package-lock.json          # CI 使用 npm ci，必须提交
├── vite.config.js
├── doc/                       # Markdown 文章和文章图片
└── src/
    ├── main.js
    ├── App.vue               # 博客列表与文章阅读页
    └── style.css
```
