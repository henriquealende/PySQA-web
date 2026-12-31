/**
 * Records in volts into physical units (#401): the sensitivity of the sensor of each chosen channel, typed or taken from
 * the sensors of the account. A force for an input; for an output what "The response is" says.
 */
import { useState } from 'react'
import InfoTip from '../../components/ui/InfoTip'
import SensorPicker from '../../components/sensors/SensorPicker'
import SensorNote from '../../components/sensors/SensorNote'
import { useSensors } from '../../store/useSensors'
import { useFrfStore } from '../../store/useFrfStore'
import {
  canCalibrate, channelQuantities, channelSensorOf, fromInputUnit, unitOfQuantity, unitText, type InputUnit, type Quantity, type Sensor,
} from '../../utils/sensors'
import type { FrfChannel } from '../../api/frfApi'
import { useT } from '../../i18n'

const field = 'w-full min-w-0 bg-panel border border-field rounded px-2 py-0.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'

function Row({ channel, quantities }: { channel: FrfChannel; quantities: Quantity[] }) {
  const t = useT()
  const cal = useFrfStore((s) => s.params.calibration[channel.id])
  const sensor = useFrfStore((s) => s.channelSensors[channel.id])
  const set = useFrfStore((s) => s.setChannelCalibration)
  const units: InputUnit[] = quantities.flatMap((q) => (q === 'acceleration' ? ['mV/(m/s2)', 'mV/g'] as InputUnit[] : [unitOfQuantity(q)]))
  const fitting = cal && quantities.some((q) => unitOfQuantity(q) === cal.unit) ? cal : undefined
  // what the person typed; the store has the canonical value (mV/g converted)
  const [typed, setTyped] = useState<{ text: string; unit: InputUnit; fs: string } | null>(null)
  const [chosenId, setChosenId] = useState('')
  const chosen = useSensors((s) => s.sensors.find((x) => x.id === chosenId))
  const unit = typed && units.includes(typed.unit) ? typed.unit : fitting?.unit ?? units[0]
  const text = typed ? typed.text : fitting ? String(fitting.sensitivity) : ''
  const fs = typed ? typed.fs : String(fitting?.fs_voltage ?? 1)

  const apply = (next: { text: string; unit: InputUnit; fs: string }) => {
    setTyped(next)
    const v = fromInputUnit(Number(next.text.replace(',', '.')), next.unit)
    const volts = Number(next.fs.replace(',', '.'))
    if (next.text.trim() && v.value > 0 && Number.isFinite(v.value) && volts > 0 && Number.isFinite(volts)) {
      set(channel.id, { sensitivity: v.value, unit: v.unit, fs_voltage: volts })
    } else set(channel.id, null)
  }
  const choose = (s: Sensor | null) => {
    setChosenId(s?.id ?? '')
    setTyped(null)
    if (s) set(channel.id, { sensitivity: s.sensitivity, unit: s.unit, fs_voltage: s.fsVoltage }, s)
  }
  const kept = channelSensorOf(fitting, sensor)

  return (
    <div className="flex flex-col gap-1 rounded bg-panel/40 px-2 py-1.5" data-testid="frf-cal-row">
      <span className="truncate text-xs" title={channel.name}>{channel.name}</span>
      <div className="grid grid-cols-[1fr_auto_4rem] gap-1">
        <input inputMode="decimal" value={text} placeholder={t('sa.cal.sensitivity')} aria-label={`${t('sa.cal.sensitivity')}: ${channel.name}`}
          onChange={(e) => apply({ text: e.target.value, unit, fs })} className={field} data-testid="frf-cal-sens" />
        <select value={unit} aria-label={`${t('sens.form.unit')}: ${channel.name}`} onChange={(e) => apply({ text, unit: e.target.value as InputUnit, fs })}
          className={field} data-testid="frf-cal-unit">
          {units.map((u) => <option key={u} value={u}>{u === 'mV/g' ? u : unitText(u)}</option>)}
        </select>
        <input inputMode="decimal" value={fs} aria-label={`${t('pp.cal.fs')}: ${channel.name}`} title={t('pp.cal.fs')}
          onChange={(e) => apply({ text, unit, fs: e.target.value })} className={field} data-testid="frf-cal-fs" />
      </div>
      {unit === 'mV/g' && text !== '' && cal && <p className="text-[11px] text-muted">{t('sens.form.converted', { v: Number(cal.sensitivity.toPrecision(6)) })}</p>}
      <SensorPicker quantities={quantities} value={chosen ? chosenId : ''} onChoose={choose} testId="frf-sensor-select" />
      {kept && <SensorNote sensor={kept} />}
    </div>
  )
}

export default function ChannelCalibration() {
  const t = useT()
  const { channels, excitations, responses, params } = useFrfStore()
  const rows = channels.filter(canCalibrate).flatMap((c) => {
    const role = excitations.includes(c.id) ? 'input' : responses.includes(c.id) ? 'output' : null
    const quantities = role ? channelQuantities(role, params.response_type) : []
    return quantities.length ? [{ c, quantities, role }] : []
  })
  if (!rows.length) return null
  const used = rows.filter((r) => params.calibration[r.c.id]).length
  return (
    <details className="rounded border border-border bg-panel/20 px-2 py-1.5" data-testid="frf-calibration">
      <summary className="cursor-pointer select-none text-[11px] font-semibold text-fg">
        {t('sa.cal.title')}{used > 0 && <span className="text-teal"> · {t('sa.cal.count', { n: used, m: rows.length })}</span>}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-[11px] text-muted inline-flex items-center gap-1.5">{t('sa.cal.short')}<InfoTip label={t('sa.cal.title')}>{t('sa.cal.help')}</InfoTip></p>
        {rows.map((r) => <Row key={`${r.c.id}-${r.role}`} channel={r.c} quantities={r.quantities} />)}
      </div>
    </details>
  )
}
