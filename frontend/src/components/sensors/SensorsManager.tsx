/**
 * The person's sensors (#401): list, add, edit, delete, CSV in and out. Used by the dialog of the calibration fields and
 * by My account.
 */
import { useEffect, useRef, useState } from 'react'
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import Chip from '../ui/Chip'
import InfoTip from '../ui/InfoTip'
import { useSensors } from '../../store/useSensors'
import { useItemAction } from '../account/useItemAction'
import { itemField } from '../account/SavedList'
import { downloadBlob } from '../../api/exportApi'
import { toast } from '../../store/useToast'
import {
  dateText, expiryOf, fromInputUnit, MAX_CSV_BYTES, MAX_FIELD, MAX_NAME, MAX_SENSORS, mergeSensors, newSensorId, parseSensor,
  parseSensorsCsv, SENSOR_KINDS, sensorsCsv, snapshotOf, todayText, unitOfKind, unitText,
  type InputUnit, type Sensor, type SensorKind,
} from '../../utils/sensors'
import { useLocale, useT } from '../../i18n'

const INPUT_UNITS: InputUnit[] = ['mV/Pa', 'mV/(m/s2)', 'mV/g', 'mV/N']
const inputUnitText = (u: InputUnit) => (u === 'mV/g' ? 'mV/g' : unitText(u))

interface Draft {
  id: string; name: string; kind: SensorKind; maker: string; model: string; serial: string
  sensitivity: string; unit: InputUnit; fs: string; date: string; months: string
}
const blank = (): Draft => ({ id: '', name: '', kind: 'microphone', maker: '', model: '', serial: '', sensitivity: '', unit: 'mV/Pa', fs: '1', date: '', months: '' })
const draftOf = (s: Sensor): Draft => ({
  id: s.id, name: s.name, kind: s.kind, maker: s.maker, model: s.model, serial: s.serial, sensitivity: String(s.sensitivity),
  unit: s.unit, fs: String(s.fsVoltage), date: s.calibratedOn, months: s.validityMonths ? String(s.validityMonths) : '',
})
const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))

function sensorOf(d: Draft): Sensor | null {
  const v = fromInputUnit(num(d.sensitivity), d.unit)
  return parseSensor({
    id: d.id || newSensorId(), name: d.name, kind: d.kind, maker: d.maker, model: d.model, serial: d.serial,
    sensitivity: v.value, unit: v.unit, fsVoltage: num(d.fs), calibratedOn: d.date, validityMonths: d.months.trim() ? num(d.months) : null,
  })
}

