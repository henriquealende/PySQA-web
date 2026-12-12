import { useEffect, useState } from 'react'
import type { LimitsTable } from '../utils/fits'

const TTL_MS = 15_000                        // the memory free on the server moves, so the table is asked again after a few seconds
let cache: { at: number; table: LimitsTable | null } | null = null
let inflight: Promise<LimitsTable | null> | null = null
const listeners = new Set<(t: LimitsTable | null) => void>()

/** The cost model and the longest audio per metric (null if the server cannot be reached: nothing is announced then). */
export function loadLimits(force = false): Promise<LimitsTable | null> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.table)
  if (inflight) return inflight
  inflight = fetch('/api/limits/table', { cache: 'no-store' })
    .then(r => (r.ok ? (r.json() as Promise<LimitsTable>) : null))
    .catch(() => null)
    .then(table => { cache = { at: Date.now(), table }; listeners.forEach(l => l(table)); return table })
    .finally(() => { inflight = null })
  return inflight
}

/** The table, loaded once and refreshed when it gets old. `undefined` while the first answer is on its way, `null` if the server cannot be reached. */
export function useLimits(): LimitsTable | null | undefined {
  const [table, setTable] = useState<LimitsTable | null | undefined>(cache ? cache.table : undefined)
  useEffect(() => {
    listeners.add(setTable)
    void loadLimits()
    return () => { listeners.delete(setTable) }
  }, [])
  return table
}
