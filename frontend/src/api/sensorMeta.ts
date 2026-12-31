/** The sensors behind the calibration of the files, as rows of the metadata of an export (#401). */
import { useStore } from '../store/useStore'
import { currentUses, sensorLine, type SensorWords } from '../utils/sensors'
import { t } from '../i18n'
import type { ExportMeta, MetaRow } from './provenance'

export const sensorWords = (): SensorWords => ({
  kind: (k) => t(`sens.kind.${k}`),
  serial: t('sens.meta.serial'),
  calibratedOn: t('sens.meta.calibratedOn'),
  validity: (n) => t('sens.meta.validity', { n }),
})

export function sensorRows(audioIds: string[]): MetaRow[] {
  const s = useStore.getState()
  return audioIds.flatMap((id) => {
    const file = s.files.find((f) => f.audio_id === id)
    if (!file) return []
    return currentUses(s.sensorUses[id], s.calibrations[id], s.fsVoltages[id] ?? 1).map((u): MetaRow => [
      u.channel == null ? t('sens.meta.label', { file: file.name }) : t('sens.meta.labelChannel', { file: file.name, n: u.channel + 1 }),
      sensorLine(u.sensor, sensorWords()),
    ])
  })
}

/** `meta` with the sensors of these files after its own rows. */
export function withSensors(audioIds: string[], meta: ExportMeta): ExportMeta {
  const rows = sensorRows(audioIds)
  return rows.length ? { ...meta, extra: [...(meta.extra ?? []), ...rows] } : meta
}
