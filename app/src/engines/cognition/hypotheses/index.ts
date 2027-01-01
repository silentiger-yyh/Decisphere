import { canonicalState } from '../../../core/fields.ts'
import type { State } from '../../../core/model.ts'
import type { StudyContext } from './observations.ts'
import type { Finding } from '../relations.ts'
import { partition } from './partition.ts'
import { broadened } from './variants.ts'
import { overlaps } from './overlap.ts'
import { observations } from './observations.ts'
import { formulate, testFormula, dependency } from './arithmetic.ts'
import type { ModelTest } from './fit.ts'
import { forward } from './forward.ts'
import { nominate, testModel } from './fit.ts'
import { expressions } from './language.ts'
import type { Hint } from './language.ts'
import { languagePlans, testTerms } from './cooccurrence.ts'
import { challenges } from './challenge.ts'
import { documentAxes } from './unassigned.ts'
import { policy } from './calibration.ts'

// Pure projection for one revision and one date, with no writes to evidence,
// preferences or model queues. Retractions and new observations invalidate
// both discovery and validation. Repeated views are not new experiments.
export function study(state: State, d: StudyContext, links: Finding[] = [], hints: Hint[] = []) {
  const s = canonicalState(state)
  const part = partition(s, d.alternate)
  const { axes, counts, rare, frames, variants } = observations(s, d, part)
  const language = expressions(part, hints, s.entities)
  const numeric = nominate(part, axes, language.terms)
  const exploration = nominate(part, variants.axes, [])
  const tentative = exploration.plans.filter(broadened)
  const documents = documentAxes(s, part)
  const raw = nominate(part, documents.axes, [], true)
  const textual = languagePlans(part, language.terms)
  const formula = formulate(part, axes),
    expressionsInDocs = formulate(part, documents.axes)
  const selected = [...formula.plans, ...expressionsInDocs.plans]
  const objectCheck = overlaps(part, axes),
    documentCheck = overlaps(part, documents.axes)
  const overlap = [...objectCheck.items, ...documentCheck.items]
  const family =
    tentative.length + numeric.plans.length + raw.plans.length + textual.plans.length + selected.length
  const arithmetic = selected.map(p => testFormula(p, part, family))
  const models: ModelTest[] = [...numeric.plans, ...raw.plans, ...tentative].map(p =>
    testModel(p, part, family),
  )
  for (const t of models) {
    if (t.strict) continue
    t.dependency = dependency(t, arithmetic, overlap)
    t.time = forward(t, part, family)
  }
  const phrases = textual.plans.map(p => testTerms(p, part, family))
  const probes = challenges(s, d.alternate, links, part, axes)
  // The same variables can support reverse directions or several time
  // intervals. Keep the individual tests while counting distinct sets once.
  const related = new Map<string, string[]>()
  const memberships = new Map<string, string>()
  for (const { proposal: p, vote, dependency: repeated } of models) {
    if (
      broadened(p) ||
      repeated?.exact ||
      vote.state !== '支持复现' ||
      p.cause.type !== '数值' ||
      p.outcome.document
    )
      continue
    const group = JSON.stringify(
      [p.cause.axis.key, p.cause.second?.key, p.outcome.key].filter(Boolean).sort(),
    )
    memberships.set(p.key, group)
    if (!related.has(group)) related.set(group, [])
    related.get(group)!.push(p.key)
  }
  const siblings = new Map([...memberships].map(([key, group]) => [key, related.get(group)!.length]))
  const stats = {
    ...part.stats,
    structures: related.size,
    acceptedNumeric: memberships.size,
    temporal: models.filter(t => !!t.time?.result).length,
    historicalVetoes: models.filter(t => t.time?.blocked).length,
    acceptedTerms: phrases.filter(t => t.vote.state === '支持复现').length,
    observations: counts,
    axes: axes.length,
    rare,
    explored: {
      widened: variants.widened,
      conflicts: variants.conflicts,
      tested: tentative.length,
      supported: models.filter(t => t.strict && t.vote.state === '支持复现').length,
    },
    scopeHeld: frames.length + documents.frames.length,
    examples: frames.concat(documents.frames).slice(0, 3),
    language: {
      ...language.stats,
      templates: textual.templates,
      nested: textual.nested,
      groups: textual.groups,
      outsideHead: textual.outsideHead,
      constant: textual.constant,
    },
    documentAxes: documents.axes.length,
    documentRows: documents.rows,
    unlabeled: documents.unlabeled,
    documentDropped: documents.dropped,
    overlap: {
      screened: objectCheck.screened + documentCheck.screened,
      skipped: objectCheck.skipped + documentCheck.skipped,
      candidates: overlap.length,
      flagged: overlap.filter(t => t.withhold).length,
    },
    arithmetic: arithmetic.length,
    consistent: arithmetic.filter(t => t.vote.state === '支持复现').length,
    dependent: models.filter(t => t.dependency?.exact).length,
    candidates:
      exploration.probes +
      raw.probes +
      numeric.probes +
      textual.probes +
      formula.probes +
      expressionsInDocs.probes,
    dropped:
      exploration.dropped +
      raw.dropped +
      numeric.dropped +
      textual.dropped +
      formula.skipped +
      expressionsInDocs.skipped,
    delayed: models.filter(t => t.proposal.cause.type === '数值' && t.proposal.cause.window).length,
    joint: models.filter(t => !!t.proposal.model.joint).length,
    jointExcluded: exploration.jointExcluded + numeric.jointExcluded + raw.jointExcluded,
    clippedUnits: exploration.clippedUnits + numeric.clippedUnits + raw.clippedUnits,
    clippedPairs: exploration.clippedPairs + numeric.clippedPairs + raw.clippedPairs,
    neighbors: exploration.neighbors + numeric.neighbors + raw.neighbors,
    numeric: models.filter(t => t.proposal.cause.type === '数值').length,
    wordModels: models.filter(t => t.proposal.cause.type === '表述').length,
    terms: phrases.length,
    aiSearches: probes.rows.length,
    aiWithheld: probes.excess,
    searchDocs: probes.searched,
    tested: family,
    confirmed: [...models, ...phrases, ...arithmetic].filter(x => x.vote.state === '支持复现').length,
    alpha: policy.level,
    version: d.revision,
    date: d.date,
  }
  return { stats, part, axes, models, phrases, challenges: probes.rows, siblings, arithmetic, overlap }
}
export type Book = ReturnType<typeof study>
