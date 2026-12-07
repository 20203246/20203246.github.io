<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import MarkdownIt from 'markdown-it'
import { parse as parseYaml } from 'yaml'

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

  const [relativePath, suffix = ''] = source.split(/(?=[?#])/u, 2)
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

    return {
      slug,
      path,
      title: data.title || slug.replace(/[-_]/gu, ' '),
      description: data.description || data.excerpt || firstParagraph || '',
      date: data.date || '',
      category: data.category || '随笔',
      tags: Array.isArray(data.tags) ? data.tags : [],
      cover: data.cover ? resolveImagePath(data.cover, path) : '',
      content,
    }
  })
  .sort((first, second) => String(second.date).localeCompare(String(first.date)))

const categories = ['全部文章', ...new Set(posts.map((post) => post.category))]
const selectedCategory = ref('全部文章')
const searchQuery = ref('')
const searchInput = ref(null)
const routeHash = ref(window.location.hash)
const currentSlug = computed(() => routeHash.value.match(/^#\/post\/([^/?#]+)/u)?.[1])
const selectedPost = computed(() => posts.find((post) => post.slug === currentSlug.value))
const filteredPosts = computed(() => {
  const query = searchQuery.value.trim().toLocaleLowerCase()

  return posts.filter((post) => {
    const matchesCategory =
      selectedCategory.value === '全部文章' || post.category === selectedCategory.value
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

const renderedContent = computed(() => {
  if (!selectedPost.value) return ''

  return markdown.render(selectedPost.value.content, {
    documentPath: selectedPost.value.path,
  })
})

function syncRoute() {
  routeHash.value = window.location.hash
}

function focusSearch(event) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !selectedPost.value) {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('hashchange', syncRoute)
  window.addEventListener('keydown', focusSearch)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', syncRoute)
  window.removeEventListener('keydown', focusSearch)
})
</script>

<template>
  <div class="site-shell">
    <aside class="sidebar">
      <a class="brand" href="#/" aria-label="回到博客首页">
        <span class="brand-mark">m</span>
        <span>慢慢写</span>
      </a>

      <div class="sidebar-intro">
        <p class="eyebrow">PERSONAL JOURNAL</p>
        <h1>把日子写成<br />喜欢的样子。</h1>
        <p class="intro-copy">关于设计、代码，还有那些值得记下来的日常。</p>
      </div>

      <nav class="category-nav" aria-label="文章分类">
        <span class="nav-label">浏览分类</span>
        <button
          v-for="category in categories"
          :key="category"
          class="category-link"
          :class="{ active: selectedCategory === category }"
          @click="selectedCategory = category"
        >
          <span>{{ category }}</span>
          <span class="category-count">
            {{ category === '全部文章' ? posts.length : posts.filter((post) => post.category === category).length }}
          </span>
        </button>
      </nav>

      <div class="sidebar-footer">
        <span class="status-dot"></span>
        <span>持续更新中</span>
        <span class="footer-divider">·</span>
        <span>{{ posts.length }} 篇文章</span>
      </div>
    </aside>

    <main class="main-content">
      <header class="topbar">
        <a v-if="selectedPost" class="back-link" href="#/">← <span>所有文章</span></a>
        <span v-else class="breadcrumb">个人博客 <span>/</span> 文章列表</span>

        <label v-if="!selectedPost" class="search-box">
          <span class="search-icon" aria-hidden="true">⌕</span>
          <input
            ref="searchInput"
            v-model="searchQuery"
            type="search"
            placeholder="搜索文章…"
            aria-label="搜索文章"
          />
          <kbd>⌘ K</kbd>
        </label>
      </header>

      <section v-if="selectedPost" class="article-view">
        <div class="article-heading">
          <div class="article-meta">
            <span class="article-category">{{ selectedPost.category }}</span>
            <span v-if="selectedPost.date" class="meta-separator">·</span>
            <time v-if="selectedPost.date">{{ selectedPost.date }}</time>
          </div>
          <h2>{{ selectedPost.title }}</h2>
          <p v-if="selectedPost.description" class="article-description">
            {{ selectedPost.description }}
          </p>
          <div v-if="selectedPost.tags.length" class="tag-list">
            <span v-for="tag in selectedPost.tags" :key="tag" class="tag"># {{ tag }}</span>
          </div>
        </div>

        <img
          v-if="selectedPost.cover"
          class="article-cover"
          :src="selectedPost.cover"
          :alt="selectedPost.title"
        />
        <article class="markdown-body" v-html="renderedContent"></article>
        <div class="article-end"><span>✳</span> 感谢阅读</div>
      </section>

      <section v-else class="home-view">
        <div class="page-heading">
          <div>
            <p class="eyebrow">NOTES & STORIES</p>
            <h2>最近写了些什么<span class="heading-period">.</span></h2>
            <p class="page-description">一些关于生活、创作与技术的小小记录。</p>
          </div>
          <span class="article-total"><strong>{{ filteredPosts.length }}</strong> 篇文章</span>
        </div>

        <div v-if="filteredPosts.length" class="post-grid">
          <a
            v-for="(post, index) in filteredPosts"
            :key="post.slug"
            class="post-card"
            :class="{ 'post-card-featured': index === 0 && selectedCategory === '全部文章' && !searchQuery }"
            :href="`#/post/${encodeURIComponent(post.slug)}`"
          >
            <div v-if="post.cover" class="post-cover">
              <img :src="post.cover" :alt="post.title" loading="lazy" />
              <span v-if="index === 0 && selectedCategory === '全部文章' && !searchQuery" class="featured-label">
                最新文章
              </span>
            </div>
            <div v-else class="post-cover post-cover-placeholder">
              <span class="placeholder-mark">✳</span>
              <span class="placeholder-category">{{ post.category }}</span>
            </div>
            <div class="post-card-body">
              <div class="post-meta">
                <span>{{ post.category }}</span>
                <span v-if="post.date" class="meta-separator">·</span>
                <time v-if="post.date">{{ post.date }}</time>
              </div>
              <h3>{{ post.title }}</h3>
              <p>{{ post.description }}</p>
              <div class="post-card-footer">
                <span>{{ post.tags.slice(0, 2).map((tag) => `#${tag}`).join('　') }}</span>
                <span class="read-more">阅读文章 <span aria-hidden="true">↗</span></span>
              </div>
            </div>
          </a>
        </div>

        <div v-else class="empty-state">
          <span class="empty-mark">⌕</span>
          <h3>没有找到文章</h3>
          <p>试试其他关键词或分类吧。</p>
          <button @click="searchQuery = ''; selectedCategory = '全部文章'">查看所有文章</button>
        </div>

        <footer class="page-footer">
          <span>写下所见，也写下所想。</span>
          <span>© 2026 慢慢写</span>
        </footer>
      </section>
    </main>
  </div>
</template>
