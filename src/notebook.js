import DOMPurify from 'dompurify'
import MarkdownIt from 'markdown-it'
import { createMarkdownEnvironment, createMarkdownRenderer, renderCodeBlock } from './markdown.js'

export const MAX_NOTEBOOK_BYTES = 8 * 1024 * 1024

export class NotebookFormatError extends Error {
  constructor(message) {
    super(message)
    this.name = 'NotebookFormatError'
  }
}

const sourceText = (value) => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((part) => (typeof part === 'string' ? part : '')).join('')
  return ''
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 标题取 Notebook 文件名（去掉 .ipynb），不使用单元格里的标题或元数据。 */
export function notebookTitleFromPath(path) {
  const basename = String(path || '').split('/').pop() || ''
  // 保留中文、空格和连字符等文件名内容，仅移除 Notebook 扩展名。
  return basename.replace(/\.ipynb$/iu, '') || basename
}

// 按 kernelspec / language_info 的语言名推断 hljs 的高亮语言。
const HIGHLIGHT_ALIASES = {
  python3: 'python',
  ipython: 'python',
  py: 'python',
  'c++': 'cpp',
  cxx: 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  shell: 'bash',
  sh: 'bash',
  zsh: 'bash',
  text: 'plaintext',
}

export function normaliseLanguage(language) {
  const normalised = String(language || '').trim().toLowerCase()
  return HIGHLIGHT_ALIASES[normalised] || normalised || 'python'
}

// HTML / SVG 输出都来自 Notebook 内容，默认按不可信输入处理：移除脚本、内联事件、样式与嵌入框架。
const HTML_FORBIDDEN_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'textarea',
]

const HTML_FORBIDDEN_ATTRS = ['style', 'srcdoc', 'formaction']
const SVG_FORBIDDEN_TAGS = [
  'script',
  'style',
  'foreignObject',
  'iframe',
  'object',
  'embed',
  'link',
  'a',
  'image',
  'use',
  'animate',
  'animateMotion',
  'animateTransform',
  'set',
  'discard',
]
const SVG_FORBIDDEN_ATTRS = ['style', 'href', 'xlink:href']

/** 净化 Notebook 中的原始 HTML / SVG，同时保留 Markdown 生成的链接、图片与标题锚点。 */
export function sanitizeNotebookHtml(dirty, { svg = false, allowCopyButton = false } = {}) {
  const forbiddenTags = svg
    ? SVG_FORBIDDEN_TAGS
    : allowCopyButton
      ? HTML_FORBIDDEN_TAGS.filter((tag) => tag !== 'button')
      : HTML_FORBIDDEN_TAGS
  return DOMPurify.sanitize(String(dirty ?? ''), {
    USE_PROFILES: svg ? { svg: true, svgFilters: true } : { html: true },
    // 外链由 Markdown 渲染器加上 target="_blank"；DOMPurify 默认会抹掉它，需显式保留。
    ADD_ATTR: svg ? [] : ['target'],
    FORBID_TAGS: forbiddenTags,
    FORBID_ATTR: svg ? SVG_FORBIDDEN_ATTRS : HTML_FORBIDDEN_ATTRS,
  })
}

const summaryParser = new MarkdownIt({ html: false, linkify: false, typographer: false })

function inlinePlainText(token) {
  if (!token) return ''
  if (!token.children) return token.content || ''
  return token.children
    .map((child) => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' '
      if (child.type === 'image') return inlinePlainText(child)
      return ''
    })
    .join('')
}

/** 从首个 Markdown 普通段落提取简介，不把标题、代码或 HTML 当简介。 */
export function notebookDescription(cells) {
  for (const cell of cells) {
    if (cell.cell_type !== 'markdown') continue
    const tokens = summaryParser.parse(cell.source, {})
    for (let index = 0; index < tokens.length; index += 1) {
      if (tokens[index].type !== 'paragraph_open') continue
      const text = inlinePlainText(tokens[index + 1]).replace(/\s+/gu, ' ').trim()
      if (text) return text
    }
  }
  return ''
}

