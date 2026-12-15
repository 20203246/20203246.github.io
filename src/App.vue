<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import hljsLlvm from 'highlight.js/lib/languages/llvm'
import { parse as parseYaml } from 'yaml'
import MouseTrailBackground from './MouseTrailBackground.vue'

hljs.registerLanguage('llvm', hljsLlvm)

const markdownFiles = import.meta.glob('/doc/**/*.md', {
  eager: true,
  query: '?raw',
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

const posts = Object.entries(markdownFiles)
  .map(([path, rawContent]) => {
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
      title: data.title || slug.replace(/[-_]/gu, ' '),
      description: data.description || data.excerpt || firstParagraph || '',
      date: data.date || '',
      category: dirs.length ? dirs.join('/') : '无分类',
      tags: Array.isArray(data.tags) ? data.tags : [],
      content,
      readMinutes: Math.max(1, Math.round(content.replace(/\s/gu, '').length / 400)),
    }
  })
  .sort((first, second) => String(second.date).localeCompare(String(first.date)))

const categories = ['全部', ...new Set(posts.map((post) => post.category))]
const selectedCategory = ref('全部')
const searchQuery = ref('')
const searchInput = ref(null)
const routeHash = ref(window.location.hash)
const currentSlug = computed(() => {
  const match = routeHash.value.match(/^#\/post\/([^/?#]+)/u)
  return match ? decodeURIComponent(match[1]) : undefined
})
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

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
})

/* 代码块高亮 + 复制按钮 */
function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

markdown.renderer.rules.fence = (tokens, index) => {
  const token = tokens[index]
  const code = token.content
  const lang = token.info.trim().split(/\s+/)[0] || ''
  let highlighted = ''
  let langClass = ''

  if (lang && hljs.getLanguage(lang)) {
    try {
      highlighted = hljs.highlight(code, { language: lang }).value
      langClass = ` lang-${lang}`
    } catch {
      highlighted = escapeHtml(code)
    }
  } else {
    highlighted = escapeHtml(code)
  }

  const langLabel = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : ''
  return `<div class="code-block"><div class="code-header">${langLabel}<button class="copy-btn" data-code="${escapeHtml(code)}" aria-label="复制代码">复制</button></div><pre><code class="hljs${langClass}">${highlighted}</code></pre></div>`
}

