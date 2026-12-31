import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import ts from 'typescript'

const read = (file: string) => fs.readFileSync(file, 'utf8')
const files = (root: string, ext: string) =>
  fs
    .readdirSync(root, { recursive: true })
    .map(String)
    .filter(f => f.endsWith(ext))
    .map(f => f.replaceAll('\\', '/'))
function dependencies(name: string) {
  const tree = ts.createSourceFile(
    name,
    read('src/' + name),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  )
  return tree.statements.flatMap(s => {
    if (
      !(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) ||
      !s.moduleSpecifier ||
      !ts.isStringLiteral(s.moduleSpecifier)
    )
      return []
    const spec = s.moduleSpecifier.text
    const module = spec.startsWith('.') ? path.posix.join(path.posix.dirname(name), spec) : spec
    return [{ module, typeOnly: ts.isImportDeclaration(s) ? !!s.importClause?.isTypeOnly : s.isTypeOnly }]
  })
}
const edges = new Map(files('src', '.ts').map(f => [f, dependencies(f)]))
test('架构 · 领域规则、三个引擎和适配器的依赖方向', () => {
  for (const [src, imports] of edges) {
    for (const { module } of imports) {
      const description = src + ' → ' + module
      if (src.startsWith('core/')) assert.doesNotMatch(module, /^(backend|engines|desktop)\//, description)
      if (src.startsWith('engines/')) {
        assert.doesNotMatch(
          module,
          /^(?:backend|desktop)\/|^node:(?:sqlite|fs|child_process|https?)$|^onnxruntime|^tesseract/,
          description,
        )
        const engine = src.split('/')[1]
        if (engine === 'memory') assert(!/^engines\/(cognition|decision)/.test(module), description)
        if (engine === 'cognition') assert(!module.startsWith('engines/decision/'), description)
      }
      if (/^backend\/(ai|adapters|persistence)\//.test(src))
        assert.doesNotMatch(module, /^backend\/(application|views|transport)\//, description)
      if (src.startsWith('backend/transport/'))
        assert.doesNotMatch(module, /^(core|engines)\//, description)
    }
  }
})
test('架构 · 实际运行依赖无环', () => {
  const visited = new Set<string>()
  function traverse(id: string, stack: string[]) {
    assert(!stack.includes(id), [...stack, id].join(' → '))
    if (visited.has(id)) return
    visited.add(id)
    for (const dependency of edges.get(id) || [])
      if (!dependency.typeOnly && edges.has(dependency.module)) traverse(dependency.module, [...stack, id])
  }
  for (const src of edges.keys()) traverse(src, [])
})
test('桌面只引用 WPF、系统传输和展示组件，禁止浏览器入口或分析运行时', () => {
  const code = files('desktop', '.cs')
    .map(f => read('desktop/' + f))
    .join('\n')
  assert.doesNotMatch(
    code,
    /WebView2|WebBrowser|Chromium|SQLiteConnection|System\.Data\.SQLite|OnnxRuntime|TesseractEngine|ComputeScore|CalculateScore|RankCandidates|ComputeUtility|Project3D|\.OrderByDescending\(/i,
  )
  assert.match(code, /\/v2\/command/)
  assert.match(code, /Application\(\)/)
  assert.equal(files('src', '.tsx').length, 0)
  const manifest = JSON.parse(read('package.json'))
  for (const name of ['react', 'vite', 'electron', 'react-dom', '@playwright/test']) {
    assert(!(name in manifest.dependencies || name in manifest.devDependencies))
  }
})