function countReadableCharacters(cells) {
  let length = 0
  for (const cell of cells) {
    length += cell.source.replace(/\s/gu, '').length
    if (cell.cell_type !== 'code' || !Array.isArray(cell.outputs)) continue
    for (const output of cell.outputs) {
      if (output.output_type === 'stream') length += sourceText(output.text).replace(/\s/gu, '').length
      else if (output.output_type === 'error') length += sourceText(output.traceback).length
      else if (isRecord(output.data)) length += sourceText(output.data['text/plain']).length
    }
  }
  return length
}

function parseAttachments(raw) {
  if (!isRecord(raw)) return {}
  const attachments = {}
  for (const [name, bundle] of Object.entries(raw)) {
    if (!isRecord(bundle)) continue
    const image = Object.entries(bundle).find(
      ([mime, data]) => /^image\/(?:png|jpeg|gif|webp)$/u.test(mime) && typeof data === 'string'
    )
    if (image) attachments[name] = { mime: image[0], data: image[1] }
  }
  return attachments
}

/**
 * 解析 nbformat 4 的 .ipynb JSON。解析错误抛出 NotebookFormatError，由页面显示为文章内错误提示。
 * 单元格与输出内容只作为数据保存，不执行其中任何代码。
 */
export function parseNotebook(rawContent, notebookPath = '') {
  if (typeof rawContent !== 'string') throw new NotebookFormatError('Notebook 文件内容不是文本。')
  if (new TextEncoder().encode(rawContent).length > MAX_NOTEBOOK_BYTES) {
    throw new NotebookFormatError(`Notebook 文件超过 ${MAX_NOTEBOOK_BYTES / 1024 / 1024} MB，暂不支持解析。`)
  }

  let raw
  try {
    raw = JSON.parse(rawContent)
  } catch {
    throw new NotebookFormatError('Notebook 不是有效的 JSON 文件，请检查文件是否完整。')
  }

  if (!isRecord(raw) || !Array.isArray(raw.cells)) {
    throw new NotebookFormatError('Notebook 缺少 cells 数组，无法读取内容。')
  }
  if (Number(raw.nbformat) !== 4) {
    throw new NotebookFormatError('仅支持 nbformat 4 的 Notebook，请先用 Jupyter 升级文件格式。')
  }

  const metadata = isRecord(raw.metadata) ? raw.metadata : {}
  const languageInfo = isRecord(metadata.language_info) ? metadata.language_info : {}
  const kernelspec = isRecord(metadata.kernelspec) ? metadata.kernelspec : {}
  const language = normaliseLanguage(languageInfo.name || kernelspec.language || 'python')

  const cells = raw.cells.map((cell, index) => {
    if (!isRecord(cell)) {
      return { cell_type: 'unknown', source: '', outputs: [], error: `第 ${index + 1} 个单元格式无效。` }
    }
    const cellType = ['markdown', 'code', 'raw'].includes(cell.cell_type) ? cell.cell_type : 'unknown'
    const parsedCell = {
      cell_type: cellType,
      source: sourceText(cell.source),
      outputs: [],
      execution_count: Number.isInteger(cell.execution_count) ? cell.execution_count : null,
    }
    if (cellType === 'unknown') {
      parsedCell.error = `不支持第 ${index + 1} 个单元的类型（${String(cell.cell_type || '未知')}），已跳过该单元。`
    }
    if (cellType === 'code') {
      parsedCell.outputs = Array.isArray(cell.outputs) ? cell.outputs.filter(isRecord) : []
    }
    if (cellType === 'markdown') parsedCell.attachments = parseAttachments(cell.attachments)
    return parsedCell
  })

  return {
    path: notebookPath,
    title: notebookTitleFromPath(notebookPath),
    language,
    cells,
    description: notebookDescription(cells),
    readMinutes: Math.max(1, Math.round(countReadableCharacters(cells) / 400)),
  }
}

/* ===== ANSI 终端颜色（traceback 等输出） ===== */

const ANSI_FG = {
  30: '#24292f',
  31: '#cf222e',
  32: '#116329',
  33: '#9a6700',
  34: '#0550ae',
  35: '#8250df',
  36: '#0e7490',
  37: '#6e7781',
  90: '#57606a',
  91: '#a40e26',
  92: '#1a7f37',
  93: '#7d4e00',
  94: '#0969da',
  95: '#6639ba',
  96: '#0b7490',
  97: '#24292f',
}

