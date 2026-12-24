/**
 * The tables behind what is on screen, ready to export. Each view is rebuilt from the same
 * server endpoints the plots use (metrics are cached on the server, so this is cheap).
 */
import type {
  EnvelopeParams, FieldType, TonalityPrecision, MetricKey, Section, SpectrogramParams, SpectrumParams, ViewMode, OrderParams,
  WaveformData, SpectrumData, LoudnessMethod,
} from '../types'
import { metricLabel } from '../components/MetricSelector'
import { t as tr } from '../i18n'
import { selOf } from '../utils/channelState'
import type { ExportMeta, MetaRow } from './provenance'
import {
  fetchEnvelope, fetchMetric, fetchOctave, fetchOrders, fetchOrderVk, fetchSpectrogram, fetchSpectrum, fetchWaveform,
} from './audioApi'
import { DEFAULT_ORDERS } from '../store/useStore'
import { metricByRpm } from '../utils/orderMetric'

import { mergeSheets as mergeSheetsPure, type Column, type Sheet } from '../utils/mergeSheets'
import { messageOf } from './errors'
import { headlineOf, STAT_ORDER } from '../utils/headline'
import { letter as statLetter } from '../components/MetricStats'
export type { Column, Sheet }
export interface ExportData { label: string; sheets: Sheet[]; meta: ExportMeta }

/** A file of the export: A, the selected one, and the files compared with it. Each uses its own section. */
export interface ExportFile { audioId: string; name: string; letter: string; section: Section | null }

export interface ExportRequest {
  sessionId: string
  audioId: string
  files?: ExportFile[]          // the compared files, A first; without it only `audioId` is exported
  viewMode: ViewMode
  metricKey: MetricKey
  fieldType: FieldType
  loudnessMethod?: LoudnessMethod
  precision?: TonalityPrecision
  octaveWeighting: string
  spectrogramParams: SpectrogramParams
  spectrumParams?: SpectrumParams
  envelopeParams: EnvelopeParams
  orderParams?: OrderParams     // the Orders view (#45); absent: the defaults
  orderMetric?: MetricKey       // its Metric x RPM chart (#45 stage 2); absent or 'none': no such sheet
  section?: Section | null      // analyse only this part of the file (the waveform is always the whole file)
}

/** Rows of the longest column. */
export const rowCount = (sheet: Sheet) => Math.max(0, ...Object.values(sheet.columns).map((c) => c.length))

/** The server reduces long signals to the min and max of each bucket, interleaved: split them again. */
function splitMinMax(t: number[], y: number[]) {
  const time: number[] = [], lo: number[] = [], hi: number[] = []
  for (let i = 0; i + 1 < y.length; i += 2) { time.push(t[i]); lo.push(y[i]); hi.push(y[i + 1]) }
  return { time, lo, hi }
}

/** A file with two channels shown exports one set of columns per channel, tagged with the channel: (L) (R), or (1) (3) ... */
const tagged = (name: string, tag: string | null) => (tag ? `${name} (${tag})` : name)

function waveformSheet(wf: WaveformData): Sheet {
  const unit = wf.calibrated ? 'Pa' : tr('pp.export.fullScale')
  const chans = wf.channels && wf.channels.length > 1 ? wf.channels : [{ amplitude: wf.amplitude, name: wf.channel_name ?? '' }]
  const stereo = chans.length > 1
  const columns: Record<string, Column> = {}
  chans.forEach((c, i) => {
    const tag = stereo ? c.name : null
    if (wf.reduced) {
      const m = splitMinMax(wf.t, c.amplitude)
      if (i === 0) columns[tr('pp.export.colTime')] = m.time
      columns[tagged(tr('pp.export.colMinimum', { unit }), tag)] = m.lo
      columns[tagged(tr('pp.export.colMaximum', { unit }), tag)] = m.hi
    } else {
      if (i === 0) columns[tr('pp.export.colTime')] = wf.t
      columns[tagged(tr('pp.export.colAmplitude', { unit }), tag)] = c.amplitude
    }
  })
  return { id: 'waveform', name: tr('pp.export.sheetWaveform'), columns }
}

