import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, ChevronRight, Circle, CircleDot, CirclePause, CircleHelp, ExternalLink, GitPullRequest, LayoutGrid, ListTree, Milestone } from 'lucide-react'
import clsx from 'clsx'
import { useLang, useT } from '../../i18n'
import { MODULES, PHASES, REPO, type Phase, type PhaseStatus } from './roadmap'
import { byArea, fetchIssues, issueUrl, itemStatus, MILESTONE_URL, NEW_ISSUE_URL, progress, prUrl, workingNow, type AreaEntry, type AreaView, type ItemStatus, type LiveIssue } from './live'

type Live = { state: 'loading' } | { state: 'ok'; issues: LiveIssue[] } | { state: 'off' }

const PHASE_BADGE: Record<PhaseStatus, string> = {
  done: 'bg-teal/15 text-teal border-teal/40',
  next: 'bg-orange/15 text-orange border-orange/50',
  planned: 'bg-panel text-fg border-field',
  continuous: 'bg-amber/10 text-amber border-amber/40',
  later: 'bg-panel text-muted border-field',
}

const ITEM_ICON: Record<ItemStatus, { Icon: typeof Circle; cls: string }> = {
  done: { Icon: CheckCircle2, cls: 'text-teal' },
  progress: { Icon: CircleDot, cls: 'text-orange animate-pulse' },
  decision: { Icon: CircleHelp, cls: 'text-amber' },
  blocked: { Icon: CirclePause, cls: 'text-muted' },
  open: { Icon: Circle, cls: 'text-muted' },
}

const ORDER: PhaseStatus[] = ['next', 'planned', 'continuous', 'later']

