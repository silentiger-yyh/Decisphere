import type { DatabaseSync } from 'node:sqlite'
import type { IndexStore, Update } from '../../engines/memory/index.ts'
import type { Passage } from '../../engines/memory/contract.ts'

const columns = 'p.doc,p.start,p.content text,p.hash'
const pending =
  ' FROM memory_passages p WHERE p.space=? AND NOT EXISTS (SELECT 1 FROM memory_vectors v WHERE v.space=p.space AND v.hash=p.hash AND v.model=?)'

export class SqliteMemory implements IndexStore {
  private db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(
      'CREATE TABLE IF NOT EXISTS memory_documents(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,doc TEXT,fingerprint TEXT NOT NULL,PRIMARY KEY(space,doc));' +
        'CREATE TABLE IF NOT EXISTS memory_passages(id INTEGER PRIMARY KEY,space TEXT,doc TEXT,start INTEGER NOT NULL,hash TEXT NOT NULL,content TEXT NOT NULL,FOREIGN KEY(space,doc) REFERENCES memory_documents(space,doc) ON DELETE CASCADE);' +
        'CREATE INDEX IF NOT EXISTS memory_docs_idx ON memory_passages(space,doc);' +
        'CREATE INDEX IF NOT EXISTS memory_hash_idx ON memory_passages(space,hash);' +
        'CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(terms);' +
        'CREATE TRIGGER IF NOT EXISTS memory_forget AFTER DELETE ON memory_passages BEGIN DELETE FROM memory_fts WHERE rowid=old.id; END;' +
        'CREATE TABLE IF NOT EXISTS memory_vectors(space TEXT REFERENCES spaces(id) ON DELETE CASCADE,hash TEXT,model TEXT,embedding BLOB NOT NULL,PRIMARY KEY(space,hash,model));',
    )
  }
  fingerprints(space: string) {
    return new Map(
      this.db
        .prepare('SELECT doc,fingerprint FROM memory_documents WHERE space=?')
        .all(space)
        .map(r => [String(r.doc), String(r.fingerprint)]),
    )
  }
  replace(space: string, remove: string[], changes: Update[], model: string) {
    if (!remove.length && !changes.length) return
    const db = this.db
    const erase = db.prepare('DELETE FROM memory_documents WHERE space=? AND doc=?')
    const add = db.prepare('INSERT INTO memory_documents VALUES(?,?,?)')
    const addText = db.prepare(
      'INSERT INTO memory_passages(space,doc,start,hash,content) VALUES(?,?,?,?,?)',
    )
    const index = db.prepare('INSERT INTO memory_fts(rowid,terms) VALUES(?,?)')
    db.exec('SAVEPOINT memory_refresh')
    try {
      for (const id of remove) erase.run(space, id)
      for (const d of changes) {
        erase.run(space, d.doc)
        add.run(space, d.doc, d.fingerprint)
        for (const p of d.parts) {
          const { lastInsertRowid } = addText.run(space, d.doc, p.start, p.hash, p.text)
          index.run(lastInsertRowid, p.terms)
        }
      }
      db.prepare(
        'DELETE FROM memory_vectors WHERE space=? AND (model<>? OR NOT EXISTS (SELECT 1 FROM memory_passages p WHERE p.space=memory_vectors.space AND p.hash=memory_vectors.hash))',
      ).run(space, model)
      db.exec('RELEASE memory_refresh')
    } catch (e) {
      db.exec('ROLLBACK TO memory_refresh;RELEASE memory_refresh')
      throw e
    }
  }
  remaining(space: string, model: string) {
    return Number(this.db.prepare('SELECT COUNT(DISTINCT p.hash) n' + pending).get(space, model)?.n || 0)
  }
  pending(space: string, model: string, limit: number) {
    return this.db
      .prepare('SELECT p.hash,p.content text' + pending + ' GROUP BY p.hash LIMIT ?')
      .all(space, model, limit) as { hash: string; text: string }[]
  }
  write(space: string, model: string, vectors: { hash: string; vector: Float32Array }[]) {
    const db = this.db
    const insert = db.prepare(
      'INSERT OR IGNORE INTO memory_vectors SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM memory_passages p WHERE p.space=? AND p.hash=?)',
    )
    db.exec('SAVEPOINT embeddings')
    try {
      for (const { hash, vector } of vectors) {
        if (!vector.length || !vector.every(Number.isFinite)) throw Error('语义向量不完整')
        insert.run(
          space,
          hash,
          model,
          new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength),
          space,
          hash,
        )
      }
      db.exec('RELEASE embeddings')
    } catch (e) {
      db.exec('ROLLBACK TO embeddings; RELEASE embeddings')
      throw e
    }
  }
  lexical(space: string, tokens: string[], limit: number) {
    if (!tokens.length) return []
    const terms = tokens.map(t => '"' + t.replaceAll('"', '""') + '"').join(' OR ')
    return this.db
      .prepare(
        'SELECT ' +
          columns +
          ' FROM memory_fts JOIN memory_passages p ON memory_fts.rowid=p.id WHERE memory_fts MATCH ? AND p.space=? ORDER BY rank,p.id LIMIT ?',
      )
      .all(terms, space, limit) as unknown as Passage[]
  }
  *vectors(space: string, model: string, includeText = false) {
    const query = this.db.prepare(
      'SELECT p.doc,p.hash,v.embedding' +
        (includeText ? ',p.start,p.content' : '') +
        ' FROM memory_vectors v JOIN memory_passages p ON p.space=v.space AND p.hash=v.hash WHERE v.space=? AND v.model=? ORDER BY p.hash,p.id',
    )
    let hash = '',
      vector = new Float32Array()
    for (const p of query.iterate(space, model)) {
      if (hash !== p.hash) {
        hash = String(p.hash)
        const bytes = p.embedding as Uint8Array
        vector = new Float32Array(bytes.slice().buffer as ArrayBuffer)
      }
      yield {
        doc: String(p.doc),
        hash,
        vector,
        text: includeText ? String(p.content) : undefined,
        start: includeText ? Number(p.start) : undefined,
      }
    }
  }
  passages(space: string, hashes: string[]) {
    if (!hashes.length) return []
    return this.db
      .prepare(
        'SELECT ' +
          columns +
          ' FROM memory_passages p WHERE p.space=? AND p.hash IN (SELECT value FROM json_each(?)) ORDER BY p.start DESC',
      )
      .all(space, JSON.stringify(hashes)) as unknown as Passage[]
  }
}
