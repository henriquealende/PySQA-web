import { BATCH_METRICS } from '../config'
import { FILE_COLORS, FILE_DASH, letterOf } from '../../../utils/compare'
import { serverLabel } from '../../../i18n/serverLabels'
import { blockDef, flowCharts, type FlowBlock, type FlowChart, type FlowResult } from '../../../utils/batchFlow'

type T = (key: string, vars?: Record<string, string | number>) => string

export const metricName = (key: string): string => BATCH_METRICS.find(m => m.key === key)?.label ?? key

/** The name of a block as the user reads it: "Filter", or the metric for a metric block. */
export function blockName(t: T, b: FlowBlock): string {
  if (b.type === 'metric') return metricName(String(b.params.key))
  return t('flow.block.' + b.type)
}

const opt = (t: T, v: unknown) => t('flow.o.' + String(v))

/** One line with the settings that matter, for the block's card. */
export function blockSummary(t: T, b: FlowBlock): string {
  const p = b.params
  switch (b.type) {
    case 'trim': return `${t('flow.f.start_s')} ${p.start_s} s · ${t('flow.f.end_cut_s')} ${p.end_cut_s} s`
    case 'gain': return `${Number(p.db) > 0 ? '+' : ''}${p.db} dB`
    case 'weighting': return p.curve === 'Z' ? 'Z (—)' : `${p.curve} · IEC 61672-1`
    case 'filter': return `${opt(t, p.kind)} · ${p.kind === 'bandpass' || p.kind === 'bandstop' ? `${p.f1}–${p.f2}` : p.f1} Hz · ${t('flow.f.order')} ${p.order} · ${t('flow.zeroPhase')}`
    case 'window': return p.kind === 'tukey' ? `${opt(t, 'tukey')} · ${p.fade_ms} ms` : opt(t, p.kind)
    case 'orders': return `${t('flow.f.cuts')}: ${p.cuts} · ${opt(t, p.rpm_source)}`
    case 'vk': return `${opt(t, p.mode)} ${p.orders} · ${p.bandwidth} Hz`
    case 'spectrum': return `Δf ${p.df} Hz · ${opt(t, p.window)}`
    case 'octave': return `${t('flow.f.weighting')} ${p.weighting} · IEC 61260-1`
    case 'envelope': return `${t('flow.f.lpf_hz')} ${p.lpf_hz} Hz`
    case 'metric': return p.x_rpm ? `${t('flow.block.metric')} · × RPM` : t('flow.block.metric')
  }
  return ''
}

/** Heavy blocks: the metrics the server measures in tens of seconds per minute of audio, and the order map. */
export const isHeavy = (b: FlowBlock): boolean =>
  b.type === 'vk' || (b.type === 'metric' && ['loudness_ecma', 'roughness_ecma', 'tonality_ecma', 'fluctuation_ecma', 'loudness_zwk', 'tonality_aures'].includes(String(b.params.key)))

export const GROUP_COLOR: Record<string, string> = {
  condition: 'bg-muted', dsp: 'bg-orange', orders: 'bg-amber', analysis: 'bg-teal', metric: 'bg-teal',
}
export const groupOf = (b: FlowBlock) => blockDef(b.type)?.group ?? 'analysis'

const TEXT: Record<string, string> = {
  'Spectrum': 'flow.c.spectrum', 'Level': 'flow.c.level', 'Frequency (Hz)': 'flow.c.freq', '1/3 octave': 'flow.c.octave', 'Band level': 'flow.c.band',
  'Envelope spectrum': 'flow.c.envSpec', 'Modulation frequency (Hz)': 'flow.c.modFreq', 'RPM': 'RPM', 'Order level': 'flow.c.orderLevel',
  'Overall': 'flow.c.overall', 'Order': 'flow.c.orderAxis', 'Overall level': 'flow.c.overallLevel', 'Time (s)': 'flow.c.time',
}

/** A label the server sent (always English) in the language of the page. */
export function serverText(t: T, text: string): string {
  if (!text) return text
  const k = TEXT[text]
  if (k) return k === 'RPM' ? 'RPM' : t(k)
  const m = /^Order (.+)$/.exec(text)
  if (m) return t('flow.c.order', { o: m[1] })
  return serverLabel(text, t) ?? text
}

/** A job's name in charts, columns, Excel and the report: the branch name the user gave, then the analysis (#181). */
export const jobLabel = (branch: string | undefined, analysis: string) => (branch?.trim() ? `${branch.trim()} · ${analysis}` : analysis)

/** The name of a single value (scalars of /api/flow/run). The statistics of a metric carry its own symbol from the server
 *  (N5, LAF5, Kmax...; #181); results saved before that say "N5" and "Max". */
export function scalarText(t: T, key: string, label: string): string {
  if (key === 'n5' && label) return label
  if (key === 'max') return label && label !== 'Max' ? label : t('flow.s.max')
  if (key === 'global') return label === 'Stationary N' ? t('flow.s.stationaryN') : label && label !== 'Global' ? label : t('flow.s.global')
  const m = /^order_(.+)_(max|rpm)$/.exec(key)
  if (m) return t(m[2] === 'max' ? 'flow.s.orderMax' : 'flow.s.orderRpm', { o: m[1] })
  const k = 'flow.s.' + key
  const v = t(k)
  return v === k ? label : v
}

/** The title of a result chart: the job's name, its branch when two jobs share a name, and the curve when the job has several. */
export function chartTitle(t: T, res: FlowResult, c: FlowChart): string {
  const job = res.jobs.find(j => j.id === c.jobId)
  const multi = res.jobs.filter(j => j.label === job?.label).length > 1
  const branch = multi && job ? ` (${t('flow.branch', { n: job.branchIndex + 1 })})` : ''
  const single = flowCharts(res).filter(x => x.jobId === c.jobId).length <= 1
  return `${job?.label ?? ''}${branch}${single ? '' : ` · ${serverText(t, c.title)}`}`
}

const PLOTLY_DASH: Record<string, string> = { solid: 'solid', dash: 'dash' }
/** Colour, dash and letter of the i-th file of the run; past 8 files the colours repeat dotted. */
export function fileStyle(i: number) {
  const slot = i % FILE_COLORS.length
  return { color: FILE_COLORS[slot], dash: i >= FILE_COLORS.length ? 'dot' : PLOTLY_DASH[FILE_DASH[slot]], letter: letterOf(i) }
}
