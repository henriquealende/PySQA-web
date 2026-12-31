/** What a calibrated file keeps of its sensor, and the warning when that calibration is old (#401). Never blocks anything. */
import Notice from '../Notice'
import { dateText, expiryOf, unitText, type SensorSnapshot } from '../../utils/sensors'
import { useLocale, useT } from '../../i18n'

export function ExpiryNotice({ sensor }: { sensor: SensorSnapshot }) {
  const t = useT()
  const locale = useLocale()
  const e = expiryOf(sensor)
  if (e.state !== 'expired' && e.state !== 'soon') return null
  return (
    <Notice id="sensor.expiry" signature={`${sensor.name}|${sensor.serial}|${e.date}|${e.state}`} testId="sensor-expiry">
      {t(e.state === 'expired' ? 'sens.expired' : 'sens.soon', { name: sensor.name, date: dateText(e.date, locale) })}
    </Notice>
  )
}

export default function SensorNote({ sensor, channel }: { sensor: SensorSnapshot; channel?: number }) {
  const t = useT()
  const locale = useLocale()
  const parts = [
    sensor.serial && t('sens.serialShort', { s: sensor.serial }),
    sensor.calibratedOn && t('sens.calibratedShort', { d: dateText(sensor.calibratedOn, locale) }),
    `${Number(sensor.sensitivity.toPrecision(4))} ${unitText(sensor.unit)}`,
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[11px] leading-snug text-muted break-words" data-testid="sensor-note">
        {channel != null && <span>{t('sens.channel', { n: channel + 1 })}: </span>}
        <span className="text-fg-soft">{sensor.name}</span> · {parts.join(' · ')}
      </p>
      <ExpiryNotice sensor={sensor} />
    </div>
  )
}