const ANSI_BG = {
  40: '#24292f',
  41: '#ffebe9',
  42: '#dafbe1',
  43: '#fff8c5',
  44: '#ddf4ff',
  45: '#fbefff',
  46: '#ddf4ff',
  47: '#f6f8fa',
  100: '#57606a',
  101: '#ffcecb',
  102: '#aceebb',
  103: '#fae17d',
  104: '#b6e3ff',
  105: '#ecd8ff',
  106: '#b6e3ff',
  107: '#f6f8fa',
}

function xtermColor(index) {
  if (!Number.isInteger(index) || index < 0 || index > 255) return null
  if (index < 8) return ANSI_FG[30 + index]
  if (index < 16) return ANSI_FG[90 + index - 8]
  if (index >= 232) {
    const level = 8 + (index - 232) * 10
    return `rgb(${level}, ${level}, ${level})`
  }
  const value = index - 16
  const steps = [0, 95, 135, 175, 215, 255]
  const r = steps[Math.floor(value / 36)]
  const g = steps[Math.floor((value % 36) / 6)]
  const b = steps[value % 6]
  return `rgb(${r}, ${g}, ${b})`
}

function rgbColor(r, g, b) {
  if (![r, g, b].every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) return null
  return `rgb(${r}, ${g}, ${b})`
}

function applySgr(parameters, state) {
  const codes = (parameters || '0').split(';').map((part) => (part === '' ? 0 : Number(part)))
  for (let index = 0; index < codes.length; index += 1) {
    const code = codes[index]
    if (!Number.isFinite(code)) continue
    if (code === 0) Object.assign(state, { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false })
    else if (code === 1) state.bold = true
    else if (code === 2) state.dim = true
    else if (code === 3) state.italic = true
    else if (code === 4) state.underline = true
    else if (code === 7) {
      const previous = state.fg
      state.fg = state.bg || '#24292f'
      state.bg = previous || '#f6f8fa'
    } else if (code === 22) Object.assign(state, { bold: false, dim: false })
    else if (code === 23) state.italic = false
    else if (code === 24) state.underline = false
    else if (code === 27) {
      const previous = state.fg
      state.fg = state.bg
      state.bg = previous === state.fg ? null : previous
    } else if (ANSI_FG[code]) state.fg = ANSI_FG[code]
    else if (code === 39) state.fg = null
    else if (ANSI_BG[code]) state.bg = ANSI_BG[code]
    else if (code === 49) state.bg = null
    else if (code === 38 || code === 48) {
      const isForeground = code === 38
      const mode = codes[index + 1]
      if (mode === 5) {
        const color = xtermColor(codes[index + 2])
        if (color) state[isForeground ? 'fg' : 'bg'] = color
        index += 2
      } else if (mode === 2) {
        const color = rgbColor(codes[index + 2], codes[index + 3], codes[index + 4])
        if (color) state[isForeground ? 'fg' : 'bg'] = color
        index += 4
      }
    }
  }
}

