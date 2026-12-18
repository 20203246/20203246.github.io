import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { relative, sep } from 'node:path'

function formatLocalDate(date) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 已跟踪文件取首次加入 Git 的提交日期；Git 不保存文件系统的创建时间。 */
export function readGitCreatedDate(root, filePath) {
  const relativePath = relative(root, filePath).split(sep).join('/')
  const result = spawnSync(
    'git',
    ['-C', root, 'log', '--follow', '--diff-filter=A', '--format=%aI', '--', relativePath],
    { encoding: 'utf8' }
  )

  if (result.status !== 0 || result.error) return ''

  // git log 默认从新到旧输出；最后一次「新增」即最早的提交。
  const dates = result.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => /^\d{4}-\d{2}-\d{2}/u.test(line))
  return dates.at(-1)?.slice(0, 10) || ''
}

export function readFileCreatedDate(filePath) {
  try {
    const stats = statSync(filePath)
    const created = stats.birthtimeMs > 0 ? stats.birthtime : stats.mtime
    return formatLocalDate(created)
  } catch {
    return ''
  }
}

/** 新建但还未提交的 Notebook 使用文件系统创建时间。 */
export function readNotebookCreatedDate(root, filePath) {
  return readGitCreatedDate(root, filePath) || readFileCreatedDate(filePath)
}
