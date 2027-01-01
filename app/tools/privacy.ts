import { bgeFiles } from '../src/backend/adapters/model-assets.ts'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  openSync,
  readSync,
  closeSync,
  realpathSync,
} from 'node:fs'
import { join, relative, sep, resolve } from 'node:path'

export function checkArtifact(name: string, head: Buffer) {
  const normalized = name.normalize('NFKC').replaceAll('\\', '/')
  if (
    /(?:^|\/)(?:房源研究|本地资料|个人资料|本地数据|迁移前备份|\.work|\.devdata|test-results|\.env(?!\.example$)(?:\.[^/]*)?|backend\.lock|decisphere\.json)(?:\/|$)|\.(?:decisphere|dpapi|sqlite\d*|db|backup|bak|p12|pem|pfx|key|ndjson|jsonl|parquet|arrow|safetensors|onnx|7z|rar|csv|tsv|xlsx?|log)(?:$|[.-])/i.test(
      normalized,
    )
  )
    return '本地资料、业务导出或凭据路径'
  if (
    /\.(?:zip|pdf)(?:$|[.-])/i.test(normalized) &&
    !/(?:^|\/)发布包\/[^/]+\/择境-(?:独立后端-)?Windows-x64\.zip(?:\.sha256)?$/.test(normalized)
  )
    return '需隔离检查的导出文件'
  if (head.subarray(0, 16).toString('latin1') === 'SQLite format 3\0') return 'SQLite 文件头'
  if (/-----BEGIN (?:RSA |OPENSSH |EC |ENCRYPTED )?PRIVATE KEY-----/.test(head.toString('utf8')))
    return '密钥文件头'
  if (
    head.length >= 4 &&
    head.readUInt16BE(0) === 0x504b &&
    head[2] === 3 &&
    head[3] === 4 &&
    !name.endsWith('.zip')
  )
    return '改名的压缩包'
  return ''
}

export function digest(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function header(file: string) {
  const handle = openSync(file, 'r')
  try {
    const bytes = Buffer.alloc(8192)
    return bytes.subarray(0, readSync(handle, bytes, 0, bytes.length, 0))
  } finally {
    closeSync(handle)
  }
}

// A program can accidentally embed an import even when no data file appears
// in the final archive. Check actual source dependencies before emitting code.
export function verifyProgramInput(root: string, file: string) {
  const path = resolve(root, file)
  const local = relative(root, path).split(sep).join('/')
  const dependency = /^node_modules\/.+\.(?:[cm]?js|ts)$/.test(local)
  if (
    (!dependency &&
      !/^(?:src\/.+\.ts|desktop\/(?:.+\.(?:cs|xaml)|desktop\.manifest|mark\.svg)|host\/Host\.cs)$/.test(
        local,
      )) ||
    checkArtifact(local, Buffer.alloc(0))
  )
    throw Error('程序包含非源码输入，已阻止构建。')
  const stat = lstatSync(path)
  if (
    !stat.isFile() ||
    (!dependency && stat.nlink !== 1) ||
    relative(join(realpathSync.native(root), local), realpathSync.native(path)) !== '' ||
    checkArtifact(local, header(path))
  )
    throw Error('程序输入包含链接或受保护的文件。')
}

// The public encoder belongs only in a locally assembled runtime. This
// exception never applies to the Git preflight or to arbitrary ONNX files.
export function checkBuildInput(name: string, file: string) {
  for (const [asset, pin] of Object.entries(bgeFiles)) {
    if (name === '程序/bge-small-zh-v1.5/' + asset) {
      if (digest(file) !== pin) throw Error('构建模型与核准版本不一致。')
      return
    }
  }
  if (checkArtifact(name, Buffer.alloc(0)) || checkArtifact(name, header(file)))
    throw Error('构建输入包含本地资料路径或文件。')
}

export function verifyExample(file: string) {
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  if (
    createHash('sha256').update(text).digest('hex') !==
    'a6c847ebd3f6c3537b6024e4a3da22af7ed20c3d9151fc9baae44f17b65bd84e'
  )
    throw Error('虚构语料与已核对的版本不一致，请先人工复核。')
}

export function verifyStage(root: string, expected: Record<string, string>) {
  const left = new Set(Object.keys(expected))
  function visit(dir: string) {
    for (const file of readdirSync(dir)) {
      const path = join(dir, file)
      const stat = lstatSync(path)
      if (stat.isDirectory()) {
        visit(path)
        continue
      }
      const name = relative(root, path).split(sep).join('/')
      if (!stat.isFile() || stat.nlink !== 1 || !left.delete(name))
        throw Error('构建目录混入未登记的文件或链接，请用干净的构建目录重新构建。')
      checkBuildInput(name, path)
      if (name === '程序/corpus.json') verifyExample(path)
      if (digest(path) !== expected[name]) throw Error('构建产物与清单不符。请先检查本机构建来源。')
    }
  }
  if (!existsSync(root) || !lstatSync(root).isDirectory()) throw Error('发布目录无效。')
  visit(root)
  if (left.size) throw Error('发布目录缺少构建文件。')
}
