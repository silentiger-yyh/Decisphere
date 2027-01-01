import type { Point } from './observations.ts'

// The intervals are fixed before exploring any outcome. A subject contributes
// at most once per ordered hypothesis. Never use a later input to explain an
// earlier result or pass a time-separated pair off as one current state.
export type Window = 0 | 7 | 31 | 93 | 366
const windows = [7, 31, 93, 366] as const
type Time = Pick<Point, 'date' | 'serial'>
const day = (v: Time) => v.serial ?? Date.parse(v.date) / 86400000
export function horizon(y: Time, x: Time, z?: Time): Window | undefined {
  if (x.date === y.date && (!z || z.date === y.date)) return 0
  const end = day(y)
  const first = end - day(x)
  const second = z ? end - day(z) : first
  if (!(first > 0 && second > 0)) return
  const elapsed = Math.max(first, second)
  for (const window of windows) if (elapsed <= window) return window
}
export const windowText = (w: Window) =>
  w === 0
    ? '同日'
    : ({ 7: '1 至 7 天', 31: '8 至 31 天', 93: '32 至 93 天', 366: '94 至 366 天' } as const)[w]
