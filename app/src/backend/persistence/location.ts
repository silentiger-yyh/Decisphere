import { dirname, join, relative, resolve, sep } from 'node:path'
import { existsSync, realpathSync, lstatSync } from 'node:fs'

// Check both the spelling and the existing physical ancestor (junctions included).
function physical(path: string): string {
  if (existsSync(path)) return realpathSync.native(path)
  const parent = dirname(path)
  return parent === path ? path : resolve(physical(parent), relative(parent, path))
}

export function requireDataDirectory(path: string) {
  // A link on the database itself can bypass an otherwise safe parent.
  for (const name of [
    'decisions.sqlite',
    'decisions.sqlite-wal',
    'decisions.sqlite-shm',
    'decisions.sqlite-journal',
    'backend.lock',
    '迁移前备份',
    'desktop-connection.dpapi',
  ]) {
    const stat = lstatSync(join(path, name), { throwIfNoEntry: false })
    if (stat && (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1)))
      throw Error('数据文件或迁移目录存在外部链接。请使用独立数据目录。原文件未搬移。')
  }
  for (const folder of new Set([resolve(path), physical(resolve(path))])) {
    for (let dir = folder; ; dir = dirname(dir)) {
      if (existsSync(join(dir, '.git'))) {
        const sub = relative(dir, folder).split(sep).join('/')
        const old =
          sub === 'app/.devdata/desktop-v2' &&
          ['decisions.sqlite', 'desktop-connection.dpapi'].some(file => existsSync(join(folder, file)))
        if (!old)
          throw Error('数据目录位于 Git 工作区。请将 DECISPHERE_DATA 指向仓库外的本地目录。原文件未搬移。')
        break
      }
      if (dirname(dir) === dir) break
    }
  }
}