/* 复制按钮事件委托 */
function setupCopyButtons() {
  nextTick(() => {
    const article = articleEl.value
    if (!article) return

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

const defaultImageRenderer = markdown.renderer.rules.image
markdown.renderer.rules.image = (tokens, index, options, environment, renderer) => {
  const token = tokens[index]
  token.attrSet('src', resolveImagePath(token.attrGet('src'), environment.documentPath))
  token.attrSet('loading', 'lazy')
  token.attrSet('decoding', 'async')

  return defaultImageRenderer(tokens, index, options, environment, renderer)
}

const defaultLinkRenderer = markdown.renderer.rules.link_open
markdown.renderer.rules.link_open = (tokens, index, options, environment, renderer) => {
  const token = tokens[index]
  const href = token.attrGet('href') || ''

  if (/^https?:\/\//iu.test(href)) {
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noopener noreferrer')
  }

  return defaultLinkRenderer(tokens, index, options, environment, renderer)
}

/* ===== TOC generation: inject heading ids during render ===== */
const tocHeadings = ref([])
const activeHeading = ref('')
const articleEl = ref(null)
let headingObserver = null

function slugifyHeading(text) {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
  return base || 'heading'
}

// heading_open doesn't exist in markdown-it rules by default,
// so we register a custom renderer that handles it fully.
let _tocHeadings = []
let _headingIndex = new Map()

markdown.renderer.rules.heading_open = (tokens, index) => {
  const token = tokens[index]
  const level = Number(token.tag.slice(1))

  if (level >= 1 && level <= 3) {
    const inlineToken = tokens[index + 1]
    const text = inlineToken?.content || ''
    let id = slugifyHeading(text)

    const count = _headingIndex.get(id) || 0
    _headingIndex.set(id, count + 1)
    if (count > 0) id = `${id}-${count}`

    token.attrSet('id', id)
    _tocHeadings.push({ id, text, level })
  }

  // Generate heading HTML manually (no default renderer to delegate to)
  const tag = token.tag
  const attrs = token.attrs ? ' ' + token.attrs.map(([k, v]) => `${k}="${v}"`).join(' ') : ''
  return `<${tag}${attrs}>`
}

const renderedContent = computed(() => {
  if (!selectedPost.value) return ''

  _tocHeadings = []
  _headingIndex = new Map()

  const html = markdown.render(selectedPost.value.content, {
    documentPath: selectedPost.value.path,
  })

  tocHeadings.value = _tocHeadings
  activeHeading.value = _tocHeadings[0]?.id || ''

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
    nextTick(() => { setupHeadingObserver(); setupCopyButtons() })
  } else {
    headingObserver?.disconnect()
  }
})

watch(renderedContent, () => {
  if (selectedPost.value) {
    nextTick(() => { setupHeadingObserver(); setupCopyButtons() })
  }
})

function syncRoute() {
  routeHash.value = window.location.hash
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
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !selectedPost.value) {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('hashchange', syncRoute)
  window.addEventListener('keydown', focusSearch)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
  if (selectedPost.value) {
    nextTick(() => { setupHeadingObserver(); setupCopyButtons() })
  }
})

onUnmounted(() => {
  window.removeEventListener('hashchange', syncRoute)
  window.removeEventListener('keydown', focusSearch)
  window.removeEventListener('scroll', onScroll)
  headingObserver?.disconnect()
})
</script>

<template>
  <MouseTrailBackground />

  <div class="read-progress" :class="{ visible: scrollProgress > 0 && scrollProgress < 100 }">
    <span :style="{ width: `${scrollProgress}%` }"></span>
  </div>

  <div class="site-shell">
    <!-- Top Navigation -->
    <nav class="topnav">
      <div class="nav-left">
        <a class="brand" href="#/" aria-label="回到首页">
          <span class="brand-mark">学</span>
          <span>学习笔记</span>
        </a>
        <div class="nav-links">
          <button
            v-for="category in categories"
            :key="category"
            class="nav-link"
            :class="{ active: selectedCategory === category }"
            @click="selectCategory(category)"
          >
            {{ category }}
          </button>
        </div>
      </div>
      <div class="nav-right">
        <label class="search-box">
          <span class="search-icon" aria-hidden="true">⌕</span>
          <input
            ref="searchInput"
            v-model="searchQuery"
            type="search"
            placeholder="搜索文章…"
            aria-label="搜索"
          />
          <kbd>⌘K</kbd>
        </label>
      </div>
    </nav>

    <!-- Main Content -->
    <main class="main-content">
      <!-- Article List View -->
      <template v-if="!selectedPost">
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
            :href="`#/post/${encodeURIComponent(post.slug)}`"
          >
            <div class="post-item-body">
              <div class="post-item-header">
                <span class="post-category">{{ post.category }}</span>
                <span v-if="post.date" class="post-date">{{ post.date }}</span>
              </div>
              <h3>{{ post.title }}</h3>
              <p>{{ post.description }}</p>
              <div class="post-item-footer">
                <div class="post-tags">
                  <span v-for="tag in post.tags.slice(0, 3)" :key="tag" class="post-tag">#{{ tag }}</span>
                </div>
                <span class="read-more">阅读全文 →</span>
              </div>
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
      </template>

      <!-- Article Detail View -->
      <template v-else>
        <div class="article-layout">
          <!-- Left: TOC sidebar -->
          <aside v-if="tocHeadings.length" class="toc-sidebar">
            <div class="toc-inner">
              <span class="toc-label">目录</span>
              <nav class="toc-nav">
                <a
                  v-for="heading in tocHeadings"
                  :key="heading.id"
                  class="toc-item"
                  :class="[
                    `toc-level-${heading.level}`,
                    { active: activeHeading === heading.id },
                  ]"
                  :href="`#${heading.id}`"
                  @click.prevent="scrollToHeading(heading.id)"
                >
                  <span class="toc-dot"></span>
                  <span class="toc-text">{{ heading.text }}</span>
                </a>
              </nav>
            </div>
          </aside>

          <!-- Right: Article content -->
          <div class="article-view">
            <a class="back-link" href="#/">返回列表</a>

            <header class="article-header">
              <div class="article-meta">
                <span class="article-category">{{ selectedPost.category }}</span>
                <time v-if="selectedPost.date">{{ selectedPost.date }}</time>
                <span class="read-time">约 {{ selectedPost.readMinutes }} 分钟</span>
              </div>
              <h1>{{ selectedPost.title }}</h1>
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
                :href="`#/post/${encodeURIComponent(neighbors.older.slug)}`"
              >
                <span class="neighbor-label">← 上一篇</span>
                <span class="neighbor-title">{{ neighbors.older.title }}</span>
              </a>
              <span v-else class="neighbor-spacer"></span>
              <a
                v-if="neighbors.newer"
                class="neighbor-link neighbor-next"
                :href="`#/post/${encodeURIComponent(neighbors.newer.slug)}`"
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
      </template>
    </main>

    <button
      class="back-top"
      :class="{ visible: showBackTop }"
      aria-label="回到顶部"
      @click="scrollToTop"
    >
      ↑
    </button>
  </div>
</template>