/**
 * First-visit tutorial cards (#112, epic #109): a few cards per tool, shown the first time a page is opened, in the
 * style of a game's tutorial. Pure data and decisions (tested by `dev-tests/test_tours.js`); the cards are drawn by
 * `components/TourCards.tsx`, opened by `components/TourHost.tsx` and remembered by `store/useTours.ts`.
 *
 * A step names its texts by key (`tour.<id>.<step>.title` / `.body` in `locales/*\/tours.ts`) and its icon by name
 * (mapped to lucide in the component, so this file stays free of React).
 */

export type TourId = 'post' | 'batch' | 'system' | 'daq' | 'aural' | 'jury'

export type TourIcon =
  | 'activity' | 'upload' | 'gauge' | 'chart' | 'compare' | 'download' | 'table' | 'files' | 'columns' | 'play'
  | 'bars' | 'plug' | 'sliders' | 'wave' | 'mic' | 'check' | 'headphones' | 'scene' | 'list' | 'users' | 'save'

/** The colour of a card follows the app: teal time domain / primary, orange frequency, amber envelope and warnings. */
export type TourTone = 'teal' | 'orange' | 'amber'

/** `account`: where accounts exist the card has another text (`....body.account`) that says what needs one (#404). */
export interface TourStep { key: string; icon: TourIcon; tone: TourTone; account?: boolean }

export interface Tour {
  id: TourId
  path: string          // route of the page (pageInfo.ts)
  doc: string           // where to read more
  steps: TourStep[]
}

const s = (key: string, icon: TourIcon, tone: TourTone = 'teal'): TourStep => ({ key, icon, tone })

export const TOURS: Tour[] = [
  { id: 'post', path: '/post-processing', doc: '/docs/post-processing', steps: [
    s('intro', 'activity'), s('import', 'upload'), s('calibrate', 'gauge', 'amber'), s('analyse', 'chart', 'orange'),
    s('compare', 'compare'), s('keep', 'download', 'orange'),
  ] },
  { id: 'batch', path: '/batch', doc: '/docs/post-processing#lote', steps: [
    s('intro', 'table'), s('files', 'files'), s('columns', 'columns', 'orange'), s('run', 'play', 'amber'), s('read', 'bars', 'orange'), s('flow', 'sliders', 'amber'),
  ] },
  { id: 'system', path: '/system-analysis', doc: '/docs/system-analysis', steps: [
    s('intro', 'bars', 'orange'), s('load', 'upload'), s('channels', 'plug', 'amber'), s('estimate', 'sliders', 'orange'), s('read', 'chart'), s('mdof', 'bars', 'amber'),
  ] },
  { id: 'daq', path: '/data-acquisition', doc: '/docs/data-acquisition', steps: [
    s('intro', 'mic'), s('setup', 'sliders', 'orange'), s('calibrate', 'gauge', 'amber'), s('record', 'wave'), s('review', 'check', 'orange'),
  ] },
  { id: 'aural', path: '/audio-preparation', doc: '/docs/audio-preparation', steps: [
    s('intro', 'headphones'), s('audio', 'upload'), s('scene', 'scene', 'orange'), s('listen', 'play', 'amber'),
  ] },
  { id: 'jury', path: '/listening-test', doc: '/docs/listening-test', steps: [
    s('intro', 'list'), { ...s('build', 'sliders', 'orange'), account: true }, s('apply', 'users', 'amber'), s('results', 'bars', 'orange'), s('save', 'save'),
  ] },
]

export const TOUR_IDS: TourId[] = TOURS.map((t) => t.id)

export function tourById(id: TourId): Tour | undefined {
  return TOURS.find((t) => t.id === id)
}

/** The tour of the page a path belongs to (a page and its sub-paths), or null. */
export function tourForPath(pathname: string): Tour | null {
  return TOURS.find((t) => pathname === t.path || pathname.startsWith(t.path + '/')) ?? null
}

export const titleKey = (id: TourId, step: TourStep) => `tour.${id}.${step.key}.title`
export const bodyKey = (id: TourId, step: TourStep, accounts = false) => `tour.${id}.${step.key}.body${accounts && step.account ? '.account' : ''}`

/** What this browser remembers: the tours already seen, and whether the user turned the automatic opening off. */
export interface TourMemory { seen: TourId[]; off: boolean }

export function parseMemory(raw: string | null): TourMemory {
  try {
    const v = JSON.parse(raw ?? '{}')
    const seen = Array.isArray(v?.seen) ? v.seen.filter((x: unknown): x is TourId => TOUR_IDS.includes(x as TourId)) : []
    return { seen: [...new Set<TourId>(seen)], off: v?.off === true }
  } catch {
    return { seen: [], off: false }
  }
}

/** Should the tour open by itself? Only once per tool, never when the user turned the cards off. */
export function shouldAutoOpen(mem: TourMemory, id: TourId): boolean {
  return !mem.off && !mem.seen.includes(id)
}

/** The card a key press leads to (null = close), for the arrows, Home, End and Escape. */
export function stepAfter(key: string, at: number, count: number): number | null | undefined {
  if (key === 'ArrowRight') return at + 1 < count ? at + 1 : null
  if (key === 'ArrowLeft') return Math.max(0, at - 1)
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'Escape') return null
  return undefined                       // not a key of the cards
}
