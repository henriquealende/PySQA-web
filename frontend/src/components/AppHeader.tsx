/**
 * Header of every page (tablet and desktop; phones keep their own top bar): where you are (Home › page, with a
 * sentence about the page), the state of the session (files and calibration, microphone, server), the
 * documentation of the page, the language and one menu (account, settings, shortcuts, tutorial, event log).
 */
import { Link, useLocation } from 'react-router'
import { BookOpen, ChevronRight, FileAudio, Home, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useStore } from '../store/useStore'
import { analysisFiles } from '../utils/fileRoles'
import LanguageSwitch from './LanguageSwitch'
import { openSection } from './SideSection'
import { pageFor } from './pageInfo'
import { HeaderMenu } from './AppMenu'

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

export default function AppHeader({ wide, setWide }: { wide: boolean; setWide: (w: boolean) => void }) {
  const t = useT()
  const { pathname } = useLocation()
  const page = pageFor(pathname)
  const isHome = pathname === '/'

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

      {/* Actions: the documentation of the page, the language and one menu for the rest (#391) */}
      <div className="flex items-center gap-1 pl-2 border-l border-border">
        {page?.doc && !pathname.startsWith('/docs') && (
          <Link to={page.doc} title={t('hdr.pageDocs')} aria-label={t('hdr.pageDocs')} className="icon-btn icon-btn-ghost w-8 h-8">
            <BookOpen size={16} aria-hidden="true" />
          </Link>
        )}
        <LanguageSwitch className="hidden lg:inline-flex mx-1 [&>button]:px-2 [&>button]:text-xs" />
        <HeaderMenu wide={wide} setWide={setWide} />
      </div>
    </header>
  )
}
