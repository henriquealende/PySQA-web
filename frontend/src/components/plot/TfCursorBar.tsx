import { X } from 'lucide-react'
import { useT } from '../../i18n'
import { delta, readAt, type Cursors, type TfGrid, type TfRead } from '../../utils/tfCursor'
import InfoTip from '../ui/InfoTip'

export const CURSOR_COLORS = ['#ffffff', '#5eead4'] as const

const fmtT = (t: number) => `${t.toFixed(3)} s`
const fmtF = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(0)} Hz`)
const fmtL = (l: number | null, u: string) => (l == null ? '—' : `${l.toFixed(1)} ${u}`)
const sign = (v: number, d: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`

export interface CursorFile { id: string; letter: string; color: string; short: string; grid: TfGrid | null; loading: boolean }

/** Readout of the two cursors: time, frequency and level of each, the difference 2 − 1, and (with compared files) the level of every file. */
export default function TfCursorBar({ cursors, active, onActive, onClear, files, shownId, unit, logF }: {
  cursors: Cursors; active: 0 | 1; onActive: (a: 0 | 1) => void; onClear: () => void
  files: CursorFile[]; shownId: string; unit: string; logF: boolean
}) {
  const t = useT()
  const shown = files.find((f) => f.id === shownId) ?? files[0]
  const reads = [readAt(shown?.grid, cursors[0], logF), readAt(shown?.grid, cursors[1], logF)] as [TfRead | null, TfRead | null]
  const d = delta(reads[0], reads[1])
  const any = cursors[0] || cursors[1]
  const multi = files.length > 1
  return (
    <div className="shrink-0 border-t border-border bg-surface/80 px-2 py-1 text-[11px] text-slate-300" data-testid="tf-cursors">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="eyebrow">{t('tfc.title')}</span>
        {[0, 1].map((k) => (
          <button key={k} onClick={() => onActive(k as 0 | 1)} aria-pressed={active === k}
            title={t('tfc.place', { n: k + 1 })} aria-label={t('tfc.place', { n: k + 1 })}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 ${active === k ? 'border-teal bg-teal/15' : 'border-border'}`}>
            <span className="h-2 w-2 rounded-full" style={{ background: CURSOR_COLORS[k] }} aria-hidden="true" />
            <span className="font-semibold">{k + 1}</span>
            {reads[k]
              ? <span className="font-mono">{fmtT(reads[k]!.t)} · {fmtF(reads[k]!.f)} · {fmtL(reads[k]!.level, unit)}</span>
              : <span className="text-slate-500">{cursors[k] ? t('tfc.outside') : t('tfc.empty')}</span>}
          </button>
        ))}
        {d && (
          <span className="font-mono" data-testid="tf-delta">
            Δ {sign(d.dt, 3)} s · {sign(d.df, 0)} Hz{d.octaves != null ? ` (${sign(d.octaves, 2)} ${t('tfc.oct')})` : ''} · {d.dL == null ? '—' : `${sign(d.dL, 1)} dB`}
          </span>
        )}
        {!any && <span className="text-slate-500">{t('tfc.hint')}</span>}
        <span className="ml-auto flex items-center gap-1">
          <InfoTip align="right">{t('tfc.tip')}</InfoTip>
          {any && (
            <button onClick={onClear} title={t('tfc.clear')} aria-label={t('tfc.clear')} className="rounded p-0.5 text-muted hover:text-white"><X size={13} /></button>
          )}
        </span>
      </div>
      {multi && any && (
        <table className="mt-1 font-mono" data-testid="tf-files">
          <thead><tr className="text-slate-500">
            <th className="pr-3 text-left font-normal">{t('tfc.file')}</th>
            {[0, 1].map((k) => cursors[k] && <th key={k} className="pr-3 text-right font-normal">{k + 1}</th>)}
            {cursors[0] && cursors[1] && <th className="text-right font-normal">Δ 2−1</th>}
          </tr></thead>
          <tbody>
            {files.map((f) => {
              const r = [readAt(f.grid, cursors[0], logF), readAt(f.grid, cursors[1], logF)]
              const dd = delta(r[0], r[1])
              return (
                <tr key={f.id} className={f.id === shownId ? 'text-slate-100' : ''}>
                  <td className="pr-3"><span style={{ color: f.color }}>{f.letter}</span> <span className="inline-block max-w-[10rem] truncate align-bottom">{f.short}</span></td>
                  {[0, 1].map((k) => cursors[k] && (
                    <td key={k} className="pr-3 text-right">{f.loading ? '…' : r[k] ? fmtL(r[k]!.level, unit) : '—'}</td>
                  ))}
                  {cursors[0] && cursors[1] && <td className="text-right">{f.loading || dd?.dL == null ? '—' : `${sign(dd.dL, 1)} dB`}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
