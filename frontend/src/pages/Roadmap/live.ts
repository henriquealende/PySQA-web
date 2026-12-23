/**
 * Live state of the roadmap from the public GitHub API (no React here, so dev-tests/test_roadmap.js can load it).
 * One request (issues and pull requests share the endpoint), kept 10 minutes in sessionStorage; anonymous calls are limited
 * to 60 an hour per address, and when the API cannot be reached the page shows the status written in roadmap.ts.
 */
import { REPO, type Area, type Phase, type PhaseStatus, type RoadmapItem } from './roadmap'

export interface LiveIssue { number: number; title: string; state: 'open' | 'closed'; labels: string[]; pr: boolean; url: string; updated: string }

/** What the page shows for an item. */
export type ItemStatus = 'done' | 'progress' | 'decision' | 'blocked' | 'open'

export const LABEL_PROGRESS = 'status: in-progress'
export const LABEL_DECISION = 'status: needs-decision'
export const LABEL_BLOCKED = 'status: blocked'

/** The GitHub answer (REST /issues) reduced to what the page needs. */
export function parseIssues(raw: unknown): LiveIssue[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r) => {
    if (!r || typeof r !== 'object' || typeof r.number !== 'number') return []
    return [{
      number: r.number, title: String(r.title ?? ''), state: r.state === 'closed' ? 'closed' : 'open',
      labels: Array.isArray(r.labels) ? r.labels.map((x: { name?: string } | string) => (typeof x === 'string' ? x : String(x?.name ?? ''))) : [],
      pr: !!r.pull_request, url: String(r.html_url ?? ''), updated: String(r.updated_at ?? ''),
    }]
  })
}

/** Status of one item: the issue decides when it is known; otherwise the phase does (a finished phase = done). */
export function itemStatus(item: RoadmapItem, phase: PhaseStatus, live: Map<number, LiveIssue> | null): ItemStatus {
  const i = item.issue != null ? live?.get(item.issue) : undefined
  if (!i) return phase === 'done' ? 'done' : 'open'
  if (i.state === 'closed') return 'done'
  if (i.labels.includes(LABEL_PROGRESS)) return 'progress'
  if (i.labels.includes(LABEL_BLOCKED)) return 'blocked'
  if (i.labels.includes(LABEL_DECISION)) return 'decision'
  return 'open'
}

/** Done / total of the items of a phase. */
export function progress(items: RoadmapItem[], phase: PhaseStatus, live: Map<number, LiveIssue> | null) {
  const done = items.filter((it) => itemStatus(it, phase, live) === 'done').length
  return { done, total: items.length }
}

/** What is being worked on now: open pull requests and issues marked in progress, newest first. */
export function workingNow(issues: LiveIssue[]): LiveIssue[] {
  return issues.filter((i) => i.state === 'open' && (i.pr || i.labels.includes(LABEL_PROGRESS)))
    .sort((a, b) => b.updated.localeCompare(a.updated))
}

const CACHE_KEY = 'pysqa.roadmap.issues'
const CACHE_MS = 10 * 60 * 1000

export async function fetchIssues(signal?: AbortSignal): Promise<LiveIssue[]> {
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null')
    if (c && Date.now() - c.at < CACHE_MS && Array.isArray(c.issues)) return c.issues
  } catch { /* storage blocked or bad JSON: ask GitHub */ }
  const all: LiveIssue[] = []
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/issues?state=all&per_page=100&page=${page}`,
      { headers: { Accept: 'application/vnd.github+json' }, signal })
    if (!r.ok) throw new Error(`GitHub ${r.status}`)
    const got = parseIssues(await r.json())
    all.push(...got)
    if (got.length < 100) break
  }
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), issues: all })) } catch { /* storage full or blocked */ }
  return all
}

export const issueUrl = (n: number) => `https://github.com/${REPO}/issues/${n}`
export const prUrl = (n: number) => `https://github.com/${REPO}/pull/${n}`
export const NEW_ISSUE_URL = `https://github.com/${REPO}/issues/new/choose`
export const MILESTONE_URL = (n: number) => `https://github.com/${REPO}/milestone/${n}`

/** Pages of the "by page" view, in the order of the side navigation; `infra` = server and quality. */
export const AREA_ORDER: Area[] = ['daq', 'pp', 'batch', 'sa', 'ap', 'jury', 'docs', 'infra']
const PHASE_RANK: Record<PhaseStatus, number> = { next: 0, planned: 1, continuous: 2, later: 3, done: 4 }
const STATUS_RANK: Record<ItemStatus, number> = { progress: 0, decision: 1, open: 2, blocked: 3, done: 4 }

export interface AreaEntry { item: RoadmapItem; phase: Phase; status: ItemStatus }
export interface AreaView { area: Area; next: AreaEntry[]; done: AreaEntry[] }

/**
 * Every roadmap item grouped by the page it belongs to. `next` = what is not done yet, in work first (in progress, waiting for a
 * decision, to do, blocked), then by phase (next before later); `done` = what was delivered, newest first (items of open phases
 * whose issue closed, then finished phases from the newest).
 */
export function byArea(phases: Phase[], live: Map<number, LiveIssue> | null): AreaView[] {
  const all = phases.flatMap((phase, pi) => phase.items.map((item, ii) => ({ item, phase, status: itemStatus(item, phase.status, live), pi, ii })))
  return AREA_ORDER.map((area) => {
    const mine = all.filter((e) => e.item.area === area)
    const next = mine.filter((e) => e.status !== 'done')
      .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || PHASE_RANK[a.phase.status] - PHASE_RANK[b.phase.status] || a.pi - b.pi || a.ii - b.ii)
    const done = mine.filter((e) => e.status === 'done')
      .sort((a, b) => (a.phase.status === 'done' ? 1 : 0) - (b.phase.status === 'done' ? 1 : 0) || b.pi - a.pi || b.ii - a.ii)
    const strip = ({ item, phase, status }: AreaEntry) => ({ item, phase, status })
    return { area, next: next.map(strip), done: done.map(strip) }
  })
}
