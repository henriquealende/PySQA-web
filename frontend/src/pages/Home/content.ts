/**
 * What the home page shows: one card per page of the app, the steps of a typical study and the quantities explained
 * for newcomers. Texts are i18n keys (`locales/{pt,en}/home.ts`); `dev-tests/test_home.js` checks that every route
 * exists in App.tsx, every documentation anchor exists and every reference sound exists on the server.
 */

/** Drawing used in place of a screenshot until real captures replace them (issue #65). */
export type ArtKind = 'record' | 'analyse' | 'batch' | 'frf' | 'aural' | 'jury' | 'docs' | 'roadmap'
export type Accent = 'teal' | 'orange' | 'amber'

export interface ModuleCard {
  id: string
  to: string            // route of the page
  title: string         // i18n key (the side menu's own label)
  art: ArtKind
  accent: Accent
  doc: string | null    // documentation page (`/docs/<doc>`), null for the documentation itself
  /** Optional screenshot (`public/home/<file>`); the drawing is shown while there is none. */
  image?: string
}

export const MODULES: ModuleCard[] = [
  { id: 'daq',     to: '/data-acquisition',  title: 'nav.dataAcq',     art: 'record',  accent: 'teal',   doc: 'data-acquisition' },
  { id: 'post',    to: '/post-processing',   title: 'nav.postProc',    art: 'analyse', accent: 'teal',   doc: 'post-processing' },
  { id: 'batch',   to: '/batch',             title: 'nav.batch',       art: 'batch',   accent: 'amber',  doc: 'post-processing' },
  { id: 'system',  to: '/system-analysis',   title: 'nav.sysAnalysis', art: 'frf',     accent: 'orange', doc: 'system-analysis' },
  { id: 'aural',   to: '/audio-preparation', title: 'nav.audioPrep',   art: 'aural',   accent: 'orange', doc: 'audio-preparation' },
  { id: 'jury',    to: '/listening-test',    title: 'nav.jury',        art: 'jury',    accent: 'amber',  doc: 'listening-test' },
  { id: 'docs',    to: '/docs/sobre',        title: 'nav.docs',        art: 'docs',    accent: 'teal',   doc: null },
  { id: 'roadmap', to: '/roadmap',           title: 'nav.roadmap',     art: 'roadmap', accent: 'amber',  doc: null },
]

/** A typical study, in order: each step opens the page where it is done. */
export interface Step { id: string; to: string; doc: string }
export const STEPS: Step[] = [
  { id: 'record',    to: '/data-acquisition',  doc: '/docs/data-acquisition' },
  { id: 'calibrate', to: '/post-processing',   doc: '/docs/post-processing#niveis' },
  { id: 'analyse',   to: '/post-processing',   doc: '/docs/post-processing#metricas' },
  { id: 'compare',   to: '/batch',             doc: '/docs/post-processing#lote' },
  { id: 'listen',    to: '/audio-preparation', doc: '/docs/audio-preparation' },
  { id: 'judge',     to: '/listening-test',    doc: '/docs/listening-test' },
]

/** Quantities of sound quality: what each one measures, its unit, the reference sound that defines it. */
export interface Quantity {
  id: string
  unit: string
  sound: string | null  // id of a reference sound (`GET /api/reference-sounds/<id>.wav`)
  doc: string           // documentation anchor
  accent: Accent
}
export const QUANTITIES: Quantity[] = [
  { id: 'loudness',    unit: 'sone',  sound: 'sone',  doc: '/docs/post-processing#m-loudness-iso',  accent: 'teal' },
  { id: 'sharpness',   unit: 'acum',  sound: 'acum',  doc: '/docs/post-processing#m-sharpness',     accent: 'orange' },
  { id: 'roughness',   unit: 'asper', sound: 'asper', doc: '/docs/post-processing#m-roughness',     accent: 'amber' },
  { id: 'fluctuation', unit: 'vacil', sound: 'vacil', doc: '/docs/post-processing#m-fluctuation',   accent: 'amber' },
  { id: 'tonality',    unit: 't.u.',  sound: 'tu',    doc: '/docs/post-processing#m-tonality-aures', accent: 'orange' },
  { id: 'level',       unit: 'dB(A)', sound: 'pink',  doc: '/docs/post-processing#m-levels',        accent: 'teal' },
]

export const ACCENT_HEX: Record<Accent, string> = { teal: '#50b89e', orange: '#ed693b', amber: '#ffa94d' }
