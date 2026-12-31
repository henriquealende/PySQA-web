import { useMemo, useRef, useState } from 'react'
import { uncalibratedOthers } from '../utils/calibrationMix'
import { Upload, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { toast } from '../store/useToast'
import { useT, currentLocale } from '../i18n'
import { clearCalibration as apiClearCalibration, deleteAudio, measureCalibrator, type CalibratorMeasurement } from '../api/audioApi'
import { analysisFiles, calibratorFiles } from '../utils/fileRoles'
import { applyCalibration } from '../utils/applyCalibration'
import type { AudioFile } from '../types'
import { metricChannel } from '../utils/channelState'
import { AUDIO_ACCEPT, AUDIO_EXT_RE, AUDIO_EXTENSIONS, partitionByExtension } from '../utils/audioFormats'
import { reportRejectedFiles } from '../api/errors'
import { useBusyWhile } from '../store/useBusy'
import { messageOf } from '../api/errors'
import SensorPicker from './sensors/SensorPicker'
import SensorNote, { ExpiryNotice } from './sensors/SensorNote'
import { useSensors } from '../store/useSensors'
import { useSignedIn } from './account/AccountItemsButton'
import { useItemAction } from './account/useItemAction'
import { currentUses, todayText, useOfChoice, type Sensor, type SensorSnapshot } from '../utils/sensors'

const inputCls = 'w-full min-w-0 bg-panel border border-field rounded px-2 py-0.5 text-xs text-fg placeholder:text-muted/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'
const num = (s: string) => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) ? v : NaN }
const sens3 = (v: number) => String(Number(v.toPrecision(4)))

/**
 * Microphone calibration of the selected file (sensitivity in mV/Pa and the full-scale voltage of the recording chain), to one file or
 * to all of them (and to the files added later), typed or measured from a recording of an acoustic calibrator (94 / 114 dB SPL).
 * calibration_pa = fs_voltage * 1000 / sensitivity; the sensitivity from a calibrator is V_rms * 1000 / p_rms.
 */