function A({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return <a href={href} target="_blank" rel="noreferrer" className={clsx('text-teal hover:underline', className)}>{children}</a>
}

function PhaseCard({ phase, live }: { phase: Phase; live: Map<number, LiveIssue> | null }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const p = progress(phase.items, phase.status, live)
  const pct = p.total ? Math.round((100 * p.done) / p.total) : 0
  return (
    <article className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3" data-testid={`phase-${phase.id}`}>
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-fg">{phase.title[lang]}</h3>
        <span className={clsx('text-[11px] px-2 py-0.5 rounded-full border', PHASE_BADGE[phase.status])}>{t(`rm.phase.${phase.status}`)}</span>
        <span className="ml-auto flex items-center gap-3 text-xs">
          {phase.version && phase.pr && <A href={prUrl(phase.pr)} className="flex items-center gap-1"><GitPullRequest size={13} aria-hidden="true" />v{phase.version} · #{phase.pr}</A>}
          {phase.milestone && <A href={MILESTONE_URL(phase.milestone)} className="flex items-center gap-1"><Milestone size={13} aria-hidden="true" />{t('rm.milestone')}</A>}
        </span>
      </header>
      <p className="text-sm text-muted">{phase.summary[lang]}</p>
      {phase.status !== 'done' && (
        <div className="flex items-center gap-2 text-xs text-muted" aria-label={t('rm.progress', { done: p.done, total: p.total })}>
          <div className="flex-1 h-1.5 rounded-full bg-panel overflow-hidden"><div className="h-full bg-teal" style={{ width: `${pct}%` }} /></div>
          <span>{p.done}/{p.total}</span>
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {phase.items.map((it) => {
          const st = itemStatus(it, phase.status, live)
          const { Icon, cls } = ITEM_ICON[st]
          return (
            <li key={it.id} className="flex items-start gap-2 text-sm">
              <Icon size={16} className={clsx('shrink-0 mt-0.5', cls)} aria-label={t(`rm.item.${st}`)} />
              <span className={clsx('flex-1 min-w-0', st === 'done' ? 'text-fg-soft' : 'text-fg')}>{it.title[lang]}</span>
              <span className="shrink-0 text-[11px] text-muted border border-field rounded px-1.5 py-px">{t(`rm.area.${it.area}`)}</span>
              {it.issue != null && <A href={issueUrl(it.issue)} className="shrink-0 text-xs tabular-nums w-9 text-right">#{it.issue}</A>}
            </li>
          )
        })}
      </ul>
    </article>
  )
}

type View = 'page' | 'phase'
const VIEW_KEY = 'pysqa.roadmapView'
const readView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'phase' ? 'phase' : 'page' } catch { return 'page' } }

/** In a page's card the page name in front of a title repeats the card's heading ("Teste de júri: ..."): leave it out. */
const withoutPrefix = (title: string, page?: string) => {
  if (!page || !title.toLowerCase().startsWith(`${page.toLowerCase()}: `)) return title
  const rest = title.slice(page.length + 2)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
const NEXT_SHOWN = 8

function ItemRow({ e, showPhase, page }: { e: AreaEntry; showPhase?: boolean; page?: string }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const { Icon, cls } = ITEM_ICON[e.status]
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon size={16} className={clsx('shrink-0 mt-0.5', cls)} aria-label={t(`rm.item.${e.status}`)} />
      <span className={clsx('flex-1 min-w-0', e.status === 'done' ? 'text-fg-soft' : 'text-fg')}>{withoutPrefix(e.item.title[lang], page)}</span>
      {showPhase && <span className={clsx('shrink-0 text-[11px] px-1.5 py-px rounded border', PHASE_BADGE[e.phase.status])}>{t(`rm.phase.${e.phase.status}`)}</span>}
      {e.item.issue != null && <A href={issueUrl(e.item.issue)} className="shrink-0 text-xs tabular-nums w-9 text-right">#{e.item.issue}</A>}
    </li>
  )
}

/** One page of the site: what comes next, what it does today and what was delivered (both folded). */
function AreaCard({ view }: { view: AreaView }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const mod = MODULES.find((m) => m.id === view.area)
  const name = mod ? t(mod.label) : t(`rm.areaName.${view.area}`)
  const working = view.next.filter((e) => e.status === 'progress').length
  const [all, setAll] = useState(false)
  const shown = all ? view.next : view.next.slice(0, NEXT_SHOWN)
  return (
    <article className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3" data-testid={`area-${view.area}`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold">{mod ? <Link to={mod.to} className="hover:text-teal">{name}</Link> : name}</h3>
        <span className="text-xs text-muted">{t('rm.page.count', { next: view.next.length, done: view.done.length })}</span>
        {working > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full border bg-orange/15 text-orange border-orange/50">{t('rm.page.working', { n: working })}</span>}
      </header>
      <div className="flex flex-col gap-1.5">
        <p className="eyebrow">{t('rm.page.next')}</p>
        {view.next.length === 0
          ? <p className="text-sm text-muted">{t('rm.page.none')}</p>
          : <ul className="flex flex-col gap-1.5">{shown.map((e) => <ItemRow key={e.item.id} e={e} showPhase page={name} />)}</ul>}
        {view.next.length > NEXT_SHOWN && (
          <button type="button" onClick={() => setAll(!all)} className="self-start text-xs text-teal hover:underline" aria-expanded={all} data-testid={`area-more-${view.area}`}>
            {all ? t('rm.page.less') : t('rm.page.more', { n: view.next.length - NEXT_SHOWN })}
          </button>
        )}
      </div>
      {mod && (
        <details className="group">
          <summary className="cursor-pointer list-none flex items-center gap-1 text-sm text-fg-soft hover:text-fg">
            <ChevronRight size={14} className="transition-transform group-open:rotate-90" aria-hidden="true" />{t('rm.page.today')}
          </summary>
          <ul className="mt-2 list-disc pl-5 flex flex-col gap-1 text-sm text-fg-soft marker:text-teal">{mod.features.map((f, i) => <li key={i}>{f[lang]}</li>)}</ul>
        </details>
      )}
      {view.done.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none flex items-center gap-1 text-sm text-fg-soft hover:text-fg">
            <ChevronRight size={14} className="transition-transform group-open:rotate-90" aria-hidden="true" />{t('rm.page.done', { n: view.done.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">{view.done.map((e) => <ItemRow key={e.item.id} e={e} page={name} />)}</ul>
        </details>
      )}
    </article>
  )
}

export default function RoadmapPage() {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const [live, setLive] = useState<Live>({ state: 'loading' })
  const [view, setViewState] = useState<View>(readView)
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ } }

  useEffect(() => {
    const ctl = new AbortController()
    fetchIssues(ctl.signal).then((issues) => setLive({ state: 'ok', issues }), () => { if (!ctl.signal.aborted) setLive({ state: 'off' }) })
    return () => ctl.abort()
  }, [])

  const byNumber = useMemo(() => (live.state === 'ok' ? new Map(live.issues.map((i) => [i.number, i])) : null), [live])
  const now = live.state === 'ok' ? workingNow(live.issues) : []
  const open = ORDER.flatMap((s) => PHASES.filter((p) => p.status === s))
  const done = PHASES.filter((p) => p.status === 'done').reverse()
  const areas = useMemo(() => byArea(PHASES, byNumber), [byNumber])

  const sections = [
    { id: 'agora', title: t('rm.now.title') },
    ...(view === 'page'
      ? [{ id: 'paginas', title: t('rm.pages.title') }]
      : [{ id: 'fases', title: t('rm.phases.title') }, { id: 'hoje', title: t('rm.today.title') }, { id: 'concluido', title: t('rm.done.title') }]),
    { id: 'registrar', title: t('rm.how.title') },
  ]

  return (
    <div className="flex-1 overflow-y-auto text-fg">
      <div className="px-4 py-6 lg:px-10 max-w-[1100px] mx-auto flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Milestone size={22} className="text-teal" aria-hidden="true" />
            <h1 className="text-2xl font-semibold">{t('nav.roadmap')}</h1>
          </div>
          <p className="text-sm text-fg-soft max-w-[75ch]">{t('rm.intro')}</p>
          <p className="text-xs text-muted" role="status" data-testid="roadmap-live">
            {live.state === 'loading' ? t('rm.live.loading') : live.state === 'ok' ? t('rm.live.ok') : t('rm.live.off')}
          </p>
          <nav aria-label={t('docs.onThisPage')} className="flex flex-wrap gap-2">
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                className="text-xs px-3 py-1.5 rounded-full border border-border text-fg-soft hover:border-teal hover:text-fg transition-colors">{s.title}</a>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t('rm.view.label')}>
            <span className="text-xs text-muted">{t('rm.view.label')}</span>
            {([['page', LayoutGrid], ['phase', ListTree]] as const).map(([v, Icon]) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} data-testid={`roadmap-view-${v}`}
                className={clsx('flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs transition-colors',
                  view === v ? 'border-teal bg-teal/15 text-fg' : 'border-border text-fg-soft hover:border-teal')}>
                <Icon size={14} aria-hidden="true" />{t(`rm.view.${v}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            {(Object.keys(ITEM_ICON) as ItemStatus[]).map((s) => {
              const { Icon, cls } = ITEM_ICON[s]
              return <span key={s} className="flex items-center gap-1"><Icon size={14} className={cls} aria-hidden="true" />{t(`rm.item.${s}`)}</span>
            })}
          </div>
        </header>

        <section id="agora" className="flex flex-col gap-3 scroll-mt-4">
          <h2 className="text-lg font-semibold">{t('rm.now.title')}</h2>
          <p className="text-sm text-muted max-w-[75ch]">{t('rm.now.help')}</p>
          {live.state === 'ok' && (now.length === 0
            ? <p className="text-sm text-fg-soft">{t('rm.now.none')}</p>
            : (
              <ul className="flex flex-col gap-1.5">
                {now.map((i) => (
                  <li key={i.number} className="flex items-center gap-2 text-sm">
                    {i.pr ? <GitPullRequest size={16} className="text-orange shrink-0" aria-label={t('rm.now.pr')} /> : <CircleDot size={16} className="text-orange shrink-0" aria-label={t('rm.item.progress')} />}
                    <A href={i.url} className="min-w-0 truncate text-fg hover:text-teal">{i.title}</A>
                    <span className="text-xs text-muted shrink-0">#{i.number}</span>
                  </li>
                ))}
              </ul>
            ))}
        </section>

        {view === 'page' && (
          <section id="paginas" className="flex flex-col gap-3 scroll-mt-4">
            <h2 className="text-lg font-semibold">{t('rm.pages.title')}</h2>
            <p className="text-sm text-muted max-w-[75ch]">{t('rm.pages.help')}</p>
            <div className="grid gap-4 md:grid-cols-2">
              {areas.map((a) => <AreaCard key={a.area} view={a} />)}
            </div>
          </section>
        )}

        {view === 'phase' && (<>
        <section id="fases" className="flex flex-col gap-3 scroll-mt-4">
          <h2 className="text-lg font-semibold">{t('rm.phases.title')}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {open.map((p) => <PhaseCard key={p.id} phase={p} live={byNumber} />)}
          </div>
        </section>

        <section id="hoje" className="flex flex-col gap-3 scroll-mt-4">
          <h2 className="text-lg font-semibold">{t('rm.today.title')}</h2>
          <p className="text-sm text-muted">{t('rm.today.help')}</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {MODULES.map((m) => (
              <article key={m.id} className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-2">
                <h3 className="text-base font-semibold"><Link to={m.to} className="hover:text-teal">{t(m.label)}</Link></h3>
                <ul className="list-disc pl-5 flex flex-col gap-1 text-sm text-fg-soft marker:text-teal">
                  {m.features.map((f, i) => <li key={i}>{f[lang]}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section id="concluido" className="flex flex-col gap-3 scroll-mt-4">
          <h2 className="text-lg font-semibold">{t('rm.done.title')}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {done.map((p) => <PhaseCard key={p.id} phase={p} live={byNumber} />)}
          </div>
        </section>
        </>)}

        <section id="registrar" className="flex flex-col gap-3 scroll-mt-4 rounded-xl border border-teal/40 bg-teal/5 p-4">
          <h2 className="text-lg font-semibold">{t('rm.how.title')}</h2>
          <p className="text-sm text-fg-soft max-w-[75ch]">{t('rm.how.text')}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            <a href={NEW_ISSUE_URL} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-teal text-dark font-medium hover:brightness-110">
              {t('rm.how.new')}<ExternalLink size={14} aria-hidden="true" />
            </a>
            <A href={`https://github.com/${REPO}/blob/main/CONTRIBUTING.md`} className="flex items-center gap-1.5 px-3 py-2">{t('rm.how.guide')}<ExternalLink size={14} aria-hidden="true" /></A>
            <A href={`https://github.com/${REPO}/blob/main/CHANGELOG.md`} className="flex items-center gap-1.5 px-3 py-2">{t('rm.how.changelog')}<ExternalLink size={14} aria-hidden="true" /></A>
          </div>
        </section>
      </div>
    </div>
  )
}
