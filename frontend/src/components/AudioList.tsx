import { Trash2, SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'
import { AudioFile } from '../types'
import { useStore } from '../store/useStore'
import { useT } from '../i18n'
import { AUDIO_EXT_RE } from '../utils/audioFormats'

interface Props {
  files: AudioFile[]
  selectedId: string | null
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onEdit: (id: string) => void
}

const sens3 = (v: number) => String(Number(v.toPrecision(3)))

function fmt(s: number) {
  const m = Math.floor(s / 60)
  const sec = (s % 60).toFixed(1).padStart(4, '0')
  return `${m}:${sec}`
}

export default function AudioList({ files, selectedId, onSelect, onRemove, onEdit }: Props) {
  const t = useT()
  const { calibrations, fsVoltages } = useStore()
  if (!files.length) return null

  return (
    <ul className="flex flex-col gap-1">
      {files.map((f) => {
        const active = f.audio_id === selectedId
        return (
          <li
            key={f.audio_id}
            onClick={() => onSelect(f.audio_id)}
            className={clsx(
              'group relative flex flex-col rounded px-3 py-2 cursor-pointer transition-colors border',
              active
                ? 'bg-teal/15 border-teal/40'
                : 'bg-panel border-border hover:border-teal/30 hover:bg-panel/80'
            )}
          >
            {/* Name */}
            <button type="button" aria-current={active || undefined} title={f.name} data-testid="file-name"
              className="min-w-0 self-stretch line-clamp-3 [overflow-wrap:anywhere] rounded pr-12 text-left text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
              {f.name.replace(AUDIO_EXT_RE, '')}
            </button>
            {/* Meta */}
            <span className="text-xs text-muted mt-0.5">
              {fmt(f.duration_s)} · {f.sample_rate / 1000} kHz · {f.channels === 1 ? 'Mono' : f.channels === 2 ? t('pp.list.stereo') : t('pp.list.channels', { n: f.channels })}
            </span>
            {/* What was done to it, from the original (#337) */}
            {!!f.history?.length && (
              <span data-testid="file-chain" className="mt-0.5 block pr-12 text-[11px] leading-snug text-fg-soft" title={t('pr.chain', { chain: f.history.join(' → ') })}>
                {f.history.map((h, i) => <span key={i} className="block truncate">{'→ '}{h}</span>)}
              </span>
            )}
            {/* Calibration state: the number a result depends on */}
            {calibrations[f.audio_id] != null ? (
              <span data-testid="cal-badge" title={t('pp.list.calTip', { s: sens3(calibrations[f.audio_id]!), v: sens3(fsVoltages[f.audio_id] ?? 1) })}
                className="mt-1 self-start inline-flex px-1.5 py-px rounded-full text-[11px] font-medium border border-teal/40 bg-teal/10 text-teal">
                {t('pp.list.cal', { s: sens3(calibrations[f.audio_id]!) })}
              </span>
            ) : (
              <span data-testid="cal-badge" title={t('pp.list.uncalTip')}
                className="mt-1 self-start inline-flex px-1.5 py-px rounded-full text-[11px] font-medium border border-amber-700/50 bg-amber-900/40 text-amber-300">
                {t('pp.list.uncal')}
              </span>
            )}

            {/* Processing is always in sight (#336); Remove waits for the pointer where there is one, and always shows on touch screens */}
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-row-reverse gap-1 [@media(hover:none)]:gap-2 [@media(hover:none)]:[&>button]:min-w-[32px] [@media(hover:none)]:[&>button]:justify-center [@media(hover:none)]:[&>button]:flex [@media(hover:none)]:[&>button]:items-center">
              <button aria-label={t('pp.list.processing')}
                className="p-1 rounded text-muted hover:text-teal hover:bg-teal/10 transition-colors"
                onClick={(e) => { e.stopPropagation(); onEdit(f.audio_id) }}
                title={t('pp.list.processing')}
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
              </button>
              <button aria-label={t('pp.list.remove')}
                className={clsx('p-1 rounded text-muted hover:text-red-400 hover:bg-red-400/10 transition',
                  '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100')}
                onClick={(e) => { e.stopPropagation(); onRemove(f.audio_id) }}
                title={t('pp.list.remove')}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