function spectrumSheet(sp: SpectrumData): Sheet {
  const unit = sp.unit ?? (sp.calibrated ? 'dB SPL re 20 µPa' : 'dBFS')
  const columns: Record<string, Column> = { [tr('pp.export.colFrequency')]: sp.freqs }
  if (sp.channels && sp.channels.length > 1) {
    sp.channels.forEach((c) => { columns[tr('pp.export.colChannel', { ch: c.name, unit })] = c.magnitude_db })
  } else {
    if (sp.peak_freqs) columns[Object.keys(columns)[0]] = sp.peak_freqs      // more lines than the export takes: each point at its maximum
    columns[tr('pp.export.colMagnitude', { unit })] = sp.magnitude_db
  }
  return { id: 'spectrum', name: tr('pp.export.sheetSpectrum'), columns }
}

const sectionRow = (section: Section | null): MetaRow =>
  [tr('pp.meta.section'), section ? tr('pp.meta.sectionValue', { a: section[0], b: section[1] }) : tr('pp.export.wholeFile')]

function spectrumRows(sp: SpectrumData): MetaRow[] {
  const u = sp.params
  if (!u) return []
  return [
    [tr('pp.meta.specScaling'), u.scaling === 'psd' ? tr('pp.meta.specScalingPsd') : tr('pp.meta.specScalingSpectrum')],
    [tr('pp.meta.specDf'), `${Number(u.df_hz.toPrecision(5))} Hz`],
    [tr('pp.meta.specWindow'), u.window],
    [tr('pp.meta.specAverages'), String(u.n_averages)],
    [tr('pp.meta.specOverlap'), `${u.overlap_pct} %`],
    [tr('pp.meta.specBlock'), u.single_block ? tr('pp.meta.samples', { n: u.nperseg }) + ' (1 FFT)' : tr('pp.meta.samples', { n: u.nperseg })],
    [tr('pp.meta.specPoints'), sp.reduction
      ? tr(sp.reduction.kind === 'mean' ? 'pp.meta.specReducedMean' : 'pp.meta.specReducedPeak', { lines: sp.reduction.lines, points: sp.reduction.points })
      : tr('pp.meta.specFull', { n: sp.freqs.length })],
  ]
}

/** The channels the numbers of the view come from (from 0): the one the metric used, or the ones the chart shows. Nothing for a mono file. */
function usedChannels(req: ExportRequest, aid: string): number[] | null {
  const sel = selOf(aid)
  if (!sel) return null
  if (req.viewMode === 'normal' && req.metricKey !== 'none') return [sel.metric]
  if (req.viewMode === 'spectrogram') return [sel.view[Math.min(Math.max(req.spectrogramParams.channel ?? 0, 0), sel.view.length - 1)]]
  if (req.viewMode === 'orders') return [sel.metric]
  return sel.view
}

async function buildSheets(req: ExportRequest, one: ExportFile | null = null): Promise<ExportData> {
  const data = await buildSheetsFor(req, one)
  const aid = one?.audioId ?? req.audioId
  const used = usedChannels(req, aid)
  return used ? { ...data, meta: { ...data.meta, channels: { [aid]: used } } } : data
}

