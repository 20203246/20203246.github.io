<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { parse as parseYaml } from 'yaml'
import UbBoard from './components/UbBoard.vue'
import { createMarkdownEnvironment, createMarkdownRenderer, escapeHtml } from './markdown.js'
import {
  NotebookFormatError,
  parseNotebook,
  renderNotebook,
  updateNotebookOutputOverflow,
} from './notebook.js'

const markdownFiles = import.meta.glob('/doc/**/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
})

const notebookFiles = import.meta.glob('/doc/**/*.ipynb', {
  eager: true,
  query: '?raw',
  import: 'default',
})

// 构建时注入文件创建日期；部署后的静态文件没有可靠的本地创建时间。
const notebookMetaFiles = import.meta.glob('/doc/**/*.ipynb', {
  eager: true,
  query: '?notebook-meta',
  import: 'default',
})

const imageFiles = import.meta.glob('/doc/**/*.{png,jpg,jpeg,gif,webp,svg,avif}', {
  eager: true,
  query: '?url',
  import: 'default',
})

function parseDocument(rawContent) {
  const frontmatter = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)
  if (!frontmatter) return { data: {}, content: rawContent }

  const data = parseYaml(frontmatter[1])
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Markdown frontmatter must contain a YAML object.')
  }

  return {
    data,
    content: rawContent.slice(frontmatter[0].length),
  }
}