function Form({ start, before, onDone }: { start: Draft; before: Sensor | null; onDone: () => void }) {
  const t = useT()
  const { busy, run } = useItemAction()
  const [d, setD] = useState(start)
  const [error, setError] = useState('')
  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setError('') }
  const units = d.kind === 'other' ? INPUT_UNITS : d.kind === 'accelerometer' ? (['mV/(m/s2)', 'mV/g'] as InputUnit[]) : [unitOfKind(d.kind)!]
  const converted = d.unit === 'mV/g' && num(d.sensitivity) > 0 ? fromInputUnit(num(d.sensitivity), 'mV/g').value : null

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const made = sensorOf(d)
    if (!made || (d.months.trim() && made.validityMonths == null)) { setError(t('sens.form.invalid')); return }
    void run(async () => {
      let changedElsewhere = false, full = false
      await useSensors.getState().change((list) => {
        const i = list.findIndex((s) => s.id === made.id)
        // the sensor edited here was changed or deleted elsewhere meanwhile: ask, do not write over it
        if (before && (i < 0 || JSON.stringify(snapshotOf(list[i])) !== JSON.stringify(snapshotOf(before)))) { changedElsewhere = true; return list }
        if (i < 0 && list.length >= MAX_SENSORS) { full = true; return list }
        return i < 0 ? [...list, made] : list.map((s) => (s.id === made.id ? made : s))
      })
      if (changedElsewhere) { setError(t('sens.form.changedElsewhere')); return }
      if (full) { setError(t('sens.form.full', { n: MAX_SENSORS })); return }
      toast.success(t('sens.saved'))
      onDone()
    })
  }

  const label = 'flex flex-col gap-0.5 min-w-0 text-[11px] text-muted'
  const text = (key: 'name' | 'maker' | 'model' | 'serial', max: number) => (
    <label className={label}>
      <span>{t(`sens.form.${key}`)}</span>
      <input value={d[key]} maxLength={max} required={key === 'name'} onChange={(e) => set({ [key]: e.target.value })} className={itemField} data-testid={`sensor-${key}`} />
    </label>
  )
  return (
    <form onSubmit={save} noValidate className="grid grid-cols-2 gap-2" data-testid="sensor-form">
      <label className={label}>
        <span>{t('sens.form.kind')}</span>
        <select value={d.kind} className={itemField} data-testid="sensor-kind"
          onChange={(e) => { const kind = e.target.value as SensorKind; set({ kind, unit: unitOfKind(kind) ?? d.unit }) }}>
          {SENSOR_KINDS.map((k) => <option key={k} value={k}>{t(`sens.kind.${k}`)}</option>)}
        </select>
      </label>
      {text('name', MAX_NAME)}
      {text('maker', MAX_FIELD)}
      {text('model', MAX_FIELD)}
      {text('serial', MAX_FIELD)}
      <label className={label}>
        <span>{t('sens.form.fs')}</span>
        <input inputMode="decimal" value={d.fs} onChange={(e) => set({ fs: e.target.value })} className={itemField} data-testid="sensor-fs" />
      </label>
      <label className={label}>
        <span>{t('sens.form.sensitivity')}</span>
        <input inputMode="decimal" value={d.sensitivity} onChange={(e) => set({ sensitivity: e.target.value })} className={itemField} data-testid="sensor-sensitivity" />
      </label>
      <label className={label}>
        <span>{t('sens.form.unit')}</span>
        <select value={d.unit} onChange={(e) => set({ unit: e.target.value as InputUnit })} className={itemField} data-testid="sensor-unit">
          {units.map((u) => <option key={u} value={u}>{inputUnitText(u)}</option>)}
        </select>
      </label>
      {converted != null && <p className="col-span-2 text-[11px] text-muted" data-testid="sensor-converted">{t('sens.form.converted', { v: Number(converted.toPrecision(6)) })}</p>}
      <label className={label}>
        <span>{t('sens.form.date')}</span>
        <input type="date" value={d.date} max="2999-12-31" onChange={(e) => set({ date: e.target.value })} className={itemField} data-testid="sensor-date" />
      </label>
      <label className={label}>
        <span>{t('sens.form.months')}</span>
        <input inputMode="numeric" placeholder={t('sens.form.monthsHint')} value={d.months} onChange={(e) => set({ months: e.target.value })} className={itemField} data-testid="sensor-months" />
      </label>
      {error && <p className="col-span-2 text-[11px] text-red-400" role="alert">{error}</p>}
      <div className="col-span-2 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>{t('acc.items.cancel')}</button>
        <button type="submit" disabled={busy} className="btn btn-primary btn-sm" data-testid="sensor-save">{t('sens.save')}</button>
      </div>
    </form>
  )
}

