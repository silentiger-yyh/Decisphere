import {readFileSync,writeFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const source=['engine.mjs','materials.mjs','cities.mjs'].map(name=>
  read(name).replace(/^import .* from '\.\/materials\.mjs';\r?\n/m,'').replace(/^export (function|const) /gm,'$1 ')
).join('\n');
const data=JSON.stringify(JSON.parse(read('case.json'))).replaceAll('<','\\u003c');
const html=read('workbench.tpl').replace('/*ENGINE*/',()=>source)
  .replace('/*CITY_UI*/',()=>read('city-ui.js'))
  .replace('/*RESEARCH_UI*/',()=>read('research-ui.js'))
  .replace('/*RESEARCH_CSS*/',()=>read('research.css'))
  .replace('/*SAMPLE*/',()=>data);
writeFileSync(new URL('复看演练台.html',import.meta.url),html,'utf8');