/** 将带 SGR 转义序列的终端文本拆成带样式的片段；其他转义序列会被移除。 */
export function tokenizeAnsi(text) {
  const source = String(text ?? '')
  const segments = []
  const state = { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false }
  const pattern = /\x1b\[([0-?]*)([ -/]*)([@-~])/g
  let cursor = 0
  let match

  const append = (chunk) => {
    if (chunk) segments.push({ text: chunk, ...state })
  }

  while ((match = pattern.exec(source))) {
    append(source.slice(cursor, match.index))
    cursor = pattern.lastIndex
    if (match[3] === 'm' && !match[2]) applySgr(match[1], state)
  }
  append(source.slice(cursor))
  return segments
}

function appendAnsiText(parent, text) {
  const doc = parent.ownerDocument
  for (const segment of tokenizeAnsi(text)) {
    if (!segment.fg && !segment.bg && !segment.bold && !segment.dim && !segment.italic && !segment.underline) {
      parent.append(doc.createTextNode(segment.text))
      continue
    }
    const span = doc.createElement('span')
    span.textContent = segment.text
    if (segment.fg) span.style.color = segment.fg
    if (segment.bg) span.style.backgroundColor = segment.bg
    if (segment.bold) span.style.fontWeight = '600'
    if (segment.dim) span.style.opacity = '0.7'
    if (segment.italic) span.style.fontStyle = 'italic'
    if (segment.underline) span.style.textDecoration = 'underline'
    parent.append(span)
  }
}

/* ===== 结果渲染 ===== */

const IMAGE_OUTPUTS = [
  ['image/png', 'image/png'],
  ['image/jpeg', 'image/jpeg'],
  ['image/gif', 'image/gif'],
  ['image/webp', 'image/webp'],
]

function stripSingleTrailingNewline(text) {
  return String(text ?? '').replace(/\r?\n$/u, '')
}

function appendTextBlock(doc, parent, text, className) {
  const pre = doc.createElement('pre')
  pre.className = className
  appendAnsiText(pre, stripSingleTrailingNewline(text))
  parent.append(pre)
}

function appendSanitized(doc, output, html, className) {
  const clean = sanitizeNotebookHtml(html)
  if (!clean) return false
  const block = doc.createElement('div')
  block.className = className
  block.innerHTML = clean
  output.append(block)
  return true
}

function appendTextOutput(doc, output, data, context) {
  if (typeof data['text/html'] === 'string' || Array.isArray(data['text/html'])) {
    if (appendSanitized(doc, output, sourceText(data['text/html']), 'notebook-output-html')) return true
  }

  const svg = data['image/svg+xml']
  if (typeof svg === 'string' || Array.isArray(svg)) {
    const clean = sanitizeNotebookHtml(sourceText(svg), { svg: true })
    if (clean) {
      const block = doc.createElement('div')
      block.className = 'notebook-output-svg'
      block.innerHTML = clean
      output.append(block)
      return true
    }
  }

  for (const [mime] of IMAGE_OUTPUTS) {
    const value = data[mime]
    if (typeof value !== 'string' && !Array.isArray(value)) continue
    const base64 = sourceText(value).replace(/\s+/gu, '')
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)) continue
    const img = doc.createElement('img')
    img.className = 'notebook-output-image'
    img.src = `data:${mime};base64,${base64}`
    img.alt = 'Notebook 输出的图片'
    img.loading = 'lazy'
    img.decoding = 'async'
    output.append(img)
    return true
  }

  const markdown = data['text/markdown']
  if (typeof markdown === 'string' || Array.isArray(markdown)) {
    const html = context.renderMarkdown(sourceText(markdown))
    if (appendSanitized(doc, output, html, 'notebook-output-html notebook-output-markdown')) return true
  }

  const json = data['application/json']
  if (typeof json === 'string' || (json && typeof json === 'object')) {
    let text
    try {
      text = typeof json === 'string' ? JSON.stringify(JSON.parse(json), null, 2) : JSON.stringify(json, null, 2)
    } catch {
      text = String(json)
    }
    if (text) {
      appendTextBlock(doc, output, text, 'notebook-output-pre notebook-output-pre--json')
      return true
    }
  }

  if (typeof data['text/plain'] === 'string' || Array.isArray(data['text/plain'])) {
    appendTextBlock(doc, output, sourceText(data['text/plain']), 'notebook-output-pre')
    return true
  }

  for (const mime of ['text/latex', 'text/csv', 'text/tab-separated-values', 'text/plain']) {
    if (typeof data[mime] === 'string' || Array.isArray(data[mime])) {
      appendTextBlock(doc, output, sourceText(data[mime]), 'notebook-output-pre')
      return true
    }
  }

  return false
}