function resolveImagePath(source, documentPath) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(source)) return source

  // 解码 URL 编码（markdown-it 会把中文路径编码）
  let decodedSource = source
  try {
    decodedSource = decodeURIComponent(source)
  } catch {
    // 如果解码失败，使用原始路径
  }

  const [relativePath, suffix = ''] = decodedSource.split(/(?=[?#])/u, 2)
  const segments = documentPath.split('/').slice(1, -1)

  for (const segment of relativePath.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      segments.pop()
    } else {
      segments.push(segment)
    }
  }

  return imageFiles[`/${segments.join('/')}`]
    ? `${imageFiles[`/${segments.join('/')}`]}${suffix}`
    : source
}

function prepareMarkdownPost(path, rawContent) {
  try {
    const { content, data } = parseDocument(rawContent)
    const slug = path.split('/').pop().replace(/\.md$/i, '')
    const firstParagraph = content
      .split(/\n\s*\n/u)
      .find((paragraph) => paragraph.trim() && !paragraph.trim().startsWith('#'))
      ?.replace(/[`*_>#\[\]]/gu, '')
      .trim()

    // category 由所在文件夹推导：doc/<分类目录…>/<文件>.md，多级用 / 连接，无文件夹记作"无分类"
    const dirs = path.split('/').slice(2, -1)

    return {
      slug,
      path,
      kind: 'markdown',
      title: data.title || slug.replace(/[-_]/gu, ' '),
      description: data.description || data.excerpt || firstParagraph || '',
      date: data.date || '',
      category: dirs.length ? dirs.join('/') : '无分类',
      tags: Array.isArray(data.tags) ? data.tags : [],
      content,
      error: '',
      readMinutes: Math.max(1, Math.round(content.replace(/\s/gu, '').length / 400)),
    }
  } catch {
    const slug = path.split('/').pop().replace(/\.md$/iu, '')
    return {
      slug,
      path,
      kind: 'markdown',
      title: slug,
      description: '',
      date: '',
      category: path.split('/').slice(2, -1).join('/') || '无分类',
      tags: [],
      content: '',
      error: '文章格式无法解析，请检查 frontmatter。',
      readMinutes: 1,
    }
  }
}

function prepareNotebookPost(path, rawContent, createdAt = '') {
  const slug = path.split('/').pop().replace(/\.ipynb$/iu, '')
  const category = path.split('/').slice(2, -1).join('/') || '无分类'
  try {
    const notebook = parseNotebook(rawContent, path)
    return {
      slug,
      path,
      kind: 'notebook',
      title: notebook.title,
      description: notebook.description,
      // 更新时间 = 文件创建日期（由 build/notebook-meta.js 注入），不是内置元数据或修改时间。
      date: createdAt,
      category,
      tags: [],
      content: rawContent,
      notebook,
      error: '',
      readMinutes: notebook.readMinutes,
    }
  } catch (error) {
    return {
      slug,
      path,
      kind: 'notebook',
      title: slug,
      description: '',
      date: createdAt,
      category,
      tags: [],
      content: rawContent,
      error: error instanceof NotebookFormatError ? error.message : 'Notebook 无法解析，请检查文件内容。',
      readMinutes: 1,
    }
  }
}

const posts = [
  ...Object.entries(markdownFiles).map(([path, rawContent]) => prepareMarkdownPost(path, rawContent)),
  ...Object.entries(notebookFiles).map(([path, rawContent]) =>
    prepareNotebookPost(path, rawContent, notebookMetaFiles[path]?.createdAt || '')
  ),
]
  .sort((first, second) => String(second.date).localeCompare(String(first.date)))

const categories = ['全部', ...new Set(posts.map((post) => post.category))]
const selectedCategory = ref('全部')
const searchQuery = ref('')
const searchInput = ref(null)
const UB_ROUTE = 'unified-buffer'

/* 兼容旧链接：#/post/xxx 自动跳成 #/xxx；#/ub 跳到新地址 */
function readRouteHash() {
  const legacy = window.location.hash.match(/^#\/post\/([^/?#]+)/u)
  if (legacy) {
    const normalized = `#/${legacy[1]}`
    window.history.replaceState(null, '', normalized)
    return normalized
  }
  if (/^#\/ub\/?$/u.test(window.location.hash)) {
    const normalized = `#/${UB_ROUTE}`
    window.history.replaceState(null, '', normalized)
    return normalized
  }
  return window.location.hash
}

const routeHash = ref(readRouteHash())
const currentSlug = computed(() => {
  const match = routeHash.value.match(/^#\/([^/?#]+)/u)
  return match ? decodeURIComponent(match[1]) : undefined
})
const isUbPage = computed(() =>
  routeHash.value === `#/${UB_ROUTE}` || routeHash.value === `#/${UB_ROUTE}/`
)
const selectedPost = computed(() => posts.find((post) => post.slug === currentSlug.value))
const filteredPosts = computed(() => {
  const query = searchQuery.value.trim().toLocaleLowerCase()

  return posts.filter((post) => {
    const matchesCategory =
      selectedCategory.value === '全部' || post.category === selectedCategory.value
    const matchesQuery =
      !query ||
      [post.title, post.description, post.category, ...post.tags]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query)

    return matchesCategory && matchesQuery
  })
})

const markdown = createMarkdownRenderer()

/* 复制按钮 + 标题锚点事件绑定 */
function setupCopyButtons() {
  nextTick(() => {
    const article = articleEl.value
    if (!article) return

    // 标题锚点：JS 滚动到对应标题，不改动路由 hash
    article.querySelectorAll('.header-anchor').forEach((anchor) => {
      anchor.onclick = (event) => {
        event.preventDefault()
        const id = anchor.getAttribute('data-heading-id')
        if (id) scrollToHeading(id)
      }
    })

    article.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.onclick = async () => {
        const code = btn.getAttribute('data-code') || ''
        try {
          await navigator.clipboard.writeText(code)
        } catch {
          const ta = document.createElement('textarea')
          ta.value = code
          ta.style.position = 'fixed'
          ta.style.opacity = '0'
          document.body.appendChild(ta)
          ta.select()
          document.execCommand('copy')
          document.body.removeChild(ta)
        }
        btn.textContent = '已复制'
        btn.classList.add('copied')
        setTimeout(() => {
          btn.textContent = '复制'
          btn.classList.remove('copied')
        }, 1500)
      }
    })
  })
}

/* 只在输出内容实际超出限高时显示滚动提示；字体加载、图片解码或窗口变化后重新判断 */
let outputResizeObserver = null
let outputOverflowFrame = 0

function refreshNotebookOutputOverflow() {
  const article = articleEl.value
  if (!article) return
  article.querySelectorAll('.notebook-outputs').forEach((region) => {
    updateNotebookOutputOverflow(region)
  })
}

function scheduleNotebookOutputOverflow() {
  cancelAnimationFrame(outputOverflowFrame)
  outputOverflowFrame = requestAnimationFrame(refreshNotebookOutputOverflow)
}

function setupNotebookOutputOverflow() {
  outputResizeObserver?.disconnect()
  outputResizeObserver = null
  refreshNotebookOutputOverflow()

  const article = articleEl.value
  if (!article || !selectedPost.value?.notebook) return
  const regions = article.querySelectorAll('.notebook-outputs')
  if (regions.length === 0) return

  // 没有 ResizeObserver 的旧浏览器保留初始检测结果，仍可正常滚动。
  if (typeof ResizeObserver === 'undefined') return
  outputResizeObserver = new ResizeObserver(scheduleNotebookOutputOverflow)
  article.querySelectorAll('.notebook-outputs-wrap').forEach((wrap) => {
    outputResizeObserver.observe(wrap)
    const region = wrap.querySelector('.notebook-outputs')
    region?.querySelectorAll('img').forEach((img) => {
      if (!img.complete) img.addEventListener('load', scheduleNotebookOutputOverflow, { once: true })
    })
  })
}

/* ===== 左侧文档树：按分类分组 ===== */
const docTree = computed(() => {
  const groups = new Map()

  for (const post of posts) {
    if (!groups.has(post.category)) groups.set(post.category, [])
    groups.get(post.category).push(post)
  }

  return [...groups.entries()].map(([category, items]) => ({ category, items }))
})

const collapsedGroups = ref(new Set())

function toggleGroup(category) {
  const next = new Set(collapsedGroups.value)
  next.has(category) ? next.delete(category) : next.add(category)
  collapsedGroups.value = next
}

/* 左侧文档树整体隐藏/展开 */
const sidebarHidden = ref(false)

function toggleSidebar() {
  sidebarHidden.value = !sidebarHidden.value
}

function filteredTreePosts(items) {
  const query = searchQuery.value.trim().toLocaleLowerCase()
  if (!query) return items

  return items.filter((post) =>
    [post.title, post.description, post.category, ...post.tags]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query)
  )
}

