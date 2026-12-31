import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { dot } from '../src/engines/memory/contract.ts'
const [a, b] = [0, 1].map(i =>
  JSON.parse(readFileSync('tests/fixtures/blind-' + i + '.json', 'utf8')).facets.find(f => f.item === 2),
)
const engine = new BgeChinese('.work/bge-small-zh-v1.5')
let scores
try {
  const [x, y, q, c] = await engine.encode([a.quote, b.quote, a.probe, b.concept], 'passage')
  scores = [dot(x, y), dot(q, c)]
} finally {
  await engine.close()
}
for (const [name, file] of [
  ['YaRegular', 'msyh.ttc'],
  ['YaStrong', 'msyhbd.ttc'],
]) {
  GlobalFonts.registerFromPath(join(process.env.windir, 'Fonts', file), name)
}
const w = 1440,
  h = 1064
const canvas = createCanvas(w * 1.5, h * 1.5),
  g = canvas.getContext('2d')
g.scale(1.5, 1.5)
const blue = '#4055DD',
  ink = '#1B2847',
  muted = '#5B6B87',
  sea = '#087863',
  white = '#FFFFFF',
  line = '#DDE5F1'
function box(x, y, w, h, r, color, border) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  g.fillStyle = color
  g.fill()
  if (border) {
    g.strokeStyle = border
    g.lineWidth = 1.6
    g.stroke()
  }
}
function text(value, x, y, size, color = ink, weight = false, align = 'left', width = 0) {
  g.textAlign = align
  g.textBaseline = 'middle'
  g.fillStyle = color
  g.font = size + 'px "' + (weight ? 'YaStrong' : 'YaRegular') + '"'
  const measured = g.measureText(value).width
  if (width && measured > width + 1) throw Error(value + ' too long ' + measured)
  g.fillText(value, x, y)
}
function wire(x1, y1, x2, y2, color, dashes = []) {
  g.beginPath()
  g.setLineDash(dashes)
  g.lineCap = 'round'
  g.strokeStyle = color
  g.lineWidth = 2.5
  g.moveTo(x1, y1)
  g.lineTo(x2, y2)
  g.stroke()
  g.setLineDash([])
}
function dotAt(x, y, color, r = 5) {
  g.fillStyle = color
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
}
box(0, 0, w, h, 0, '#F4F7FC')
box(56, 45, 13, 23, 6, blue)
text('择境   /   全库关联研究', 82, 56, 22, blue, true)
text('虚构资料  ·  实际模型标注回放', 1382, 56, 21, muted, false, 'right')
text('两份互不提及的资料，怎么被放到一起？', 56, 124, 47, ink, true)
text('两次独立通读。左边的模型没见过右边的原文，右边的模型也没见过左边。', 58, 185, 25, muted)
const card = (x, color, pale, index, source, title, field, phrase, sub) => {
  box(x, 235, 542, 364, 22, white, line)
  box(x + 29, 264, 46, 46, 13, pale)
  text(index, x + 52, 286, 24, color, true, 'center')
  text(source, x + 91, 288, 22, muted, true)
  text('“' + title + '”', x + 29, 356, 29, ink, true, 'left', 484)
  box(x + 24, 413, 494, 161, 15, pale)
  text(field, x + 48, 447, 21, color, true)
  text(phrase, x + 48, 494, 30, ink, true, 'left', 445)
  text(sub, x + 48, 541, 20, muted)
}
card(
  56,
  blue,
  '#EDF1FF',
  'A',
  '家庭需要',
  a.quote,
  '模型提出 · 还需要查什么',
  a.probe,
  '检索提示，不能充当事实',
)
card(
  842,
  sea,
  '#E7F6F1',
  'B',
  '现场描述',
  b.quote,
  '模型归纳 · 这件事可能影响什么',
  b.concept,
  '概念须带回原句，仍需核实',
)
const bar = (y, value, color, caption) => {
  text(caption, 720, y - 42, 20, muted, true, 'center')
  box(632, y - 6, 176, 12, 6, '#DBE3F2')
  box(632, y - 6, 176 * value, 12, 6, color)
  text('≈ ' + value.toFixed(2), 720, y + 39, 29, color, true, 'center')
}
bar(354, scores[0], '#7385A2', '两段原文')
bar(515, scores[1], blue, '检索提示与概念')
for (const [x, side] of [
  [574, 1],
  [866, -1],
]) {
  wire(x, 515, x + side * 46, 515, side === 1 ? blue : sea)
  dotAt(x + side * 46, 515, side === 1 ? blue : sea)
}
text(
  '条长表示中文向量余弦相似度。数值只用来安排核对，不能解释成风险概率或购房分数。',
  720,
  643,
  21,
  muted,
  false,
  'center',
)
box(56, 695, 1328, 280, 22, white, line)
text('复核时把两段原文放回同一批', 92, 746, 31, ink, true)
wire(92, 786, 1348, 786, line)
for (const [x, t, body, last, c] of [
  [92, '合理假设', '如果卸货点靠近卧室，', '清晨突然的撞击声可能惊醒家人。', blue],
  [528, '需要反证', '两份资料是否指向同一栋楼？', '关窗后仍能听见吗？是否已改时段？', '#A16112'],
  [972, '候选指标', '常用卧室在睡眠时段内，', '每晚可辨的撞击声次数。', sea],
]) {
  dotAt(x + 6, 829, c, 6)
  text(t, x + 25, 828, 23, c, true)
  text(body, x, 880, 22, ink)
  text(last, x, 920, 22, ink)
}
text('没有可比的实测记录和家庭权重，就保留为待核问题。示例中没有任何评分变化。', 59, 1019, 22, muted)
writeFileSync('docs/关联发现.png', canvas.toBuffer('image/png'))
console.log('BGE pair comparison', scores)