function renderOutput(doc, rawOutput, context) {
  if (!isRecord(rawOutput)) return null

  const row = doc.createElement('div')
  row.className = 'notebook-output-row'
  row.dataset.outputType = String(rawOutput.output_type || '')

  const label = doc.createElement('div')
  label.className = 'notebook-output-prompt'
  label.setAttribute('aria-hidden', 'true')
  const body = doc.createElement('div')
  body.className = 'notebook-output-body'
  row.append(label, body)

  if (rawOutput.output_type === 'stream') {
    const text = sourceText(rawOutput.text)
    if (!text) return null
    const pre = doc.createElement('pre')
    pre.className = `notebook-output-pre notebook-stream notebook-stream--${rawOutput.name === 'stderr' ? 'stderr' : 'stdout'}`
    appendAnsiText(pre, stripSingleTrailingNewline(text))
    body.append(pre)
    return row
  }

  if (rawOutput.output_type === 'error') {
    const traceback = sourceText(rawOutput.traceback)
    const text = traceback || `${String(rawOutput.ename || 'Error')}: ${String(rawOutput.evalue || '')}`.trim()
    label.textContent = 'Error'
    const pre = doc.createElement('pre')
    pre.className = 'notebook-output-pre notebook-output-error'
    appendAnsiText(pre, stripSingleTrailingNewline(text))
    body.append(pre)
    return row
  }

  if (rawOutput.output_type === 'execute_result' || rawOutput.output_type === 'display_data') {
    const data = rawOutput.data
    if (!isRecord(data) || Object.keys(data).length === 0) return null

    if (rawOutput.output_type === 'execute_result' && Number.isInteger(rawOutput.execution_count)) {
      label.textContent = `Out [${rawOutput.execution_count}]:`
    }

    const rendered = appendTextOutput(doc, body, data, context)
    if (rendered) return row

    const mimeTypes = Object.keys(data)
    const onlyWidget = mimeTypes.some((mime) => mime.startsWith('application/vnd.jupyter.widget'))
    const note = doc.createElement('div')
    note.className = 'notebook-output-note'
    note.textContent = onlyWidget
      ? '交互式 Widget 输出暂不支持静态展示。'
      : `暂不支持显示该输出类型：${mimeTypes.join('、')}`
    body.append(note)
    return row
  }

  // update_display_data / clear_output 等属于实时执行状态或无效输出，不适用于静态阅读视图。
  return null
}

function renderCodeCell(doc, cell, context) {
  const prompt = doc.createElement('div')
  prompt.className = 'notebook-prompt notebook-prompt--in'
  prompt.setAttribute('aria-hidden', 'true')
  prompt.textContent = `In [${cell.execution_count ?? ' '}]:`

  const body = doc.createElement('div')
  body.className = 'notebook-cell-body'

  const codeBlock = doc.createElement('div')
  codeBlock.innerHTML = renderCodeBlock(cell.source, context.language)
  body.append(codeBlock.firstElementChild)

  const outputs = cell.outputs.map((output) => renderOutput(doc, output, context)).filter(Boolean)
  if (outputs.length) {
    const outputWrap = doc.createElement('div')
    outputWrap.className = 'notebook-outputs-wrap'

    const outputList = doc.createElement('div')
    outputList.className = 'notebook-outputs'
    // 限高、滚轮与触控滚动由 CSS 完成；键盘可聚焦性只在内容实际超出时由 updateNotebookOutputOverflow 开启。
    outputList.setAttribute('role', 'region')
    outputList.setAttribute('aria-label', '单元格输出')
    outputList.append(...outputs)

    const hint = doc.createElement('div')
    hint.className = 'notebook-outputs-hint'
    hint.setAttribute('aria-hidden', 'true')
    hint.textContent = '上下滚动查看全部输出'

    outputWrap.append(outputList, hint)
    body.append(outputWrap)
  }

  return [prompt, body]
}

/** 输出内容超出限高时，才显示滚动提示（在输出 DOM 插入页面后调用）。 */
export function updateNotebookOutputOverflow(region) {
  const wrapper = region?.closest('.notebook-outputs-wrap')
  if (!wrapper || !region.isConnected) return
  const overflowing = region.scrollHeight > region.clientHeight + 1
  wrapper.classList.toggle('is-scrollable', overflowing)
  // 只有可滚动的输出区进入 Tab 序列，键盘用户可用上下方向键滚动。
  region.setAttribute('aria-label', overflowing ? '单元格输出（可上下滚动）' : '单元格输出')
  if (overflowing) {
    region.setAttribute('tabindex', '0')
  } else {
    region.removeAttribute('tabindex')
  }
}