/* 把分类路径拆成面包屑段，用于首页"来自：分类/文档" */
function categorySegments(category) {
  return category === '无分类' ? [] : category.split('/')
}

/* ===== 右侧本页目录：渲染时写入当前文章的标题列表 ===== */
const tocHeadings = ref([])
const activeHeading = ref('')
const articleEl = ref(null)
let headingObserver = null

const renderedContent = computed(() => {
  if (!selectedPost.value) return ''

  const post = selectedPost.value
  if (post.error) {
    tocHeadings.value = []
    activeHeading.value = ''
    return `<div class="article-error" role="alert">${escapeHtml(post.error)}</div>`
  }

  if (post.kind === 'notebook') {
    const { html, tocHeadings: headings } = renderNotebook(post.notebook, {
      document: document,
      resolveImage: resolveImagePath,
    })
    tocHeadings.value = headings
    activeHeading.value = headings[0]?.id || ''
    return html
  }

  const environment = createMarkdownEnvironment({
    documentPath: post.path,
    resolveImage: resolveImagePath,
  })
  const html = markdown.render(post.content, environment)
  tocHeadings.value = environment.tocHeadings
  activeHeading.value = environment.tocHeadings[0]?.id || ''

  return html
})

function setupHeadingObserver() {
  headingObserver?.disconnect()

  nextTick(() => {
    const container = articleEl.value
    if (!container || tocHeadings.value.length === 0) return

    const elements = tocHeadings.value
      .map((h) => document.getElementById(h.id))
      .filter(Boolean)

    headingObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            activeHeading.value = entry.target.id
            break
          }
        }
      },
      { rootMargin: '-80px 0px -60% 0px', threshold: 0.1 }
    )

    elements.forEach((el) => headingObserver.observe(el))
    if (elements[0]) activeHeading.value = elements[0].id
  })
}

