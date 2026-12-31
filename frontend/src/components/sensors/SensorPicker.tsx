/**
 * Choosing a sensor of the account where a sensitivity is asked (#401). Signed in: the sensors that fit the quantity and
 * the button that manages them. Signed out: a discreet way to sign in (`signInHint`). Accounts off: nothing.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Settings2 } from 'lucide-react'
import SensorsDialog from './SensorsDialog'
import { useSensors } from '../../store/useSensors'
import { useAccount } from '../../store/useAccount'
import { useSignedIn } from '../account/AccountItemsButton'
import { expiryOf, fits, unitText, type Quantity, type Sensor } from '../../utils/sensors'
import { useT } from '../../i18n'

export default function SensorPicker({ quantities, value, onChoose, signInHint = false, testId = 'sensor-select', className = '' }: {
  quantities: Quantity[]
  value: string
  onChoose: (sensor: Sensor | null) => void
  signInHint?: boolean
  testId?: string
  className?: string
}) {
  const t = useT()
  const signedIn = useSignedIn()
  const off = useAccount((s) => s.status !== 'on')
  const { sensors, status, error, load } = useSensors()
  const [manage, setManage] = useState(false)
  useEffect(() => { if (signedIn && status === 'idle') void load() }, [signedIn, status, load])

  if (off) return null
  if (!signedIn) {
    return signInHint ? (
      <button type="button" onClick={() => useAccount.getState().openSignIn()} data-testid="sensor-signin"
        className="self-start text-[11px] text-muted underline hover:text-teal">{t('sens.signIn')}</button>
    ) : null
  }
  const offered = sensors.filter((s) => fits(s, quantities))
  return (
    <div className={`flex flex-col gap-0.5 min-w-0 ${className}`}>
      <div className="flex gap-1 items-center min-w-0">
        <select value={offered.some((s) => s.id === value) ? value : ''} aria-label={t('sens.choose')} data-testid={testId}
          onChange={(e) => onChoose(offered.find((s) => s.id === e.target.value) ?? null)}
          className="w-full min-w-0 bg-panel border border-field rounded px-2 py-0.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal">
          <option value="">{status === 'loading' ? t('acc.items.loading') : offered.length ? t('sens.choose') : sensors.length ? t('sens.noneFits') : t('sens.emptyShort')}</option>
          {offered.map((s) => (
            <option key={s.id} value={s.id}>
              {`${s.name} · ${Number(s.sensitivity.toPrecision(4))} ${unitText(s.unit)}${expiryOf(s).state === 'expired' ? ` · ${t('sens.expiredShort')}` : ''}`}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setManage(true)} title={t('sens.manage')} aria-label={t('sens.manage')}
          className="icon-btn icon-btn-ghost w-7 h-7 shrink-0" data-testid="sensor-manage"><Settings2 size={14} /></button>
      </div>
      {status === 'error' && <p className="text-[11px] text-amber-300">{error} <button type="button" className="underline" onClick={() => void load()}>{t('acc.items.again')}</button></p>}
      {/* a portal: the picker sits in scrolling panels and in other dialogs */}
      {manage && createPortal(<SensorsDialog onClose={() => setManage(false)} />, document.body)}
    </div>
  )
}
