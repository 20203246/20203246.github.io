import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readNotebookCreatedDate } from './build/notebook-meta.js'

const NOTEBOOK_META_QUERY = 'notebook-meta'

/**
 * 让 Notebook 可以在浏览器读取构建时的文件元数据。
 * `import.meta.glob('/doc/**\/*.ipynb', { query: '?notebook-meta' })`
 * 每一项由这个插件返回 `{ createdAt }`，内容与源码一起打包。
 */
function notebookMetaPlugin() {
  let root = process.cwd()

  return {
    name: 'notebook-file-meta',
    enforce: 'pre',
    configResolved(config) {
      root = config.root
    },
    load(id) {
      const queryIndex = id.indexOf('?')
      if (queryIndex === -1) return null
      const filePath = id.slice(0, queryIndex)
      const query = id.slice(queryIndex + 1)
      if (!query.split('&').includes(NOTEBOOK_META_QUERY)) return null
      if (!filePath.toLowerCase().endsWith('.ipynb')) return null

      const createdAt = readNotebookCreatedDate(root, filePath)
      return `export default ${JSON.stringify({ createdAt })}`
    },
  }
}

// 部署到 https://<username>.github.io/<repo>/ 时，
// 资源路径必须是仓库名前缀；本地 dev 与预览仍使用 '/'.
// 构建时会通过命令行 --base=/<repo>/ 覆盖，无需在此写死。
export default defineConfig({
  plugins: [notebookMetaPlugin(), vue()],
})
