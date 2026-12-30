/**
 * Header of every page (tablet and desktop; phones keep their own top bar): where you are (Home › page, with a
 * sentence about the page), the state of the session (files and calibration, microphone, server), the
 * documentation of the page, the keyboard shortcuts on Post-Processing, the language and Settings.
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { BookOpen, ChevronRight, FileAudio, Home, Keyboard, Loader2, Settings } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useStore } from '../store/useStore'
import { usePrefs } from '../store/usePrefs'
import ThemeSwitch from './ThemeSwitch'
import { analysisFiles } from '../utils/fileRoles'
import LanguageSwitch from './LanguageSwitch'
import { openSection } from './SideSection'
import ShortcutsHelp from './ShortcutsHelp'
import { EventLogButton } from './EventLog'
import { TourButton } from './TourButton'
import { useTours } from '../store/useTours'
import { useNotices } from '../store/useNotices'
import { pageFor } from './pageInfo'
import { HeaderAccount } from './account/AccountMenu'

const chip = 'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-xs whitespace-nowrap transition-colors'

function FilesChip() {
  const t = useT()
  const files = useStore((s) => s.files)
  const calibrations = useStore((s) => s.calibrations)
  const list = analysisFiles(files)
  const n = list.length
  const cal = list.filter((f) => calibrations[f.audio_id] != null).length
  const label = n === 0 ? t('hdr.filesNone') : n === 1 ? t('hdr.files1') : t('hdr.files', { n })
  const calLabel = cal === 0 ? t('hdr.uncalibrated') : cal === 1 ? t('hdr.calibrated1') : t('hdr.calibrated', { n: cal })
  return (
    <Link to="/post-processing" title={t('hdr.filesTitle')} onClick={() => { if (cal < n) openSection('calibration') }} data-testid="hdr-files"
      className={clsx(chip, 'border-border text-muted hover:border-teal hover:text-fg')}>
      <FileAudio size={13} aria-hidden="true" />
      <span>{label}</span>
      {n > 0 && <span className={clsx('pl-1.5 border-l border-border', cal === n ? 'text-teal' : cal === 0 ? 'text-amber' : 'text-fg-soft')}>{calLabel}</span>}
    </Link>
  )
}

function LiveChips() {
  const t = useT()
  const daq = useStore((s) => s.daqState)
  const waking = useStore((s) => s.serverWaking)
  const restore = useStore((s) => s.restore)
  return (
    <>
      {daq !== 'idle' && (
        <Link to="/data-acquisition" className={clsx(chip, daq === 'recording' ? 'border-orange/60 text-orange' : 'border-amber/50 text-amber')}>
          <span className={clsx('w-2 h-2 rounded-full animate-pulse', daq === 'recording' ? 'bg-orange' : 'bg-amber')} aria-hidden="true" />
          {t(daq === 'recording' ? 'hdr.recording' : 'hdr.micOpen')}
        </Link>
      )}
      {(waking || restore) && (
        <span role="status" className={clsx(chip, 'border-amber/50 text-amber-300')}>
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          {t(waking ? 'hdr.waking' : 'hdr.restoring')}
        </span>
      )}
    </>
  )
}

function Seg<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] uppercase tracking-wider text-muted">{label}</span>
      <div role="group" aria-label={label} className="seg seg-fill">
        {options.map((o) => (
          <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>
        ))}
      </div>
    </div>
  )
}

function SettingsMenu({ wide, setWide }: { wide: boolean; setWide: (w: boolean) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const { motion, setMotion, startPage, setStartPage } = usePrefs()
  const nHidden = useNotices((s) => s.hidden.length + s.closed.length)
  const toursOff = useTours((s) => s.off)
  const nSeen = useTours((s) => s.seen.length)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button ref={btn} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog"
        title={t('hdr.settings')} aria-label={t('hdr.settings')} data-testid="hdr-settings"
        className={clsx('icon-btn icon-btn-ghost w-8 h-8', open && 'text-teal bg-panel')}>
        <Settings size={17} aria-hidden="true" className={clsx('transition-transform duration-300', open && 'rotate-45')} />
      </button>
      {open && (
        <div role="dialog" aria-label={t('set.title')}
          className="absolute right-0 top-full mt-2 w-80 z-50 rounded-xl border border-border bg-surface shadow-2xl p-4 flex flex-col gap-4 animate-in slide-in-from-bottom-2">
          <span className="text-sm font-semibold text-fg">{t('set.title')}</span>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.language')}</span>
            <LanguageSwitch className="seg-fill" />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.theme')}</span>
            <ThemeSwitch className="seg-fill" />
          </div>
          <div className="flex flex-col gap-1">
            <Seg label={t('set.motion')} value={motion} onChange={setMotion}
              options={[{ v: 'auto', label: t('set.motionAuto') }, { v: 'reduce', label: t('set.motionReduce') }]} />
            <p className="text-[11px] text-muted leading-snug">{t('set.motionHelp')}</p>
          </div>
          <Seg label={t('set.start')} value={startPage} onChange={setStartPage}
            options={[{ v: 'home', label: t('set.startHome') }, { v: 'post-processing', label: t('set.startPost') }]} />
          <Seg label={t('set.menu')} value={wide ? 'wide' : 'narrow'} onChange={(v) => setWide(v === 'wide')}
            options={[{ v: 'wide', label: t('set.menuWide') }, { v: 'narrow', label: t('set.menuNarrow') }]} />
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.notices')}</span>
            <button type="button" onClick={() => useNotices.getState().showHiddenAgain()} disabled={!nHidden} data-testid="set-notices"
              className="btn btn-ghost btn-sm justify-start border border-border disabled:opacity-50">
              {nHidden ? t('set.noticesShow', { n: nHidden }) : t('set.noticesNone')}
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            <Seg label={t('set.tours')} value={toursOff ? 'off' : 'auto'} onChange={(v) => useTours.getState().setOff(v === 'off')}
              options={[{ v: 'auto', label: t('set.toursAuto') }, { v: 'off', label: t('set.toursOff') }]} />
            <button type="button" onClick={() => useTours.getState().resetSeen()} disabled={!nSeen} data-testid="set-tours"
              className="btn btn-ghost btn-sm justify-start border border-border disabled:opacity-50">
              {nSeen ? t('set.toursReset', { n: nSeen }) : t('set.toursNone')}
            </button>
          </div>
          <p className="text-[11px] text-muted border-t border-border pt-3">{t('set.local')}</p>
        </div>
      )}
    </div>
  )
}

export default function AppHeader({ wide, setWide }: { wide: boolean; setWide: (w: boolean) => void }) {
  const t = useT()
  const { pathname } = useLocation()
  const page = pageFor(pathname)
  const isHome = pathname === '/'
  const [help, setHelp] = useState(false)

  return (
    <header className="relative z-30 hidden sm:flex items-center gap-3 h-14 px-4 lg:px-5 shrink-0 bg-surface/80 backdrop-blur border-b border-border" data-testid="app-header">
      {/* Where you are */}
      <nav aria-label={t('hdr.breadcrumb')} className="flex items-center gap-1.5 min-w-0">
        <Link to="/" title={t('nav.homePage')} aria-label={t('nav.homePage')}
          className={clsx('icon-btn w-8 h-8 shrink-0', isHome ? 'text-teal bg-teal/10' : 'icon-btn-ghost')}>
          <Home size={16} aria-hidden="true" />
        </Link>
        {page && !isHome && (
          <>
            <ChevronRight size={14} className="text-border shrink-0" aria-hidden="true" />
            <span className="flex items-center gap-2 min-w-0" aria-current="page">
              <page.Icon size={16} className="text-teal shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-fg truncate">{t(page.label)}</span>
            </span>
          </>
        )}
        {page && <span className="hidden xl:block text-xs text-muted truncate pl-3 ml-1 border-l border-border">{t(page.desc)}</span>}
      </nav>

      <div className="flex-1" />

      {/* State of the session */}
      <div className="hidden md:flex items-center gap-2">
        <LiveChips />
        <FilesChip />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 pl-2 border-l border-border">
        {page?.doc && !pathname.startsWith('/docs') && (
          <Link to={page.doc} title={t('hdr.pageDocs')} aria-label={t('hdr.pageDocs')} className="icon-btn icon-btn-ghost w-8 h-8">
            <BookOpen size={16} aria-hidden="true" />
          </Link>
        )}
        {pathname.startsWith('/post-processing') && (
          <button type="button" onClick={() => setHelp(true)} title={t('hdr.shortcuts')} aria-label={t('hdr.shortcuts')} className="icon-btn icon-btn-ghost w-8 h-8">
            <Keyboard size={16} aria-hidden="true" />
          </button>
        )}
        <TourButton />
        <EventLogButton />
        <LanguageSwitch className="hidden lg:inline-flex mx-1 [&>button]:px-2 [&>button]:text-xs" />
        <SettingsMenu wide={wide} setWide={setWide} />
        <HeaderAccount />
      </div>
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </header>
  )
}
