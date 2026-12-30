import { useEffect, useState } from 'react'
import ToastContainer from './ToastContainer'
import StatusBanner from './StatusBanner'
import MovedNotice from './MovedNotice'
import { canonicalFor } from '../utils/siteAddress'
import RecordingPage from '../pages/DataAcquisition/RecordingPage'
import { useStore } from '../store/useStore'
import { useFrfStore } from '../store/useFrfStore'
import Logo from './Logo'
import BusyOverlay from './BusyOverlay'
import { useBusy } from '../store/useBusy'
import LanguageSwitch from './LanguageSwitch'
import ThemeSwitch from './ThemeSwitch'
import AppHeader from './AppHeader'
import { EventLogHost } from './EventLog'
import TourHost from './TourHost'
import TrailPanel from './TrailPanel'
import TouchTips from './TouchTips'
import { EventBadge, PhoneMenu, useUnseenEvents } from './AppMenu'
import AccountHost, { LoginErrorNotice } from './account/AccountHost'
import LockedNotice from './account/LockedNotice'
import { pageFor } from './pageInfo'
import { useT } from '../i18n'
import { NavLink, Outlet, useLocation } from 'react-router'
import { Activity, Mic, BarChart2, Table2, BookOpen, Headphones, Home, ListChecks, Menu, Milestone, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import clsx from 'clsx'
import SiteFooter from './SiteFooter'

// AGPL-3.0 section 13: whoever uses the hosted service must be able to get the source of what runs.

type DaqState = 'idle' | 'monitoring' | 'recording'

const NAV = [
  { to: '/',                 label: 'nav.homePage',     Icon: Home },
  { to: '/data-acquisition', label: 'nav.dataAcq',      Icon: Mic },
  { to: '/post-processing',  label: 'nav.postProc',     Icon: Activity },
  { to: '/batch',            label: 'nav.batch',        Icon: Table2 },
  { to: '/system-analysis',  label: 'nav.sysAnalysis',  Icon: BarChart2 },
  { to: '/audio-preparation',  label: 'nav.audioPrep',    Icon: Headphones },
  { to: '/listening-test',   label: 'nav.jury',         Icon: ListChecks },
]

/** Pulsing dot on the Data Acquisition item while the microphone is open (also when you are on another page). */
function DaqDot({ state, className }: { state: DaqState; className?: string }) {
  const t = useT()
  if (state === 'idle') return null
  return (
    <span
      className={clsx('w-2 h-2 rounded-full animate-pulse', state === 'recording' ? 'bg-orange' : 'bg-amber', className)}
      title={state === 'recording' ? t('nav.recording') : t('nav.micOpen')}
    />
  )
}

const NAV_KEY = 'pysqa.nav.wide'
/** Expanded or collapsed: what the user chose last time, otherwise expanded on wide screens only. */
function initialWide() {
  try { const v = localStorage.getItem(NAV_KEY); if (v === '1' || v === '0') return v === '1' } catch { /* storage blocked */ }
  return window.innerWidth >= 1280
}

/** One entry of the side navigation. Expanded: icon + name. Collapsed: icon only (name as tooltip). */
function SideItem({ to, label, Icon, daqState, wide }: { to: string; label: string; Icon: typeof Mic; daqState?: DaqState; wide: boolean }) {
  const t = useT()
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={t(label)}
      aria-label={t(label)}
      className={({ isActive }) =>
        clsx(
          'relative flex items-center gap-3 h-11 px-3 rounded-lg text-sm font-medium transition-colors',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal',
          wide ? 'justify-start' : 'justify-center',
          isActive ? 'bg-teal/15 text-teal' : 'text-muted hover:bg-panel hover:text-fg'
        )
      }
    >
      <Icon size={19} className="shrink-0" aria-hidden="true" />
      {wide && <span className="truncate">{t(label)}</span>}
      {daqState && <DaqDot state={daqState} className={wide ? 'ml-auto' : 'absolute top-2 right-2'} />}
    </NavLink>
  )
}