async function buildSheetsFor(req: ExportRequest, one: ExportFile | null = null): Promise<ExportData> {
  const sid = req.sessionId
  const aid = one?.audioId ?? req.audioId
  const section = one ? one.section : req.section ?? null

  // A metric is open: its summary, its values by band and its time series
  if (req.viewMode === 'normal' && req.metricKey !== 'none') {
    const label = metricLabel(req.metricKey)
    const r = await fetchMetric(sid, aid, req.metricKey, req.fieldType, section, { precision: req.precision })
    if (r.error) throw new Error(r.error)
    // the headline the result card shows, by its name (#280): N5 or the stationary N of the ISO 532-1 loudness, else the global value
    const h = headlineOf(req.metricKey, r, req.loudnessMethod)
    const hName = h.kind === 'n5' ? tr('plot.metric.n5') : h.kind === 'nst' ? tr('plot.metric.nStationary') : tr('pp.export.colGlobal')
    const summary: Record<string, Column> = { [tr('pp.export.colMetric')]: [label], [hName]: [h.value] }
    if (h.kind === 'n5') summary[tr('plot.metric.nStationary')] = [r.global ?? null]
    Object.assign(summary, {
      [tr('pp.export.colUnit')]: [r.unit ?? ''], [tr('pp.export.colFieldType')]: [req.fieldType],
      [tr('pp.export.colSection')]: [section ? `${section[0]}-${section[1]} s` : tr('pp.export.wholeFile')],
      [tr('pp.export.colCalibrated')]: [r.calibrated === false ? tr('pp.export.no') : tr('pp.export.yes')],
    })
    const sheets: Sheet[] = [{ id: 'summary', name: tr('pp.export.sheetSummary'), columns: summary }]
    if (r.stats) {
      // the statistics over time the card and the statistics table show (N5 ... N95), so the spreadsheet has them too (#280)
      const L = statLetter(req.metricKey)
      const s = r.stats
      const names = [tr('plot.stats.mean'), tr('rep.min'), tr('rep.max'), ...STAT_ORDER.map((p) => `${L}${p}`)]
      const vals = [s.mean, s.min, s.max, ...STAT_ORDER.map((p) => s.exceeded?.[p] ?? null)]
      sheets.push({ id: 'stats', name: tr('pp.export.sheetStats'), columns: { [tr('pp.export.colStat')]: names, [`${label} (${r.unit ?? ''})`]: vals } })
    }
    if (r.x_axis && r.y_axis) {
      sheets.push({ id: 'byband', name: tr('pp.export.sheetByBand'), columns: { [r.x_label ?? 'x']: r.x_axis, [r.y_label ?? 'y']: r.y_axis } })
    }
    if (r.time_data) {
      sheets.push({ id: 'timevarying', name: tr('pp.export.sheetTimeVarying'), columns: { [tr('pp.export.colTime')]: r.time_data.t, [`${label} (${r.unit ?? ''})`]: r.time_data.values } })
    }
    const extra: MetaRow[] = [[tr('pp.meta.view'), label], sectionRow(section), [tr('pp.meta.fieldType'), tr(req.fieldType === 'diffuse' ? 'pp.meta.diffuse' : 'pp.meta.free')]]
    if (req.metricKey === 'loudness_zwk') extra.push([tr('pp.meta.loudnessStat'), tr(req.loudnessMethod === 'stationary' ? 'pp.meta.stationary' : 'pp.meta.timevarying')])
    if (req.metricKey === 'tonality_ecma') extra.push([tr('pp.meta.precision'), tr(req.precision === 'fast' ? 'pp.meta.fast' : 'pp.meta.exact')])
    if (r.binaural && r.ears) extra.push([tr('pp.meta.binaural'), tr('pp.meta.binauralValue', { l: r.ears.L, r: r.ears.R })])
    return { label, sheets, meta: { metric_key: req.metricKey, view: 'normal', extra } }
  }

  if (req.viewMode === 'spectrogram') {
    const d = await fetchSpectrogram(sid, aid, req.spectrogramParams, section)
    const columns: Record<string, Column> = { [tr('pp.export.colFrequency')]: d.f }
    const unit = d.unit ?? (d.calibrated ? 'dB SPL' : 'dBFS')      // every column is a level: say which one
    d.t.forEach((time, j) => { columns[`${time.toFixed(3)} s (${unit})`] = d.power_db.map((row) => row[j]) })
    const p = req.spectrogramParams
    const extra: MetaRow[] = [sectionRow(section), [tr('pp.meta.spectrogram'), tr('pp.meta.spectrogramValue', { nfft: p.nfft, overlap: p.overlap, window: p.window, dyn: p.dyn_range, unit })]]
    return { label: tr('pp.export.labelSpectrogram'), sheets: [{ id: 'spectrogram', name: tr('pp.export.sheetSpectrogram'), columns }], meta: { view: 'spectrogram', extra } }
  }

  if (req.viewMode === 'orders') {
    const p = req.orderParams ?? DEFAULT_ORDERS
    const d = await fetchOrders(sid, aid, p, section)
    const unit = d.unit
    const cutCols: Record<string, Column> = { [tr('pp.export.colRpm')]: d.rpm_axis }
    d.cuts.forEach((c) => { cutCols[tr('pp.export.colOrderLevel', { o: c.order, unit })] = c.level_db as Column })
    cutCols[tr('pp.export.colOverall', { unit })] = d.overall_db as Column
    const mapCols: Record<string, Column> = { [tr('pp.export.colRpm')]: d.rpm_axis }
    d.order_map.order.forEach((o, j) => { mapCols[`${o} (${unit})`] = d.order_map.level_db.map((row) => row[j]) as Column })
    const i = d.rpm_info
    const how = i.source === 'tacho'
      ? tr('pp.meta.ordersTacho', { ch: i.tacho_channel_name ?? '', ppr: i.ppr ?? 1, o: d.order_map.order_resolution, max: p.max_order, step: d.rpm_step })
      : tr('pp.meta.ordersSound', { order: i.ref_order ?? 1, lo: i.rpm_min ?? '', hi: i.rpm_max ?? '', o: d.order_map.order_resolution, max: p.max_order, step: d.rpm_step })
    // Metric x RPM (#45 stage 2): the chosen metric's time curve grouped by the RPM steps, as the view draws it
    const sheets: ExportData['sheets'] = []
    // Vold-Kalman (#45 stage 3): each cut order's level per RPM step from its envelope
    const vkd = await fetchOrderVk(sid, aid, p, section).catch(() => null)
    if (vkd) {
      const cols: Record<string, Column> = { [tr('pp.export.colRpm')]: vkd.rpm_axis }
      vkd.orders.forEach((o) => { cols[tr('pp.export.colVkLevel', { o: o.order, unit: vkd.unit })] = o.rpm_level_db as Column })
      cols[tr('pp.export.colOverall', { unit: vkd.unit })] = vkd.total_rpm_db as Column
      sheets.push({ id: 'vk', name: tr('pp.export.sheetVk'), columns: cols })
    }
    const om = req.orderMetric ?? 'none'
    if (om !== 'none') {
      const r = await fetchMetric(sid, aid, om, req.fieldType, section, { precision: req.precision }).catch(() => null)
      const td = r && !r.error ? r.time_data : undefined
      if (td && td.t.length > 1) {
        const b = metricByRpm(td.t, td.values, d.rpm_curve.t, d.rpm_curve.rpm, d.rpm_axis, d.rpm_step, r!.unit)
        const metric = metricLabel(om), mu = r!.unit ?? ''
        sheets.push({ id: 'metricrpm', name: tr('pp.export.sheetMetricRpm'), columns: {
          [tr('pp.export.colRpm')]: b.rpm, [tr('pp.export.colMetricMean', { metric, unit: mu })]: b.mean as Column,
          [tr('pp.export.colMetricMax', { metric, unit: mu })]: b.max as Column, [tr('pp.export.colCount')]: b.count } })
      }
    }
    return {
      label: tr('pp.export.labelOrders'),
      sheets: [
        { id: 'ordercuts', name: tr('pp.export.sheetOrderCuts'), columns: cutCols },
        ...sheets,
        { id: 'ordermap', name: tr('pp.export.sheetOrderMap'), columns: mapCols },
        { id: 'rpm', name: tr('pp.export.sheetRpm'), columns: { [tr('pp.export.colTime')]: d.rpm_curve.t, [tr('pp.export.colRpm')]: d.rpm_curve.rpm } },
      ],
      meta: { view: 'orders', extra: [sectionRow(section), [tr('pp.meta.orders'), how],
        ...(vkd ? [[tr('pp.meta.vk', { bw: vkd.bandwidth, poles: vkd.poles, how: vkd.joint ? tr('pp.meta.vkJoint', { n: vkd.sweeps }) : tr('pp.meta.vkSingle') }), vkd.orders.map((o) => o.order).join(', ')] as MetaRow] : [])] },
    }
  }

  if (req.viewMode === 'octave') {
    const d = await fetchOctave(sid, aid, req.octaveWeighting, section)
    const w = req.octaveWeighting
    const unit = d.calibrated
      ? (w === 'A' ? 'dB(A) SPL' : w === 'C' ? 'dB(C) SPL' : 'dB SPL re 20 µPa')
      : (w === 'A' ? 'dB(A)' : w === 'C' ? 'dB(C)' : 'dBFS')
    const chans = d.channels && d.channels.length > 1 ? d.channels : [{ levels_db: d.levels_db, name: d.channel_name ?? '' }]
    const columns: Record<string, Column> = { [tr('pp.export.colBandCentre')]: d.centres_hz }
    chans.forEach((c) => { columns[tagged(tr('pp.export.colRms', { unit }), chans.length > 1 ? c.name : null)] = c.levels_db })
    return {
      label: tr('pp.export.labelOctave'),
      sheets: [{ id: 'octave', name: tr('pp.export.sheetThirdOctave'), columns }],
      meta: { view: 'octave', extra: [sectionRow(section), [tr('pp.meta.weighting'), w === 'A' || w === 'C' ? w : 'Z (' + unit + ')']] },
    }
  }

  if (req.viewMode === 'envelope') {
    const d = await fetchEnvelope(sid, aid, req.envelopeParams, section)
    const chans = d.channels && d.channels.length > 1 ? d.channels : [{ signal: d.signal, envelope: d.envelope, f_env: d.f_env, env_spec_db: d.env_spec_db, name: d.channel_name ?? '' }]
    const stereo = chans.length > 1
    const sigCols: Record<string, Column> = {}
    const specCols: Record<string, Column> = {}
    chans.forEach((c, i) => {
      const tag = stereo ? c.name : null
      const env = d.reduced ? c.envelope.filter((_, k) => k % 2 === 0) : c.envelope   // the reduced envelope repeats each value twice
      if (d.reduced) {
        const m = splitMinMax(d.t, c.signal)
        if (i === 0) sigCols[tr('pp.export.colTime')] = m.time
        sigCols[tagged(tr('pp.export.colSignalMin'), tag)] = m.lo
        sigCols[tagged(tr('pp.export.colSignalMax'), tag)] = m.hi
      } else {
        if (i === 0) sigCols[tr('pp.export.colTime')] = d.t
        sigCols[tagged(tr('pp.export.colSignal'), tag)] = c.signal
      }
      sigCols[tagged(tr('pp.export.colEnvelope'), tag) + ` (${d.calibrated ? 'Pa' : 'FS'})`] = env
      if (i === 0) specCols[tr('pp.export.colFrequency')] = c.f_env
      specCols[tagged(tr('pp.export.colMagnitudeDb'), tag) + ` (${d.calibrated ? 'dB SPL' : 'dBFS'})`] = c.env_spec_db
    })
    return {
      label: tr('pp.export.labelEnvelope'),
      sheets: [
        { id: 'envelope', name: tr('pp.export.sheetEnvelope'), columns: sigCols },
        { id: 'envspectrum', name: tr('pp.export.sheetEnvSpectrum'), columns: specCols },
      ],
      meta: { view: 'envelope', extra: [sectionRow(section), [tr('pp.meta.envelope'), tr('pp.meta.envelopeValue', { ms: req.envelopeParams.smoothing_ms, lpf: req.envelopeParams.lpf_hz ? `${req.envelopeParams.lpf_hz} Hz` : '–' })]] },
    }
  }

  // Default view: waveform and spectrum
  const [wf, sp] = await Promise.all([fetchWaveform(sid, aid, undefined, section), fetchSpectrum(sid, aid, section, req.spectrumParams, undefined, true)])
  return { label: tr('pp.export.labelWaveSpec'), sheets: [waveformSheet(wf), spectrumSheet(sp)], meta: { view: 'spectrum', extra: [sectionRow(section), ...spectrumRows(sp)] } }
}