export default function SensorsManager({ onForm }: { onForm?: (form: 'new' | 'edit' | null) => void }) {
  const t = useT()
  const locale = useLocale()
  const { sensors, status, error, load } = useSensors()
  const { busy, run } = useItemAction()
  const [edit, setEdit] = useState<Sensor | 'new' | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { void load() }, [load])
  const form = edit === 'new' ? 'new' : edit ? 'edit' : null
  useEffect(() => { onForm?.(form) }, [form, onForm])

  if (status === 'error') {
    return (
      <p className="text-xs text-amber-300" role="status">{error} <button type="button" className="underline" onClick={() => void load()}>{t('acc.items.again')}</button></p>
    )
  }
  if (status !== 'ready') return <p className="text-xs text-teal animate-pulse">{t('acc.items.loading')}</p>

  const remove = (id: string) => void run(async () => {
    await useSensors.getState().change((list) => list.filter((s) => s.id !== id))
    setRemoving(null)
  })
  const exportCsv = () => downloadBlob(new Blob(['\ufeff', sensorsCsv(sensors)], { type: 'text/csv;charset=utf-8' }), 'pysqa-sensors.csv')
  const importCsv = async (f: File | undefined) => {
    if (file.current) file.current.value = ''
    if (!f) return
    const got = f.size > MAX_CSV_BYTES ? { sensors: [], rejected: [], error: 'size' as const } : parseSensorsCsv(await f.text())
    if (got.error) { toast.error(t(`sens.csv.${got.error}`)); return }
    const rejected = got.rejected.length ? t('sens.csv.rejected', { lines: got.rejected.slice(0, 10).join(', ') }) : ''
    if (!got.sensors.length) { toast.error(`${t('sens.csv.none')} ${rejected}`.trim()); return }
    void run(async () => {
      let done = { added: 0, updated: 0, left: 0 }
      await useSensors.getState().change((list) => { const m = mergeSensors(list, got.sensors); done = m; return m.list })
      toast.success(t('sens.csv.done', { a: done.added, u: done.updated }))
      if (rejected) toast.error(rejected)
      if (done.left) toast.error(t('sens.form.full', { n: MAX_SENSORS }))
    })
  }

  if (edit) return <Form start={edit === 'new' ? blank() : draftOf(edit)} before={edit === 'new' ? null : edit} onDone={() => setEdit(null)} />

  return (
    <div className="flex flex-col gap-2" data-testid="sensors-manager">
      {sensors.length === 0 && <p className="text-[11px] text-muted" data-testid="sensors-empty">{t('sens.none')}</p>}
      {sensors.length > 0 && (
        <ul className="flex flex-col divide-y divide-border" data-testid="sensors-list">
          {sensors.map((s) => {
            const e = expiryOf(s, todayText())
            return (
              <li key={s.id} className="py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                {removing === s.id ? (
                  <>
                    <span className="flex-1 basis-40 text-xs text-fg break-words">{t('acc.items.deleteAsk', { name: s.name })}</span>
                    <button type="button" onClick={() => remove(s.id)} disabled={busy} data-testid="sensor-delete-yes"
                      className="btn btn-sm border border-red-400/60 text-red-300 hover:bg-red-500/10">{t('acc.items.delete')}</button>
                    <button type="button" onClick={() => setRemoving(null)} className="btn btn-ghost btn-sm">{t('acc.items.cancel')}</button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs text-fg break-words">{s.name}</span>
                      <span className="block text-[11px] text-muted break-words">
                        {[t(`sens.kind.${s.kind}`), [s.maker, s.model].filter(Boolean).join(' '), s.serial && t('sens.serialShort', { s: s.serial })].filter(Boolean).join(' · ')}
                      </span>
                      <span className="block text-[11px] text-muted tabular-nums">
                        {[`${Number(s.sensitivity.toPrecision(4))} ${unitText(s.unit)}`, s.fsVoltage !== 1 && t('pp.cal.fsShort', { v: s.fsVoltage }),
                          s.calibratedOn && t('sens.calibratedShort', { d: dateText(s.calibratedOn, locale) })].filter(Boolean).join(' · ')}
                      </span>
                      {e.state !== 'none' && (
                        <span className="mt-0.5 inline-flex">
                          <Chip tone={e.state === 'ok' ? 'neutral' : 'warn'} testId={`sensor-chip-${e.state}`}>
                            {t(`sens.chip.${e.state}`, { date: dateText(e.date, locale) })}
                          </Chip>
                        </span>
                      )}
                    </span>
                    <button type="button" onClick={() => { setEdit(s); setRemoving(null) }} title={t('sens.edit')} aria-label={`${t('sens.edit')}: ${s.name}`}
                      className="icon-btn icon-btn-ghost w-8 h-8" data-testid="sensor-edit"><Pencil size={14} /></button>
                    <button type="button" onClick={() => setRemoving(s.id)} title={t('acc.items.delete')} aria-label={`${t('acc.items.delete')}: ${s.name}`}
                      className="icon-btn icon-btn-ghost w-8 h-8" data-testid="sensor-delete"><Trash2 size={14} /></button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit('new')} data-testid="sensor-new"><Plus size={13} aria-hidden="true" />{t('sens.add')}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => file.current?.click()} disabled={busy} data-testid="sensor-import"><Upload size={13} aria-hidden="true" />{t('sens.csv.import')}</button>
        <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void importCsv(e.target.files?.[0])} data-testid="sensor-import-file" />
        {sensors.length > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={exportCsv} data-testid="sensor-export"><Download size={13} aria-hidden="true" />{t('sens.csv.export')}</button>}
        <InfoTip label={t('sens.csv.what')}>{t('sens.csv.help')}</InfoTip>
      </div>
    </div>
  )
}