export default function Layout() {
  const t = useT()
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuSettings, setMenuSettings] = useState(false)
  const unseenEvents = useUnseenEvents()
  useEffect(() => { if (!menuOpen) setMenuSettings(false) }, [menuOpen])
  const [wide, setWide] = useState(initialWide)
  const saveWide = (w: boolean) => { try { localStorage.setItem(NAV_KEY, w ? '1' : '0') } catch { /* storage blocked */ } setWide(w) }
  const toggleWide = () => saveWide(!wide)
  const daqState = useStore((s) => s.daqState)
  const serverWaking = useStore((s) => s.serverWaking)
  const frfBusy = useFrfStore((s) => s.busy)
  const [burst, setBurst] = useState(0)
  const anyBusy = useBusy((s) => s.tasks.length > 0)
  const logoState = daqState === 'recording' ? 'recording' : serverWaking || frfBusy || anyBusy ? 'working' : daqState === 'monitoring' ? 'monitoring' : 'idle'

  // Data Acquisition stays mounted once opened (it is only hidden on other pages), so a recording,
  // a take under review and the open microphone survive a visit to Post-Processing.
  const pathname = useLocation().pathname
  const pageKey = pageFor(pathname)?.label
  const isDaq = pathname.startsWith('/data-acquisition')
  useEffect(() => {
    document.title = pathname === '/' ? `PySQA · ${t('nav.tagline')}` : pageKey ? `${t(pageKey)} · PySQA` : 'PySQA'
  }, [pageKey, pathname, t])
  // One canonical URL per page, on the public addresses only (utils/siteAddress.ts)
  useEffect(() => {
    const href = canonicalFor(window.location.hostname, pathname)
    if (!href) return
    const link = document.head.appendChild(document.createElement('link'))
    link.rel = 'canonical'
    link.href = href
    return () => link.remove()
  }, [pathname])
  const [daqVisited, setDaqVisited] = useState(isDaq)
  useEffect(() => { if (isDaq) setDaqVisited(true) }, [isDaq])

  return (
    <div className="flex h-screen overflow-hidden bg-dark">
      {/* ── Side navigation (tablet and desktop) ─────────────────────── */}
      <aside className={clsx('hidden sm:flex flex-col shrink-0 bg-surface border-r border-border', wide ? 'w-60' : 'w-[4.5rem]')}>
        {/* Brand: the cube is the biggest thing here on purpose */}
        <button
          type="button"
          onClick={() => setBurst((b) => b + 1)}
          aria-label="PySQA"
          className="flex flex-col items-center gap-3 w-full px-3 pt-6 pb-5 border-b border-border [@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-3 [@media(max-height:700px)]:gap-1.5"
        >
          <Logo state={logoState} burst={burst} className={clsx('shrink-0', wide ? 'h-16 w-16 [@media(max-height:700px)]:h-10 [@media(max-height:700px)]:w-10' : 'h-12 w-12 [@media(max-height:700px)]:h-9 [@media(max-height:700px)]:w-9')} />
          {wide && (
            <span className="flex flex-col items-center gap-1.5 text-center" aria-hidden="true">
              <span className="font-semibold text-fg uppercase tracking-[0.14em] pl-[0.14em] text-xl leading-none">PySQA</span>
              <span className="text-xs text-muted leading-snug [@media(max-height:700px)]:hidden">{t('nav.tagline')}</span>
            </span>
          )}
        </button>

        {/* The middle part scrolls on a short window, so the bottom buttons are never cut off */}
        <nav className="flex flex-col gap-1.5 px-3 py-5 flex-1 min-h-0 overflow-y-auto [@media(max-height:700px)]:py-3" aria-label={t('nav.pages')}>
          {NAV.map(({ to, label, Icon }) => (
            <SideItem key={to} to={to} label={label} Icon={Icon} wide={wide} daqState={to === '/data-acquisition' ? daqState : undefined} />
          ))}
        </nav>

        <div className="flex flex-col gap-3 px-3 py-4 border-t border-border">
          <SideItem to="/roadmap" label="nav.roadmap" Icon={Milestone} wide={wide} />
          <SideItem to="/docs" label="nav.docs" Icon={BookOpen} wide={wide} />
          <button
            type="button"
            onClick={toggleWide}
            aria-expanded={wide}
            title={t(wide ? 'nav.collapse' : 'nav.expand')}
            aria-label={t(wide ? 'nav.collapse' : 'nav.expand')}
            className={clsx(
              'flex items-center gap-3 h-11 px-3 rounded-lg text-sm font-medium text-muted transition-colors hover:bg-panel hover:text-fg',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal',
              wide ? 'justify-start' : 'justify-center'
            )}
          >
            {wide ? <PanelLeftClose size={19} className="shrink-0" aria-hidden="true" /> : <PanelLeftOpen size={19} className="shrink-0" aria-hidden="true" />}
            {wide && <span className="truncate">{t('nav.collapse')}</span>}
          </button>
        </div>
      </aside>

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* ── Phone top bar ────────────────────────────────────────────── */}
        <header className="sm:hidden flex items-center h-14 bg-surface border-b border-border shrink-0">
          <button type="button" onClick={() => setBurst((b) => b + 1)} className="flex items-center gap-3 px-4 h-full" aria-label="PySQA">
            <Logo state={logoState} burst={burst} className="h-10 w-10 shrink-0" />
            <span className="font-bold text-teal tracking-wide text-xl" aria-hidden="true">PySQA</span>
          </button>
          {pageKey && <span className="text-sm text-muted truncate min-w-0 pl-3 border-l border-border" aria-current="page">{t(pageKey)}</span>}
          <div className="flex-1" />
          <button title={t('nav.menu')}
            className="relative p-2 mr-3 rounded text-muted hover:text-fg hover:bg-panel transition-colors"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={unseenEvents ? `${t('nav.menu')} · ${t('log.buttonN', { n: unseenEvents })}` : t('nav.menu')}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
            {!menuOpen && <EventBadge n={unseenEvents} className="absolute -top-0.5 -right-0.5" />}
          </button>
        </header>

        {menuOpen && (
          <div className="sm:hidden bg-surface border-b border-border px-3 py-3 flex flex-col gap-1.5 shrink-0 z-40 max-h-[calc(100dvh-3.5rem)] overflow-y-auto [&>*]:shrink-0" onClick={() => setMenuOpen(false)}>
            {!menuSettings && (
              <>
                {NAV.map(({ to, label, Icon }) => (
                  <SideItem key={to} to={to} label={label} Icon={Icon} wide daqState={to === '/data-acquisition' ? daqState : undefined} />
                ))}
                <SideItem to="/roadmap" label="nav.roadmap" Icon={Milestone} wide />
                <SideItem to="/docs" label="nav.docs" Icon={BookOpen} wide />
                <div onClick={(e) => e.stopPropagation()} className="self-start mt-2 flex flex-wrap gap-2">
                  <LanguageSwitch />
                  <ThemeSwitch />
                </div>
              </>
            )}
            <PhoneMenu settings={menuSettings} setSettings={setMenuSettings} close={() => setMenuOpen(false)} />
          </div>
        )}

        <AppHeader wide={wide} setWide={saveWide} />
        <StatusBanner />
        <MovedNotice />
        <LoginErrorNotice />
        <LockedNotice />

        {/* ── Page content ─────────────────────────────────────────────── */}
        <main className="flex flex-1 overflow-hidden">
          <Outlet />
          {daqVisited && (
            <div className={isDaq ? 'flex flex-1 overflow-hidden' : 'hidden'}>
              <RecordingPage active={isDaq} />
            </div>
          )}
        </main>
        {/* Post-Processing on a phone has it at the end of its column, so it takes no room from the chart */}
        <SiteFooter className={pathname.startsWith('/post-processing') ? 'hidden sm:flex' : 'flex'} />
      </div>
      <AccountHost />
      <ToastContainer />
      <BusyOverlay />
      <EventLogHost />
      <TourHost />
      <TrailPanel />
      <TouchTips />
    </div>
  )
}
