import { reportingForm } from './structure.ts'
import { createHash } from 'node:crypto'
import { claimCheck, reasonInactive } from '../../../core/engine.ts'
import type { Analysis } from '../../../core/engine.ts'
import type { Evidence, State } from '../../../core/model.ts'
import { referenced } from '../../../core/model.ts'

// Partition before fitting values or ranking vocabulary. Mixed source chains
// get no independent vote. Neither part of a forwarded post can evaluate the other.
export type Unit = {
  id: string
  test: boolean
  subject: string
  docs: Evidence[]
  chains?: number
  form?: ReturnType<typeof reportingForm>
}
export const fingerprint = (...values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')
export function heldOut(id: string) {
  return parseInt(fingerprint('hypothesis-v1', id).slice(0, 8), 16) < 0x80000000
}
export function partition(s: State, a: Analysis) {
  const entities = new Set(a.visible.filter(r => !r.paused).map(r => r.entity.id))
  const bySource = new Map<string, { docs: Evidence[]; subjects: Set<string> }>()
  let inactive = 0,
    dating = 0,
    mixed = 0,
    restricted = 0
  const byDoc = new Map<string, Unit>()
  for (const d of s.docs) {
    if (reasonInactive(d, a.asOf) || !d.text.trim()) {
      inactive++
      continue
    }
    if (!d.date) {
      dating++
      continue
    }
    // A partial retraction cannot be reliably removed from unstructured text.
    if (
      d.claims.some(c => c.inactiveAt || claimCheck(d, c) === '已否定' || c.outdated) ||
      d.edges.some(e => e.check === '已否定')
    ) {
      restricted++
      continue
    }
    const ids = referenced(d).filter(id => entities.has(id))
    const chain = a.group.get(d.id)
    if (!chain) {
      restricted++
      continue
    }
    const g = bySource.get(chain) ?? { docs: [], subjects: new Set<string>() }
    g.docs.push(d)
    for (const id of ids) g.subjects.add(id)
    bySource.set(chain, g)
  }
  const bundles = new Map<string, Unit>()
  for (const { docs, subjects } of bySource.values()) {
    // A multi-object article is useful for retrieval but cannot join all
    // objects into one giant unit or supply two sides of a statistical test.
    if (subjects.size > 1) {
      mixed += docs.length
      continue
    }
    const subject = [...subjects][0] ?? ''
    const key = subject ? 's:' + subject : 'd:' + docs.map(t => t.id).sort()[0]
    const unit: Unit = bundles.get(key) ?? { id: key, subject, test: heldOut(key), docs: [] }
    unit.chains = (unit.chains ?? 0) + 1
    for (const d of docs) {
      unit.docs.push(d)
      byDoc.set(d.id, unit)
    }
    bundles.set(key, unit)
  }
  const units = [...bundles.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const u of units) {
    u.docs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    u.form = reportingForm(u)
  }
  return {
    units,
    byDoc,
    stats: {
      total: s.docs.length,
      active: byDoc.size,
      chains: bySource.size,
      train: units.filter(u => !u.test).length,
      test: units.filter(u => u.test).length,
      subjects: units.filter(u => u.subject).length,
      trainSubjects: units.filter(u => u.subject && !u.test).length,
      testSubjects: units.filter(u => u.subject && u.test).length,
      inactive,
      dating,
      mixed,
      restricted,
    },
  }
}
export type Partition = ReturnType<typeof partition>