/**
 * 把解析后的 Notebook 渲染为 HTML（纯前端、不执行代码）。
 * 返回值中的 tocHeadings 可直接并入文章右侧目录；标题 id 跨 Markdown 单元保持唯一。
 */
export function renderNotebook(notebook, { document: doc = globalThis.document, resolveImage = null } = {}) {
  if (!doc) throw new Error('renderNotebook 需要在浏览器环境中运行。')

  const root = doc.createElement('div')
  root.className = 'notebook'
  root.setAttribute('aria-label', 'Jupyter Notebook 内容')

  if (notebook.error) {
    const errorBox = doc.createElement('div')
    errorBox.className = 'notebook-error'
    errorBox.setAttribute('role', 'alert')
    errorBox.textContent = `Notebook 读取失败：${notebook.error}`
    root.append(errorBox)
    return { html: root.outerHTML, tocHeadings: [] }
  }

  const markdown = createMarkdownRenderer({ html: true })
  const headingIds = new Map()
  const tocHeadings = []
  const resolveNotebookImage = (source, documentPath) => {
    if (source.startsWith('attachment:')) return source
    return typeof resolveImage === 'function' ? resolveImage(source, documentPath) : source
  }

  const renderMarkdownCell = (source, { attachments = {}, collectToc = false, headingPrefix = '' } = {}) => {
    const environment = createMarkdownEnvironment({
      documentPath: notebook.path,
      resolveImage: (src) => {
        if (!src.startsWith('attachment:')) return resolveNotebookImage(src, notebook.path)
        let name = src.slice('attachment:'.length)
        try {
          name = decodeURIComponent(name)
        } catch {
          // 保持原键名
        }
        const attached = attachments[name]
        return attached ? `data:${attached.mime};base64,${attached.data}` : src
      },
    })
    environment.headingIds = headingIds
    environment.headingPrefix = headingPrefix
    environment.tocHeadings = collectToc ? tocHeadings : []
    return markdown.render(source, environment)
  }

  const context = {
    language: notebook.language,
    renderMarkdown: (source) => renderMarkdownCell(source, { collectToc: false, headingPrefix: 'nb-out-' }),
  }

  notebook.cells.forEach((cell) => {
    const cellElement = doc.createElement('div')
    cellElement.className = `notebook-cell notebook-cell--${cell.cell_type}`
    cellElement.dataset.cellType = cell.cell_type

    if (cell.error) {
      const errorBox = doc.createElement('div')
      errorBox.className = 'notebook-error notebook-error--cell'
      errorBox.setAttribute('role', 'note')
      errorBox.textContent = cell.error
      cellElement.append(errorBox)
      root.append(cellElement)
      return
    }

    if (cell.cell_type === 'markdown') {
      const gutter = doc.createElement('div')
      gutter.className = 'notebook-prompt'
      gutter.setAttribute('aria-hidden', 'true')
      const body = doc.createElement('div')
      body.className = 'notebook-cell-body notebook-markdown'
      const html = renderMarkdownCell(cell.source, {
        attachments: cell.attachments,
        collectToc: true,
      })
      // 允许 Markdown 渲染器自己生成的代码复制按钮；原始 HTML 中的脚本、事件和表单仍全部移除。
      body.innerHTML = sanitizeNotebookHtml(html, { allowCopyButton: true })
      cellElement.append(gutter, body)
    } else if (cell.cell_type === 'code') {
      cellElement.append(...renderCodeCell(doc, cell, context))
    } else if (cell.cell_type === 'raw') {
      const gutter = doc.createElement('div')
      gutter.className = 'notebook-prompt notebook-prompt--raw'
      gutter.setAttribute('aria-hidden', 'true')
      gutter.textContent = 'Raw:'
      const body = doc.createElement('div')
      body.className = 'notebook-cell-body'
      const pre = doc.createElement('pre')
      pre.className = 'notebook-raw'
      pre.textContent = cell.source
      body.append(pre)
      cellElement.append(gutter, body)
    }
    root.append(cellElement)
  })

  return { html: root.outerHTML, tocHeadings }
}
