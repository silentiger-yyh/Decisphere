import type { Feed, State } from '../../core/model.ts'
import { asState, newDoc } from '../../core/model.ts'
import { ingest } from '../../engines/cognition/intake.ts'
import { webPage } from '../adapters/web.ts'
import { LocalError } from '../persistence/storage.ts'
import type { Store } from '../persistence/storage.ts'

export async function checkFeed(original: Feed, state: State, read: typeof webPage = webPage) {
  const now = Date.now()
  try {
    const page = await read(original.url)
    const feed = { ...original, last: now, lastSuccess: now, error: '', stamp: page.stamp }
    const before = state.docs
      .filter(d => d.url.split('#')[0] === feed.url.split('#')[0])
      .sort((x, y) => y.addedAt - x.addedAt)[0]
    if (original.stamp === page.stamp || (!original.stamp && before?.text === page.text))
      return { feed, doc: null }
    const doc = newDoc({
      url: feed.url,
      title: page.title || feed.name,
      channel: '网页摘录',
      localOnly: before?.localOnly,
      source: new URL(page.url).hostname,
      text: page.text,
      date: '',
      origin: feed.id,
      targets: feed.target ? [feed.target] : [],
      tags: ['网页有变化'],
      memo: '公开网页快照，只记录采集时间。请核对发生日期和口径。',
    })
    return { feed, doc }
  } catch {
    return { feed: { ...original, last: now, error: '来源暂不可读，旧资料的有效期不会延长。' }, doc: null }
  }
}

// Runs only in the independent service. A changed public page is a new unverified
// snapshot. Never renew a previous fact or send page contents to an AI provider.
export class Monitor {
  private store: Store
  private read: typeof webPage
  private timer?: ReturnType<typeof setInterval>
  private pending?: Promise<string>
  private stopped = false
  constructor(store: Store, reader: typeof webPage = webPage) {
    this.store = store
    this.read = reader
  }
  start() {
    this.timer = setInterval(() => {
      void this.tick().catch(() => {})
    }, 60000)
    this.timer.unref()
  }
  async tick() {
    if (this.pending || this.stopped) return
    const due = this.store.db
      .prepare(
        "SELECT space,id FROM current WHERE json_extract(body,'$.type')='feed' AND json_extract(body,'$.auto')=1 AND json_extract(body,'$.last')<? ORDER BY json_extract(body,'$.last') LIMIT 1",
      )
      .get(Date.now() - 24 * 3600000)
    if (due) await this.check(String(due.space), String(due.id))
  }
  async check(sid: string, id: string) {
    if (this.pending) throw new LocalError('已有网页在核对，稍后重试。')
    this.pending = this.refresh(sid, id)
    try {
      return await this.pending
    } finally {
      this.pending = undefined
    }
  }
  private async refresh(sid: string, id: string) {
    const original = asState(this.store.items(sid)).feeds.find(x => x.id === id)
    if (!original) throw new LocalError('网页跟踪项已不存在。')
    const { feed, doc } = await checkFeed(original, asState(this.store.items(sid)), this.read)
    if (this.stopped) return '服务正在关闭。'
    const rev = this.store.get(sid).rev,
      state = asState(this.store.items(sid)),
      current = state.feeds.find(x => x.id === id)
    if (!current || JSON.stringify(original) !== JSON.stringify(current))
      throw new LocalError('跟踪设置刚有变化，本次结果未使用。')
    if (!doc) {
      this.store.save(sid, rev, { title: feed.error ? '网页核对未完成' : '公开网页内容未变', put: [feed] })
      return feed.error || '原文未变，未续期。'
    }
    const result = ingest(state, [doc])
    this.store.save(sid, rev, {
      title: '来源有变化 · ' + feed.name,
      put: [feed, ...result.entities, ...result.docs],
    })
    return '已保留新旧网页快照，新内容等待核实。'
  }
  async close() {
    this.stopped = true
    clearInterval(this.timer)
    await this.pending?.catch(() => {})
  }
}