export default function CalibrationSection({ onUpload }: { onUpload: (files: File[], opts?: { role?: 'calibrator' }) => Promise<AudioFile[]> }) {
  const t = useT()
  const locale = currentLocale()
  const { sessionId, files: allFiles, selectedId, calibrations, fsVoltages, calibrateNew, setCalibration, setCalibrateNew, removeFile, sensorUses } = useStore()
  const files = useMemo(() => analysisFiles(allFiles), [allFiles])               // "all files" means the analysis files
  const calibrators = useMemo(() => calibratorFiles(allFiles), [allFiles])        // recordings of a calibrator, listed apart
  const [sens, setSens] = useState('')
  const [fsv, setFsv] = useState('1')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.calibration'))

  const [src, setSrc] = useState<string>('')
  const [preset, setPreset] = useState<'94' | '114' | 'other'>('94')
  const [level, setLevel] = useState('94')
  const [freq, setFreq] = useState('1000')
  const [meas, setMeas] = useState<CalibratorMeasurement | null>(null)
  const [measErr, setMeasErr] = useState('')
  const [lastOne, setLastOne] = useState<{ s: number; v: number; sensor: SensorSnapshot | null } | null>(null)   // #146: values of the last "This file only"
  const fileInput = useRef<HTMLInputElement>(null)
  // #401: the sensor chosen in the list. It only fills the fields; the file keeps a copy of it when the values applied are its own
  const [chosenId, setChosenId] = useState('')
  const signedIn = useSignedIn()
  const chosen = useSensors((st) => st.sensors.find((x) => x.id === chosenId)) ?? null
  const update = useItemAction()

  if (!selectedId) return null
  const current = calibrations[selectedId] ?? null
  const currentFs = fsVoltages[selectedId] ?? 1
  const selName = files.find(f => f.audio_id === selectedId)?.name.replace(AUDIO_EXT_RE, '') ?? ''
  const srcId = allFiles.some(f => f.audio_id === src) ? src : selectedId
  const levelDb = preset === 'other' ? num(level) : Number(preset)

  const validInput = () => {
    const s = num(sens), v = num(fsv)
    if (!(s > 0) || !(v > 0)) { setError(t('pp.page.calPositive')); return null }
    setError('')
    return { s, v }
  }

  /** Give the calibration to `ids`; `all` also remembers it for the files that come later when that option is on. */
  const apply = async (ids: string[], s: number, v: number, all: boolean, sensor: SensorSnapshot | null = signedIn ? chosen : null) => {
    setBusy(true); setError('')
    try {
      const failed = await applyCalibration(sessionId, ids, s, v, sensor)
      if (calibrateNew && all) setCalibrateNew(later(s, v, sensor))
      if (failed.length) toast.error(t('pp.cal.someFailed', { n: failed.length }))
      else toast.success(all && ids.length > 1 ? t('pp.cal.appliedAll', { n: ids.length }) : t('pp.page.calApplied'))
    } finally { setBusy(false) }
  }

  const setOne = async () => { const x = validInput(); if (x) { await apply([selectedId], x.s, x.v, false); setSens(''); setLastOne({ ...x, sensor: signedIn ? chosen : null }) } }
  const setAll = async () => { const x = validInput(); if (x) { await apply(files.map(f => f.audio_id), x.s, x.v, true); setSens(''); setLastOne(null) } }
  /** The values for the files added later, with the sensor when they are its own. */
  const later = (s: number, v: number, sensor: SensorSnapshot | null) => {
    const use = useOfChoice(sensor, s, v)[0]
    return { sensitivityMvPa: s, fsVoltage: v, ...(use ? { sensor: use.sensor } : {}) }
  }
  const uses = currentUses(sensorUses[selectedId], current, currentFs)

  const choose = (sensor: Sensor | null) => {
    setChosenId(sensor?.id ?? '')
    if (!sensor) return
    setSens(String(sensor.sensitivity)); setFsv(String(sensor.fsVoltage)); setError(''); setMeas(null)
  }
  /** After a measurement with a calibrator: the chosen sensor takes the new sensitivity and today's date, when asked. */
  const updateSensor = () => {
    if (!chosen || !meas) return
    const next: Sensor = { ...chosen, sensitivity: meas.sensitivity_mv_pa, fsVoltage: meas.fs_voltage, calibratedOn: todayText() }
    void update.run(async () => {
      await useSensors.getState().change((list) => list.map((x) => (x.id === next.id ? next : x)))
      setSens(String(next.sensitivity)); setFsv(String(next.fsVoltage))
      toast.success(t('sens.updated', { name: next.name }))
    })
  }

  // #146: after "This file only", the files still without a calibration can take the same values in one click
  const others = uncalibratedOthers(files.map(f => f.audio_id), selectedId, calibrations)
  const several = files.length > 1
  const clearOne = async () => {
    await apiClearCalibration(sessionId, selectedId)
    setCalibration(selectedId, null)
    toast.info(t('pp.page.calCleared'))
  }

  // "also to the files added later" needs numbers to apply: the ones typed, or else the selected file's own
  const laterValues = () => {
    const s = num(sens), v = num(fsv)
    if (s > 0 && v > 0) return later(s, v, signedIn ? chosen : null)
    const kept = uses.find((u) => u.channel == null)
    return current != null ? { sensitivityMvPa: current, fsVoltage: currentFs, ...(kept ? { sensor: kept.sensor } : {}) } : null
  }
  const toggleLater = (on: boolean) => {
    if (!on) { setCalibrateNew(null); return }
    const x = laterValues()
    if (x) setCalibrateNew(x)
    else setError(t('pp.cal.laterNeedsValue'))
  }

  const measure = async () => {
    const f = num(freq), v = num(fsv)
    if (!(levelDb > 0) || !(f > 0) || !(v > 0)) { setMeasErr(t('pp.cal.fromCalBad')); return }
    setBusy(true); setMeasErr(''); setMeas(null)
    try { setMeas(await measureCalibrator(sessionId, srcId, { levelDb, freqHz: f, fsVoltage: v, channel: metricChannel(srcId) })) }
    catch (e: any) { setMeasErr(messageOf(e)) }
    finally { setBusy(false) }
  }

  const upload = async (list: FileList | null) => {
    const { ok, rejected } = partitionByExtension(Array.from(list ?? []), AUDIO_EXTENSIONS)
    reportRejectedFiles(rejected)
    const wavs = ok.slice(0, 1)
    if (!wavs.length) return
    const up = await onUpload(wavs, { role: 'calibrator' })     // not an analysis file: kept out of the list, Batch and the exports
    if (up[0]) { setSrc(up[0].audio_id); setMeas(null); setMeasErr('') }
    if (fileInput.current) fileInput.current.value = ''
  }

  const removeCalibrator = async (id: string) => {
    try { await deleteAudio(sessionId, id) } catch { /* the server may have forgotten it already */ }
    removeFile(id)
    if (src === id) { setSrc(''); setMeas(null) }
  }

  const showCurrent = current != null
  return (
    <>
      {showCurrent ? (
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-teal flex-1" data-testid="cal-current">
            {sens3(current)} mV/Pa{currentFs !== 1 ? ` · ${t('pp.cal.fsShort', { v: sens3(currentFs) })}` : ''} ✓
          </span>
          <button onClick={clearOne} className="text-[11px] text-muted hover:text-red-400 transition-colors">{t('pp.page.clear')}</button>
        </div>
      ) : (
        <p className="text-[11px] text-amber-300" data-testid="cal-current">{t('pp.cal.none')}</p>
      )}
      {uses.map((u) => <SensorNote key={u.channel ?? -1} sensor={u.sensor} channel={u.channel} />)}

      <SensorPicker quantities={['pressure']} value={chosenId} onChoose={choose} signInHint />
      {signedIn && chosen && !uses.some((u) => u.sensor.name === chosen.name) && <ExpiryNotice sensor={chosen} />}
      {signedIn && chosen && sens !== '' && !useOfChoice(chosen, num(sens), num(fsv)).length && (
        <p className="text-[11px] text-amber-300" data-testid="sensor-differs">{t('sens.differs')}</p>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <label className="text-[11px] text-muted space-y-0.5">
          <span>{t('pp.cal.sens')}</span>
          <input type="number" inputMode="decimal" placeholder="mV/Pa" aria-label={t('pp.page.micCal')} data-testid="cal-sens"
            value={sens} onChange={e => { setSens(e.target.value); setError('') }} className={inputCls} />
        </label>
        <label className="text-[11px] text-muted space-y-0.5" title={t('pp.cal.fsTip')}>
          <span>{t('pp.cal.fs')}</span>
          <input type="number" inputMode="decimal" step="any" value={fsv} data-testid="cal-fs"
            onChange={e => { setFsv(e.target.value); setError(''); setMeas(null) }} className={inputCls} />
        </label>
      </div>
      {/* #146: with several files the main button calibrates them all; "This file only" is the exception, named as such */}
      <div className="flex flex-wrap gap-1.5">
        {several && (
          <button onClick={setAll} disabled={busy || !sens} className="btn btn-primary btn-sm flex-1 !px-2" data-testid="cal-all"
            title={t('pp.cal.allTip')}>{t('pp.cal.all', { n: files.length })}</button>
        )}
        <button onClick={setOne} disabled={busy || !sens} className={`btn ${several ? 'btn-secondary' : 'btn-primary'} btn-sm flex-1 !px-2`} data-testid="cal-one"
          title={several ? t('pp.cal.onlyThisTip', { name: selName }) : selName}>{several ? t('pp.cal.onlyThis') : t('pp.page.set')}</button>
      </div>
      {lastOne && others.length > 0 && (
        <p className="text-[11px] text-amber-300 flex flex-wrap items-center gap-x-1.5" data-testid="cal-others">
          <span>{t(others.length === 1 ? 'pp.cal.othersOne' : 'pp.cal.othersMany', { n: others.length })}</span>
          <button type="button" disabled={busy} onClick={() => void apply(others, lastOne.s, lastOne.v, false, lastOne.sensor).then(() => setLastOne(null))}
            className="underline hover:text-fg">{t('pp.cal.othersApply')}</button>
        </p>
      )}
      <label className="flex items-start gap-2 text-[11px] text-muted cursor-pointer">
        <input type="checkbox" className="mt-0.5 accent-teal" checked={calibrateNew != null} onChange={e => toggleLater(e.target.checked)} data-testid="cal-later" />
        <span>{calibrateNew
          ? t('pp.cal.laterOn', { s: sens3(calibrateNew.sensitivityMvPa) })
          : t('pp.cal.later')}</span>
      </label>
      {error && <p className="text-[11px] text-red-400">{error}</p>}
      <p className="text-[11px] leading-snug text-muted">{t('pp.page.calHelp')}</p>

      <details className="rounded border border-border bg-panel/40 px-2 py-1.5 group" data-testid="cal-calibrator">
        <summary className="cursor-pointer text-[11px] font-semibold text-fg select-none">{t('pp.cal.fromCal')}</summary>
        <div className="mt-2 space-y-2">
          <p className="text-[11px] leading-snug text-muted">{t('pp.cal.fromCalHelp')}</p>
          <div className="space-y-0.5">
            <span className="text-[11px] text-muted">{t('pp.cal.fromFile')}</span>
            <div className="flex gap-1">
              <select value={srcId} onChange={e => { setSrc(e.target.value); setMeas(null) }} className={inputCls} aria-label={t('pp.cal.fromFile')} data-testid="cal-src">
                {calibrators.length > 0 && (
                  <optgroup label={t('pp.cal.calRecordings')}>
                    {calibrators.map(f => <option key={f.audio_id} value={f.audio_id}>{f.name.replace(AUDIO_EXT_RE, '')}</option>)}
                  </optgroup>
                )}
                <optgroup label={t('pp.cal.analysisFiles')}>
                  {files.map(f => <option key={f.audio_id} value={f.audio_id}>{f.name.replace(AUDIO_EXT_RE, '')}</option>)}
                </optgroup>
              </select>
              <label className="btn btn-secondary btn-sm !px-2 cursor-pointer" title={t('pp.cal.upload')}>
                <Upload size={13} aria-hidden="true" /><span className="sr-only">{t('pp.cal.upload')}</span>
                <input ref={fileInput} type="file" accept={AUDIO_ACCEPT} className="hidden" onChange={e => void upload(e.target.files)} data-testid="cal-upload" />
              </label>
            </div>
          </div>
          {calibrators.length > 0 && (
            <div className="space-y-0.5" data-testid="cal-recordings">
              <span className="text-[11px] text-muted">{t('pp.cal.calRecordings')}</span>
              <ul className="space-y-0.5">
                {calibrators.map(f => (
                  <li key={f.audio_id} className="flex items-center gap-1.5 rounded border border-border bg-panel px-2 py-1 text-[11px]">
                    <button onClick={() => { setSrc(f.audio_id); setMeas(null) }} aria-pressed={srcId === f.audio_id} title={f.name}
                      className={`min-w-0 flex-1 truncate text-left ${srcId === f.audio_id ? 'text-teal' : 'text-fg hover:text-fg'}`}>
                      {f.name.replace(AUDIO_EXT_RE, '')}
                    </button>
                    <span className="shrink-0 text-muted tabular-nums">{f.duration_s.toFixed(1)} s</span>
                    <button onClick={() => void removeCalibrator(f.audio_id)} aria-label={t('pp.list.remove')} title={t('pp.list.remove')}
                      className="shrink-0 rounded p-0.5 text-muted hover:bg-red-400/10 hover:text-red-400 transition-colors">
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <label className="text-[11px] text-muted space-y-0.5">
              <span>{t('pp.cal.level')}</span>
              <select value={preset} onChange={e => { const p = e.target.value as typeof preset; setPreset(p); if (p !== 'other') setLevel(p); setMeas(null) }} className={inputCls} data-testid="cal-preset">
                <option value="94">94 dB SPL</option>
                <option value="114">114 dB SPL</option>
                <option value="other">{t('pp.cal.otherLevel')}</option>
              </select>
            </label>
            <label className="text-[11px] text-muted space-y-0.5">
              <span>{t('pp.cal.freq')}</span>
              <input type="number" inputMode="decimal" step="any" value={freq} onChange={e => { setFreq(e.target.value); setMeas(null) }} className={inputCls} data-testid="cal-freq" />
            </label>
            {preset === 'other' && (
              <label className="col-span-2 text-[11px] text-muted space-y-0.5">
                <span>{t('pp.cal.customLevel')}</span>
                <input type="number" inputMode="decimal" step="any" value={level} onChange={e => { setLevel(e.target.value); setMeas(null) }} className={inputCls} />
              </label>
            )}
          </div>
          <button onClick={measure} disabled={busy} className="btn btn-secondary btn-sm w-full" data-testid="cal-measure">{t('pp.cal.measure')}</button>
          {measErr && <p className="text-[11px] text-red-400">{measErr}</p>}
          {meas && (
            <div className="space-y-1.5" data-testid="cal-result">
              <p className="text-sm font-semibold text-teal tabular-nums">{sens3(meas.sensitivity_mv_pa)} mV/Pa</p>
              <p className="text-[11px] leading-snug text-muted">
                {t('pp.cal.measured', {
                  f: meas.measured_freq_hz.toLocaleString(locale, { maximumFractionDigits: 1 }),
                  d: meas.rms_dbfs.toLocaleString(locale, { maximumFractionDigits: 1 }),
                  a: meas.span_s[0].toLocaleString(locale), b: meas.span_s[1].toLocaleString(locale),
                })}
              </p>
              {meas.warnings.map((w, i) => <p key={i} className="text-[11px] leading-snug text-amber-300">{w}</p>)}
              {signedIn && chosen && chosen.unit === 'mV/Pa' && (chosen.sensitivity !== meas.sensitivity_mv_pa || chosen.calibratedOn !== todayText()) && (
                <button type="button" onClick={updateSensor} disabled={update.busy} data-testid="sensor-update"
                  className="btn btn-secondary btn-sm w-full !px-2 !whitespace-normal">{t('sens.update', { name: chosen.name })}</button>
              )}
              <div className="flex flex-col gap-1.5">
                <button onClick={() => void apply([selectedId], meas.sensitivity_mv_pa, meas.fs_voltage, false)} disabled={busy}
                  className="btn btn-primary btn-sm w-full !px-2" data-testid="cal-apply-one" title={selName}>{t('pp.cal.applyOne')}</button>
                <button onClick={() => void apply(files.map(f => f.audio_id), meas.sensitivity_mv_pa, meas.fs_voltage, true)} disabled={busy || files.length < 2}
                  className="btn btn-secondary btn-sm w-full !px-2" data-testid="cal-apply-all">{t('pp.cal.applyAll', { n: files.length })}</button>
              </div>
            </div>
          )}
        </div>
      </details>
    </>
  )
}
