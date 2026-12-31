import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const out='dist/public'
const config={bundle:true,logLevel:'warning',legalComments:'external',charset:'utf8',minify:!process.argv.includes('--debug')}
fs.mkdirSync(out,{recursive:true})
fs.mkdirSync('.work',{recursive:true})
fs.mkdirSync('test-results',{recursive:true})
await build({...config,entryPoints:['src/server/main.ts'],platform:'node',format:'cjs',target:'node24',outfile:'dist/main.cjs'})
if(process.argv.includes('--server'))process.exit(0)
const front=await build({...config,metafile:true,entryPoints:{app:'src/main.tsx'},outdir:out,platform:'browser',jsx:'automatic',target:'chrome120',format:'esm',splitting:true,chunkNames:'chunks/[name]-[hash]',define:{'process.env.NODE_ENV':'"production"'}})
fs.writeFileSync('dist/web-outputs.json',JSON.stringify(Object.keys(front.metafile.outputs).map(p=>path.relative(out,p).split(path.sep).join('/'))))
const move=(from,to)=>{fs.mkdirSync(path.dirname(to),{recursive:true});fs.cpSync(from,to,{recursive:true})}
move('static',out)
move('../推演资料/来稿流水.json',out+'/corpus.json')
const pdf='node_modules/pdfjs-dist/'
const assets=out+'/assets/'
for(const name of ['cmaps','standard_fonts','wasm'])if(!fs.existsSync(assets+'pdf/'+name))move(pdf+name,assets+'pdf/'+name)
move(pdf+'build/pdf.worker.min.mjs',assets+'pdf/pdf.worker.min.mjs')
const core=path.dirname(require.resolve('tesseract.js-core',{paths:[require.resolve('tesseract.js')]}))
move(core+'/tesseract-core-lstm.wasm.js',assets+'ocr/tesseract-core-lstm.wasm.js')
move('node_modules/tesseract.js/dist/worker.min.js',assets+'ocr/worker.min.js')
for(const lang of ['chi_sim','eng'])move('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',assets+'ocr/'+lang+'.traineddata.gz')
await import('./tools/licenses.mjs')
console.log('择境 · 构建完成')
