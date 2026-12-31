import type { DatabaseSync } from 'node:sqlite'
import type { NeighborCache, Neighbors } from '../../engines/memory/neighbors.ts'
import { neighborWidth } from '../../engines/memory/neighbors.ts'

export class SqliteNeighbors implements NeighborCache {
  private db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(
      'CREATE TABLE IF NOT EXISTS neighbor_cache(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, encoder TEXT NOT NULL, hashes TEXT NOT NULL, peers BLOB NOT NULL, scores BLOB NOT NULL)',
    )
  }
  read(space: string, encoder: string) {
    const row = this.db
      .prepare('SELECT * FROM neighbor_cache WHERE space=? AND encoder=?')
      .get(space, 'cos5.1/' + encoder)
    if (!row) return
    try {
      const hashes = JSON.parse(String(row.hashes)) as string[]
      const ids = new Int32Array((row.peers as Uint8Array).slice().buffer)
      const scores = new Float32Array((row.scores as Uint8Array).slice().buffer)
      if (
        !Array.isArray(hashes) ||
        ids.length !== hashes.length * neighborWidth ||
        scores.length !== ids.length
      )
        return
      if (ids.some(x => x < -1 || x >= hashes.length) || scores.some(x => !Number.isFinite(x))) return
      return { hashes, ids, scores, width: neighborWidth }
    } catch {
      return
    }
  }
  write(space: string, encoder: string, rows: Neighbors) {
    const bytes = (x: Int32Array | Float32Array) => new Uint8Array(x.buffer, x.byteOffset, x.byteLength)
    this.db
      .prepare('INSERT OR REPLACE INTO neighbor_cache VALUES(?,?,?,?,?)')
      .run(space, 'cos5.1/' + encoder, JSON.stringify(rows.hashes), bytes(rows.ids), bytes(rows.scores))
  }
}