function scrollToHeading(id) {
  const el = document.getElementById(id)
  if (!el) return

  activeHeading.value = id
  const top = el.getBoundingClientRect().top + window.scrollY - 72
  window.scrollTo({ top, behavior: 'smooth' })
}

watch(selectedPost, () => {
  if (selectedPost.value) {
    nextTick(() => { setupHeadingObserver(); setupCopyButtons(); setupNotebookOutputOverflow() })
  } else {
    headingObserver?.disconnect()
    outputResizeObserver?.disconnect()
    outputResizeObserver = null
    cancelAnimationFrame(outputOverflowFrame)
  }
})

watch(renderedContent, () => {
  if (selectedPost.value) {
    nextTick(() => { setupHeadingObserver(); setupCopyButtons(); setupNotebookOutputOverflow() })
  }
})

function syncRoute() {
  routeHash.value = readRouteHash()
}

/* 显式函数处理点击：模板内联给 ref 赋值不可靠，这里直接写 .value 并同步 URL */
function selectCategory(category) {
  selectedCategory.value = category
  window.location.hash = '#/'
}

function resetFilters() {
  searchQuery.value = ''
  selectedCategory.value = '全部'
}

/* ===== Scroll UI: progress bar + back-to-top ===== */
const scrollProgress = ref(0)
const showBackTop = ref(false)

function onScroll() {
  const doc = document.documentElement
  const max = doc.scrollHeight - window.innerHeight
  scrollProgress.value = max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0
  showBackTop.value = window.scrollY > 320
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ===== Prev / next article ===== */
const neighbors = computed(() => {
  if (!selectedPost.value) return null
  const index = posts.findIndex((post) => post.slug === selectedPost.value.slug)
  return {
    newer: index > 0 ? posts[index - 1] : null,
    older: index < posts.length - 1 ? posts[index + 1] : null,
  }
})

function focusSearch(event) {
  // 首页已无搜索框，⌘K 只在文章页聚焦侧栏搜索
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && selectedPost.value) {
    event.preventDefault()
    if (sidebarHidden.value) sidebarHidden.value = false
    searchInput.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('hashchange', syncRoute)
  window.addEventListener('keydown', focusSearch)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
  if (selectedPost.value) {
    nextTick(() => { setupHeadingObserver(); setupCopyButtons(); setupNotebookOutputOverflow() })
  }
})

onUnmounted(() => {
  window.removeEventListener('hashchange', syncRoute)
  window.removeEventListener('keydown', focusSearch)
  window.removeEventListener('scroll', onScroll)
  headingObserver?.disconnect()
  outputResizeObserver?.disconnect()
  outputResizeObserver = null
  cancelAnimationFrame(outputOverflowFrame)
})
</script>