/** The tables of the view on screen. With a section, the analysis tables cover only that part. Several files: every file in the same tables. */
export async function buildExport(req: ExportRequest): Promise<ExportData> {
  const files = req.files && req.files.length > 1 ? req.files : null
  let data: ExportData
  if (!files) {
    data = await buildSheets(req)
  } else if (req.viewMode === 'spectrogram' || req.viewMode === 'orders') {
    data = await buildSheets(req, files[0])          // one spectrogram per time-frequency matrix: A's only (the view shows one file at a time)
  } else {
    // A must work; a compared file that cannot be calculated (a metric it refuses, for example) is left out and said so
    const tried = await Promise.all(files.map(async (f, i) => {
      try { return { file: f, built: await buildSheets(req, f) } } catch (e) { if (i === 0) throw e; return { file: f, built: null, error: messageOf(e) } }
    }))
    const parts = tried.filter((p): p is { file: ExportFile; built: ExportData } => !!p.built)
    const skipped = tried.filter((p) => !p.built)
    const sectionLabel = tr('pp.meta.section')
    const base = parts[0].built
    const extra: MetaRow[] = [
      ...(base.meta.extra ?? []).filter((r) => r[0] !== sectionLabel),
      [tr('pp.meta.comparison'), parts.map((p) => `${p.file.letter} = ${p.file.name}`).join('; ')],
      ...skipped.map((p): MetaRow => [tr('pp.meta.notExported', { letter: p.file.letter }), `${p.file.name}: ${(p as { error?: string }).error ?? ''}`]),
      ...parts.map((p): MetaRow => [`${sectionLabel} [${p.file.letter}]`, p.file.section ? tr('pp.meta.sectionValue', { a: p.file.section[0], b: p.file.section[1] }) : tr('pp.export.wholeFile')]),
    ]
    data = { label: base.label, sheets: mergeSheetsPure(tr('pp.export.colFile'), parts.map((p) => ({ file: p.file, sheets: p.built.sheets }))), meta: { ...base.meta, extra, ...(parts.some((p) => p.built.meta.channels) ? { channels: Object.assign({}, ...parts.map((p) => p.built.meta.channels ?? {})) } : {}) } }
  }
  const section = files ? null : req.section
  if (!section) return data
  return { ...data, label: tr('pp.export.labelSection', { label: data.label, a: section[0], b: section[1] }) }
}
