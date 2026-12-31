/** Calibrate the ticked files with a microphone of the account (#401): the same calibration as typing in Post-Processing. */
import { useState } from 'react'
import SensorPicker from '../../components/sensors/SensorPicker'
import { ExpiryNotice } from '../../components/sensors/SensorNote'
import { useSignedIn } from '../../components/account/AccountItemsButton'
import { useSensors } from '../../store/useSensors'
import { useStore } from '../../store/useStore'
import { useBusyWhile } from '../../store/useBusy'
import { toast } from '../../store/useToast'
import { applyCalibration } from '../../utils/applyCalibration'
import { useT } from '../../i18n'

export default function SensorApply({ ids }: { ids: string[] }) {
  const t = useT()
  const signedIn = useSignedIn()
  const sessionId = useStore((s) => s.sessionId)
  const [chosenId, setChosenId] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = useSensors((s) => s.sensors.find((x) => x.id === chosenId)) ?? null
  useBusyWhile(busy, t('busy.calibration'))
  if (!signedIn) return null

  const apply = async () => {
    if (!chosen) return
    setBusy(true)
    try {
      const failed = await applyCalibration(sessionId, ids, chosen.sensitivity, chosen.fsVoltage, chosen)
      if (failed.length) toast.error(t('pp.cal.someFailed', { n: failed.length }))
      else toast.success(t('sens.batch.done', { n: ids.length, name: chosen.name }))
    } finally { setBusy(false) }
  }
  return (
    <div className="px-3 py-2 border-t border-border shrink-0 flex flex-col gap-1.5" data-testid="batch-sensor">
      <span className="text-[11px] text-muted">{t('sens.batch.title')}</span>
      <SensorPicker quantities={['pressure']} value={chosenId} onChoose={(s) => setChosenId(s?.id ?? '')} testId="batch-sensor-select" />
      {chosen && (
        <>
          <ExpiryNotice sensor={chosen} />
          <button type="button" onClick={() => void apply()} disabled={busy || !ids.length} className="btn btn-secondary btn-sm !px-2 !whitespace-normal" data-testid="batch-sensor-apply">
            {t(ids.length === 1 ? 'sens.batch.applyOne' : 'sens.batch.applyMany', { n: ids.length })}
          </button>
        </>
      )}
    </div>
  )
}