<template>
  <div class="read-progress" :class="{ visible: scrollProgress > 0 && scrollProgress < 100 }">
    <span :style="{ width: `${scrollProgress}%` }"></span>
  </div>

  <div class="site-shell">
    <!-- Top Navigation -->
    <nav class="topnav">
      <div class="nav-left">
        <a class="brand" href="#/" aria-label="回到首页">
          <span>学习笔记</span>
        </a>
        <div class="nav-links">
          <button
            v-for="category in categories"
            :key="category"
            class="nav-link"
            :class="{ active: !isUbPage && selectedCategory === category }"
            @click="selectCategory(category)"
          >
            {{ category }}
          </button>
        </div>
      </div>
      <div class="nav-right">
        <a
          class="nav-link ub-link"
          :class="{ active: isUbPage }"
          :href="`#/${UB_ROUTE}`"
          :aria-current="isUbPage ? 'page' : undefined"
        >
          UB模拟
        </a>
      </div>
    </nav>

    <!-- Main Content -->
    <main class="main-content">
      <!-- UB Simulation View (placeholder, 后续填充内容) -->
      <template v-if="isUbPage">
        <UbBoard />
      </template>
      <template v-else-if="!selectedPost">
        <div class="doc-layout list-layout">
          <!-- Middle: article list -->
          <div class="doc-main">
            <div class="home-card">
              <div class="content-header">
                <span class="content-title">
                  {{ selectedCategory === '全部' ? '全部文章' : selectedCategory }}
                </span>
                <span class="content-count">共 {{ filteredPosts.length }} 篇</span>
              </div>

              <div v-if="filteredPosts.length" class="post-list">
                <a
                  v-for="post in filteredPosts"
                  :key="post.slug"
                  class="post-item"
                  :href="`#/${encodeURIComponent(post.slug)}`"
                >
                  <h3>{{ post.title }}</h3>
                  <p>{{ post.description }}</p>
                  <div class="post-item-footer">
                    <span class="post-source">
                      <span class="source-label">来自：</span>
                      <span class="source-path">
                        <template v-for="(segment, index) in categorySegments(post.category)" :key="segment">
                          <span :class="index === categorySegments(post.category).length - 1 ? 'source-current' : ''">
                            {{ segment }}
                          </span>
                          <span
                            v-if="index < categorySegments(post.category).length - 1"
                            class="source-sep"
                          >/</span>
                        </template>
                        <span class="source-sep">/</span>
                        <span class="source-current">{{ post.title }}</span>
                      </span>
                    </span>
                    <span v-if="post.date" class="post-date">{{ post.date }}</span>
                  </div>
                </a>
              </div>

              <div v-else class="empty-state">
                <span class="empty-mark">⌕</span>
                <h3>没有找到文章</h3>
                <p>换个关键词或分类试试</p>
                <button @click="resetFilters()">查看全部文章</button>
              </div>

              <footer class="page-footer">
                学习笔记 · 记录学习与成长 · © 2026
              </footer>
            </div>
          </div>
        </div>
      </template>

      <!-- Article Detail View -->
      <template v-else>
        <div class="doc-layout" :class="{ 'sidebar-hidden': sidebarHidden }">
          <!-- 收起后的展开按钮：小圆钮，不遮挡内容 -->
          <button
            v-show="sidebarHidden"
            class="sidebar-expand"
            aria-label="展开文档目录"
            @click="toggleSidebar"
          >
            <span aria-hidden="true">»</span>
          </button>

          <!-- Left: document tree sidebar -->
          <aside v-show="!sidebarHidden" class="doc-sidebar" aria-label="文档目录">
            <div class="sidebar-head">
              <button
                class="sidebar-toggle"
                aria-label="收起文档目录"
                aria-expanded="true"
                @click="toggleSidebar"
              >
                <span aria-hidden="true">«</span> 收起
              </button>
            </div>
            <label class="sidebar-search">
              <svg class="sidebar-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.4"/>
                <path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
              </svg>
              <input
                ref="searchInput"
                v-model="searchQuery"
                type="search"
                placeholder="搜索文档"
                aria-label="搜索文档"
              />
            </label>
            <nav class="doc-tree">
              <div
                v-for="group in docTree"
                :key="group.category"
                class="tree-group"
                :class="{ collapsed: collapsedGroups.has(group.category) }"
              >
                <button
                  class="tree-group-toggle"
                  :aria-expanded="!collapsedGroups.has(group.category)"
                  @click="toggleGroup(group.category)"
                >
                  <span class="tree-chevron" aria-hidden="true">▼</span>
                  <span>{{ group.category }}</span>
                  <span class="tree-count">{{ group.items.length }}</span>
                </button>
                <div class="tree-items">
                  <a
                    v-for="post in filteredTreePosts(group.items)"
                    :key="post.slug"
                    class="tree-item"
                    :class="{ active: post.slug === selectedPost.slug }"
                    :href="`#/${encodeURIComponent(post.slug)}`"
                  >
                    {{ post.title }}
                  </a>
                  <span v-if="!filteredTreePosts(group.items).length" class="tree-empty">
                    无匹配文档
                  </span>
                </div>
              </div>
            </nav>
          </aside>

          <!-- Middle: article content -->
          <div class="doc-main">
            <div class="detail-card">
            <nav class="breadcrumb" aria-label="面包屑">
              <a class="crumb-home" href="#/" aria-label="回到首页">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M2.5 6.5L8 2.5l5.5 4V13a1 1 0 0 1-1 1h-3v-4h-2v4h-3a1 1 0 0 1-1-1V6.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
                </svg>
              </a>
              <span class="crumb-sep">/</span>
              <a href="#/" @click.prevent="selectCategory(selectedPost.category)">
                {{ selectedPost.category }}
              </a>
              <span class="crumb-sep">/</span>
              <span class="crumb-current">{{ selectedPost.title }}</span>
            </nav>

            <header class="title-banner">
              <h1>{{ selectedPost.title }}</h1>
              <div class="banner-meta">
                <span v-if="selectedPost.date" class="meta-item">
                  <span class="meta-label">更新时间</span>{{ selectedPost.date }}
                </span>
                <span class="meta-item">
                  <span class="meta-label">阅读时长</span>约 {{ selectedPost.readMinutes }} 分钟
                </span>
              </div>
              <p v-if="selectedPost.description" class="article-description">
                {{ selectedPost.description }}
              </p>
              <div v-if="selectedPost.tags.length" class="tag-list">
                <span v-for="tag in selectedPost.tags" :key="tag" class="tag"># {{ tag }}</span>
              </div>
            </header>

            <article ref="articleEl" class="markdown-body" v-html="renderedContent"></article>

            <nav v-if="neighbors" class="neighbor-nav" aria-label="相邻文章">
              <a
                v-if="neighbors.older"
                class="neighbor-link neighbor-prev"
                :href="`#/${encodeURIComponent(neighbors.older.slug)}`"
              >
                <span class="neighbor-label">← 上一篇</span>
                <span class="neighbor-title">{{ neighbors.older.title }}</span>
              </a>
              <span v-else class="neighbor-spacer"></span>
              <a
                v-if="neighbors.newer"
                class="neighbor-link neighbor-next"
                :href="`#/${encodeURIComponent(neighbors.newer.slug)}`"
              >
                <span class="neighbor-label">下一篇 →</span>
                <span class="neighbor-title">{{ neighbors.newer.title }}</span>
              </a>
              <span v-else class="neighbor-spacer"></span>
            </nav>

            <footer class="article-footer">
              <span>✦</span> 感谢阅读，欢迎交流
            </footer>
            </div>
          </div>

          <!-- Right: on-page TOC -->
          <aside v-if="tocHeadings.length" class="toc-sidebar" aria-label="本页内容">
            <div class="toc-card">
              <span class="toc-label">本页内容</span>
              <nav class="toc-nav">
                <a
                  v-for="heading in tocHeadings"
                  :key="heading.id"
                  class="toc-item"
                  :class="[
                    `toc-level-${heading.level}`,
                    { active: activeHeading === heading.id },
                  ]"
                  role="link"
                  tabindex="0"
                  @click.prevent="scrollToHeading(heading.id)"
                  @keydown.enter.prevent="scrollToHeading(heading.id)"
                >
                  <span class="toc-dot"></span>
                  <span class="toc-text">{{ heading.text }}</span>
                </a>
              </nav>
            </div>
          </aside>
        </div>
      </template>
    </main>

    <button
      class="back-top"
      :class="{ visible: showBackTop }"
      aria-label="返回顶部"
      @click="scrollToTop"
    >
      <span class="back-top-icon" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
          <path d="M8 13V3.5M8 3.5L3.5 8M8 3.5L12.5 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
      <span class="back-top-text">返回顶部</span>
    </button>
  </div>
</template>
