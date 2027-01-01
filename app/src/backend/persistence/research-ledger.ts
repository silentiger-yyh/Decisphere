import type { DatabaseSync } from 'node:sqlite'
import type { StoredBatch } from '../../engines/cognition/discovery/reading.ts'
import type { Reason, ReviewRoute } from '../../engines/cognition/discovery/recombine.ts'

export type CrossPlan = {
  work?: import('../application/discovery.ts').Work
  problem?: string
  routes: ReviewRoute[]
  batches: string[][]
  reasons: Record<Reason, number>
  paired: number
  semantic: boolean
}
export class ResearchLedger {
  private db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(
      'CREATE TABLE IF NOT EXISTS research_pages(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,context TEXT NOT NULL,batch TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(space,context,batch));' +
        'CREATE TABLE IF NOT EXISTS research_routes(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,ticket TEXT NOT NULL,body TEXT NOT NULL);',
    )
  }
  read(space: string, context: string) {
    return this.db
      .prepare('SELECT body FROM research_pages WHERE space=? AND context=? ORDER BY rowid')
      .all(space, context)
      .map(r => JSON.parse(String(r.body)) as StoredBatch)
  }
  append(space: string, context: string, batch: StoredBatch) {
    this.db
      .prepare('INSERT OR REPLACE INTO research_pages VALUES(?,?,?,?)')
      .run(space, context, batch.id, JSON.stringify(batch))
  }
  lookup(space: string, ticket: string) {
    const data = this.db
      .prepare('SELECT body FROM research_routes WHERE space=? AND ticket=?')
      .get(space, ticket)
    if (data) return JSON.parse(String(data.body)) as CrossPlan
  }
  cache(space: string, ticket: string, plan: CrossPlan) {
    this.db
      .prepare('INSERT OR REPLACE INTO research_routes VALUES(?,?,?)')
      .run(space, ticket, JSON.stringify(plan))
  }
  clear(space: string) {
    this.db.prepare('DELETE FROM research_pages WHERE space=?').run(space)
    this.db.prepare('DELETE FROM research_routes WHERE space=?').run(space)
  }
}
