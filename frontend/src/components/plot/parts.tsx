import { Settings } from 'lucide-react'
import { useStore } from '../../store/useStore'
import { useT } from '../../i18n'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import BusyPanel from '../BusyPanel'

// ─── Helper components ───────────────────────────────────────────────────────
/** A chart being drawn (issue #103): the animated cube in the panel, the rest of the page stays usable. */
export function Spinner() {
  const t = useT()
  return <BusyPanel small label={t('plot.loading')} />
}

export function ErrorMsg({ msg }: { msg: string }) {
  return <div className="flex flex-1 items-center justify-center"><p className="text-xs text-red-400 max-w-sm text-center">{msg}</p></div>
}

export function SessionExpiredMsg() {
  const t = useT()
  const clearSession = useStore(s => s.clearSession)
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center px-4">
      <p className="text-xs text-amber-400 max-w-xs">{t('plot.expired')}</p>
      <button onClick={clearSession} className="btn btn-primary">
        {t('plot.clearReupload')}
      </button>
    </div>
  )
}

// Shown after the user cancels a slow calculation
export function CancelledPanel({ wasRunning, onRetry, onBack }: { wasRunning: boolean; onRetry: () => void; onBack: () => void }) {
  const t = useT()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center px-6 h-full">
      <p className="text-xs text-muted max-w-sm">
        {t('plot.cancelled.title')}{' '}
        {wasRunning
          ? t('plot.cancelled.running')
          : t('plot.cancelled.queued')}
      </p>
      <div className="flex gap-2">
        <button onClick={onRetry}
          className="btn btn-primary">
          {t('plot.cancelled.retry')}
        </button>
        <button onClick={onBack}
          className="px-3 py-1.5 text-xs text-muted hover:text-fg border border-border rounded transition-colors">
          {t('plot.cancelled.back')}
        </button>
      </div>
    </div>
  )
}

// Compare badge shown when a comparison file is active
export function CompareBadge({ name, color }: { name: string; color: string }) {
  return (
    <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px]"
      style={{ borderColor: color + '60', background: color + '15', color }}>
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
      {name.replace(AUDIO_EXT_RE, '')}
    </div>
  )
}

// ─── Settings helpers ────────────────────────────────────────────────────────
export function SettingsOverlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const t = useT()
  return (
    <div className="absolute inset-0 z-10 flex items-start justify-end pointer-events-none">
      <div className="pointer-events-auto mt-10 mr-2 w-64 bg-surface border border-border rounded-lg shadow-xl p-3 text-xs">
        <div className="flex items-center justify-between mb-2">
          <span className="font-semibold text-fg text-[11px] uppercase tracking-wider">{t('plot.settings')}</span>
          <button onClick={onClose} className="text-muted hover:text-fg transition-colors text-base leading-none">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
export function LabeledRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="text-muted w-24 shrink-0">{label}</span>
      <div className="flex-1">{children}</div>
    </div>
  )
}
export const inputCls  = 'w-full bg-panel border border-field rounded px-2 py-0.5 text-fg text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'
export const selectCls = 'w-full bg-panel border border-field rounded px-2 py-0.5 text-fg text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'

export function GearButton({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <button aria-label={t('plot.settings')} onClick={onClick} title={t('plot.settings')}
      className="absolute top-1 right-1 z-10 p-1 rounded text-muted hover:text-fg hover:bg-panel/80 transition-colors">
      <Settings size={13} />
    </button>
  )
}


export function ChartSwitch({ value, onChange }: { value: 'time' | 'freq'; onChange: (v: 'time' | 'freq') => void }) {
  const t = useT()
  return (
    <div className="sm:hidden px-2 shrink-0">
      <div className="seg seg-fill" role="group" aria-label={t('plot.normal.chartPick')}>
        <button onClick={() => onChange('time')} aria-pressed={value === 'time'}>{t('plot.normal.chartTime')}</button>
        <button onClick={() => onChange('freq')} aria-pressed={value === 'freq'}>{t('plot.normal.chartFreq')}</button>
      </div>
    </div>
  )
}


// ─── Bark scale badge ───────────────────────────────────────────────────────
export function BarkBadge({ isHMS }: { isHMS: boolean }) {
  return isHMS
    ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-900/40 text-purple-300 border border-purple-700/50">
        <span className="w-1.5 h-1.5 rounded-full bg-purple-400 inline-block" />
        Bark HMS (ECMA-418-2)
      </span>
    : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-900/40 text-sky-300 border border-sky-700/50">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 inline-block" />
        Bark (ISO 532-1)
      </span>
}

/** Shown beside the global value when the file has no microphone calibration (full scale is taken as 1 Pa). */
export function UncalibratedBadge({ level = false }: { level?: boolean }) {
  const t = useT()
  return (
    <span title={t(level ? 'plot.metric.uncalLevelTip' : 'plot.metric.uncalibratedTip')}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-900/40 text-amber-300 border border-amber-700/50 cursor-help">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
      {t(level ? 'plot.metric.uncalLevel' : 'plot.metric.uncalibrated')}
    </span>
  )
}


/** Switch between the channels shown, for the charts that draw one channel at a time (the spectrogram): "L" / "R", or "1" / "3" ... */
export function ChannelToggle({ channel, names, onChange }: { channel: number; names: string[]; onChange: (c: number) => void }) {
  const t = useT()
  return (
    <div className="absolute top-1 left-14 z-10 flex rounded border border-border overflow-hidden text-[11px]" role="group" aria-label={t('plot.channel.aria')}>
      {names.map((nm, c) => (
        <button key={c} onClick={() => onChange(c)} aria-pressed={channel === c}
          className={`px-2 py-0.5 transition-colors ${channel === c ? 'bg-teal/20 text-teal' : 'bg-panel/80 text-muted hover:text-fg'}`}>
          {nm}
        </button>
      ))}
    </div>
  )
}
