import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import hljsLlvm from 'highlight.js/lib/languages/llvm'

hljs.registerLanguage('llvm', hljsLlvm)

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function slugifyHeading(text) {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
  return base || 'heading'
}

/** 高亮代码；未知语言回退为转义后的纯文本。 */
export function highlightCode(code, lang) {
  const language = String(lang || '').trim().split(/\s+/u)[0].toLowerCase()
  if (language && hljs.getLanguage(language)) {
    try {
      return {
        html: hljs.highlight(code, { language }).value,
        className: `hljs lang-${language}`,
      }
    } catch {
      // 高亮失败时仍显示原始代码
    }
  }
  return { html: escapeHtml(code), className: 'hljs' }
}

/** 带语言标签和复制按钮的代码块，Markdown 围栏与 notebook 代码单元共用。 */
export function renderCodeBlock(code, lang = '', { prompt = '' } = {}) {
  const language = String(lang || '').trim().split(/\s+/u)[0].toLowerCase()
  const { html, className } = highlightCode(code, language)
  const label = language ? `<span class="code-lang">${escapeHtml(language)}</span>` : ''
  const title = prompt
    ? `<span class="code-title"><span class="notebook-prompt">${escapeHtml(prompt)}</span>${label}</span>`
    : label
  return `<div class="code-block"><div class="code-header">${title}<button type="button" class="copy-btn" data-code="${escapeHtml(code)}" aria-label="复制代码">复制</button></div><pre><code class="${className}">${html}</code></pre></div>`
}

/**
 * 每次渲染向 environment 写入标题清单：
 * tocHeadings: [{ id, text, level }]，headingIds: 用于跨单元格去重的 Map。
 */
export function createMarkdownEnvironment({ documentPath = '', resolveImage = null } = {}) {
  return {
    documentPath,
    resolveImage,
    tocHeadings: [],
    headingIds: new Map(),
  }
}

/** 取标题的纯文本用于目录，去掉加粗、代码、链接等 Markdown 标记。 */
function plainInlineText(token) {
  if (!token) return ''
  if (!Array.isArray(token.children) || token.children.length === 0) return token.content || ''
  return token.children
    .map((child) => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' '
      if (child.type === 'image') return child.content || ''
      return plainInlineText(child)
    })
    .join('')
}

export function createMarkdownRenderer({ html = false } = {}) {
  const markdown = new MarkdownIt({
    html,
    linkify: true,
    typographer: true,
  })

  markdown.renderer.rules.fence = (tokens, index) => {
    const token = tokens[index]
    return renderCodeBlock(token.content, token.info)
  }

  const defaultImageRenderer = markdown.renderer.rules.image
  markdown.renderer.rules.image = (tokens, index, options, environment, renderer) => {
    const token = tokens[index]
    const source = token.attrGet('src') || ''
    const resolved =
      typeof environment.resolveImage === 'function'
        ? environment.resolveImage(source, environment.documentPath)
        : source
    token.attrSet('src', resolved)
    token.attrSet('loading', 'lazy')
    token.attrSet('decoding', 'async')

    return defaultImageRenderer(tokens, index, options, environment, renderer)
  }

  markdown.renderer.rules.link_open = (tokens, index, options, environment, renderer) => {
    const token = tokens[index]
    const href = token.attrGet('href') || ''
    if (/^https?:\/\//iu.test(href)) {
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noopener noreferrer')
    }
    return renderer.renderToken(tokens, index, options)
  }

  markdown.renderer.rules.heading_open = (tokens, index, options, environment, renderer) => {
    const token = tokens[index]
    const level = Number(token.tag.slice(1))
    const inlineToken = tokens[index + 1]
    const text = plainInlineText(inlineToken).trim()

    if (!(environment.headingIds instanceof Map)) environment.headingIds = new Map()
    if (!Array.isArray(environment.tocHeadings)) environment.tocHeadings = []

    const prefix = environment.headingPrefix || ''
    const baseId = `${prefix}${slugifyHeading(text)}`
    const count = environment.headingIds.get(baseId) || 0
    environment.headingIds.set(baseId, count + 1)
    const id = count > 0 ? `${baseId}-${count}` : baseId
    token.attrSet('id', id)

    if (level >= 1 && level <= 3) {
      environment.tocHeadings.push({ id, text, level })
    }

    // 锚点不用 href="#id"：当前路由是 hash 路由，纯页内锚点会被当成路由跳转，改用 JS 滚动
    return `${renderer.renderToken(tokens, index, options)}<a class="header-anchor" data-heading-id="${escapeHtml(id)}" aria-label="跳转到此标题">#</a>`
  }

  // 表格包裹圆角外框，贴合 Ascend 文档表格样式
  markdown.renderer.rules.table_open = (tokens, index, options, environment, renderer) =>
    `<div class="table-wrap">${renderer.renderToken(tokens, index, options)}`

  markdown.renderer.rules.table_close = (tokens, index, options, environment, renderer) =>
    `${renderer.renderToken(tokens, index, options)}</div>`

  return markdown
}
