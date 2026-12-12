import clsx from 'clsx'
import { useStore } from '../store/useStore'
import { useCompare } from '../hooks/useCompare'
import { useT } from '../i18n'
import { channelName, defaultSel, normalizeSel, sameSel, toggleViewChannel, MAX_VIEW_CHANNELS } from '../utils/channels'
import { AUDIO_EXT_RE } from '../utils/audioFormats'

/**
 * The channels of the files that have more than one (a binaural recording, a 16-channel measurement): per file, the one or two channels the
 * charts show and the channel the metrics are computed on. Shown for the selected file and for the files compared with it.
 */
export default function ChannelSection() {
  const t = useT()
  const cmp = useCompare()
  const files = useStore((s) => s.files)
  const channelSel = useStore((s) => s.channelSel)
  const setChannelSel = useStore((s) => s.setChannelSel)
  const rows = cmp.list.flatMap((c) => { const f = files.find((x) => x.audio_id === c.id); return f && f.channels > 1 ? [{ c, f }] : [] })
  if (!rows.length) return null

  const save = (id: string, n: number, next: ReturnType<typeof defaultSel>) => setChannelSel(id, sameSel(next, defaultSel(n)) ? null : next)
  const chip = 'min-w-[1.75rem] rounded border px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'

  return (
    <div className="space-y-3" data-testid="channel-section">
      {rows.map(({ c, f }) => {
        const n = f.channels
        const sel = normalizeSel(channelSel[f.audio_id], n)
        return (
          <div key={f.audio_id} className="space-y-1.5" data-testid="channel-row">
            <p className="flex items-center gap-1.5 text-[11px] text-slate-200" title={f.name}>
              {cmp.multi && <span className="font-semibold" style={{ color: c.color }}>{c.letter}</span>}
              <span className="min-w-0 flex-1 truncate">{f.name.replace(AUDIO_EXT_RE, '')}</span>
              <span className="shrink-0 text-muted">{t('pp.ch.count', { n })}</span>
            </p>
            <div>
              <p className="mb-1 text-[11px] text-muted">{t('pp.ch.show', { max: MAX_VIEW_CHANNELS })}</p>
              <div className="flex flex-wrap gap-1" role="group" aria-label={t('pp.ch.show', { max: MAX_VIEW_CHANNELS })}>
                {Array.from({ length: n }, (_, i) => {
                  const on = sel.view.includes(i)
                  return (
                    <button key={i} type="button" aria-pressed={on} data-testid="channel-chip"
                      onClick={() => save(f.audio_id, n, toggleViewChannel(sel, i))}
                      className={clsx(chip, on ? 'border-teal/60 bg-teal/20 text-teal' : 'border-border bg-panel/60 text-muted hover:text-white')}>
                      {channelName(i, n)}
                    </button>
                  )
                })}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-muted">
              <span className="shrink-0">{t('pp.ch.metric')}</span>
              <select value={sel.metric} data-testid="channel-metric"
                onChange={(e) => save(f.audio_id, n, { ...sel, metric: Number(e.target.value) })}
                className="min-w-0 flex-1 rounded border border-border bg-panel px-1.5 py-1 text-[11px] text-slate-200">
                {Array.from({ length: n }, (_, i) => <option key={i} value={i}>{t('pp.ch.option', { name: channelName(i, n) })}</option>)}
              </select>
            </label>
          </div>
        )
      })}
      <p className="text-[11px] leading-snug text-muted">{t('pp.ch.help')}</p>
    </div>
  )
}
