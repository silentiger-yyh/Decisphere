import test from 'node:test'
import assert from 'node:assert/strict'
import { asState, makeProfile, newEntity, newDoc } from '../src/core/model.ts'
import { decide } from '../src/engines/decision/index.ts'
import { study } from '../src/engines/cognition/hypotheses/index.ts'
import { balanceVocabulary, prioritizeGroups } from '../src/engines/cognition/hypotheses/representation.ts'
import { heldOut } from '../src/engines/cognition/hypotheses/partition.ts'
import { policy } from '../src/engines/cognition/hypotheses/calibration.ts'
import { present } from '../src/backend/views/hypotheses.ts'

test('词表给不同记录群留名额，保持头部和长尾总预算。一个群内顺序不变', () => {
  const records = Array.from({ length: 190 }, (_, i) =>
    i < 147
      ? Array.from({ length: 220 }, (_, j) => (j % 7 === i % 7 ? 'w' + j : '')).filter(Boolean)
      : i % 3 === 0
        ? ['amber', 'lilac']
        : [],
  )
  const training = records.map((_, i) => ({
    id: String(i),
    subject: i < 147 ? 'x' : '',
    test: false,
    docs: [],
  }))
  const vocabulary = Array.from({ length: 220 }, (_, j) => ({ word: 'w' + j, count: 21, ai: 0 })).concat([
    { word: 'amber', count: 15, ai: 0 },
    { word: 'lilac', count: 15, ai: 0 },
  ])
  const { ordered, local } = balanceVocabulary(vocabulary, records, training)
  assert.equal(ordered.length, vocabulary.length)
  assert.equal(new Set(ordered).size, ordered.length)
  assert.equal(local, 2)
  for (const word of ['lilac', 'amber'])
    assert(ordered.slice(0, policy.expressions).some(t => t.word === word))
  const group = Array.from({ length: 30 }, (_, i) => ({ stratum: i < 25 ? '甲' : '乙', rank: i }))
  const queue = prioritizeGroups(group, 12)
  assert.deepEqual(
    queue.filter(p => p.stratum === '乙'),
    group.slice(25),
  )
  assert.equal(new Set(queue).size, group.length)
  assert(queue.slice(0, 12).some(p => p.stratum === '乙'))
  assert.deepEqual(prioritizeGroups(group.slice(0, 23), 12), group.slice(0, 23))
})

const date = '2040-04-04'
function population(reverse = false) {
  const p = makeProfile('虚构仪器厂')
  p.metrics = []
  const s = asState([p])
  const dictionary = Array.from({ length: 60 }, (_, i) =>
    String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)),
  )
  const fill = (large: boolean, n: number) => {
    const buckets = [0, 0]
    for (let i = 0; Math.min(...buckets) < n; i++) {
      const id = (large ? 'aisle_' : 'study_') + i,
        h = Number(heldOut('s:' + id))
      if (buckets[h] >= n) continue
      const j = buckets[h]++
      const suffix = dictionary[j % dictionary.length]
      const marker = large
        ? ['cyan' + suffix, 'mint' + suffix]
        : [j < 13 ? 'quartz' : '', (reverse && h ? j >= 13 && j < 26 : j < 13) ? 'prism' : '']
      s.entities.push({ ...newEntity('仪器' + id, '房源'), id })
      for (let k = 0; k < (large ? 2 : 5); k++) {
        const code = id + '_' + k
        s.docs.push(
          newDoc({
            id: 'page_' + code,
            title: '独立试验',
            text: String(i) + '。' + (marker[k] ?? '') + '。' + k,
            date,
            origin: '批次' + code,
            targets: [id],
          }),
        )
      }
    }
  }
  fill(true, 900)
  fill(false, 112)
  const d = decide(s, 1, { date })
  return { s, d, b: study(s, d) }
}
test('大群有六十对更高优先级表达，小群也能进入相同检验。只改留出原文不影响提名', () => {
  const { b, d } = population(),
    opposite = population(true)
  const matches = (p: typeof b) =>
    p.phrases.find(z => [z.plan.a.word, z.plan.b.word].sort().join('-') === 'prism-quartz')
  const signal = matches(b),
    negative = matches(opposite.b)
  assert(signal && negative)
  assert.equal(signal.vote.state, '支持复现')
  assert.equal(signal.across, 13)
  assert.notEqual(negative.vote.state, '支持复现')
  assert.deepEqual(
    b.phrases.map(p => p.plan.key),
    opposite.b.phrases.map(p => p.plan.key),
  )
  assert.equal(b.stats.language.groups.length, 2)
  assert(b.stats.language.outsideHead >= 1)
  assert.equal(b.stats.terms, policy.words)
  assert.equal(b.stats.tested, b.stats.terms)
  assert(b.stats.language.groups.every(g => g.selected > 0 && g.candidates >= g.selected))
  const v = present(d, b, { key: signal.plan.key })
  assert(!v.detail?.card.scoreable)
  assert.equal(v.canTry, 0)
  assert.equal(
    v.stats.language.groups.reduce((n, x) => n + x.selected, 0),
    policy.words,
  )
})
