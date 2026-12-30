/**
 * Every page of the app with its name, the sentence the header shows under it and its documentation, so the side
 * menu, the header, the tab title and the home page agree. `dev-tests/test_home.js` checks the routes and anchors.
 */
import { Activity, BarChart2, BookOpen, Headphones, Home, ListChecks, Mic, Milestone, Table2, UserRound, type LucideIcon } from 'lucide-react'

export interface PageInfo {
  path: string           // route; '/' matches only itself, the others also their sub-paths
  label: string          // i18n key of the name
  desc: string           // i18n key of the one-line description
  doc: string | null     // where its documentation is
  Icon: LucideIcon
}

export const HOME: PageInfo = { path: '/', label: 'nav.homePage', desc: 'hdr.desc.home', doc: '/docs/sobre', Icon: Home }

export const PAGES: PageInfo[] = [
  HOME,
  { path: '/data-acquisition',  label: 'nav.dataAcq',     desc: 'hdr.desc.daq',     doc: '/docs/data-acquisition',        Icon: Mic },
  { path: '/post-processing',   label: 'nav.postProc',    desc: 'hdr.desc.post',    doc: '/docs/post-processing',         Icon: Activity },
  { path: '/batch',             label: 'nav.batch',       desc: 'hdr.desc.batch',   doc: '/docs/post-processing#lote',    Icon: Table2 },
  { path: '/system-analysis',   label: 'nav.sysAnalysis', desc: 'hdr.desc.system',  doc: '/docs/system-analysis',         Icon: BarChart2 },
  { path: '/audio-preparation', label: 'nav.audioPrep',   desc: 'hdr.desc.aural',   doc: '/docs/audio-preparation',       Icon: Headphones },
  { path: '/listening-test',    label: 'nav.jury',        desc: 'hdr.desc.jury',    doc: '/docs/listening-test',          Icon: ListChecks },
  { path: '/roadmap',           label: 'nav.roadmap',     desc: 'hdr.desc.roadmap', doc: null,                            Icon: Milestone },
  // reached from the header and the phone menu, only when the server offers accounts (#381): not in the side menu
  { path: '/account',           label: 'nav.account',     desc: 'hdr.desc.account', doc: '/docs/privacidade',             Icon: UserRound },
  { path: '/docs',              label: 'nav.docs',        desc: 'hdr.desc.docs',    doc: null,                            Icon: BookOpen },
]

/** The page a path belongs to (null for an unknown path). */
export function pageFor(pathname: string): PageInfo | null {
  if (pathname === '/' || pathname === '') return HOME
  return PAGES.find((p) => p.path !== '/' && (pathname === p.path || pathname.startsWith(p.path + '/'))) ?? null
}
