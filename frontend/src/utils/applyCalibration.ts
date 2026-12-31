import { useStore } from '../store/useStore'
import { setCalibration as apiSetCalibration } from '../api/audioApi'
import { useOfChoice, type SensorSnapshot } from './sensors'

/**
 * Give the same calibration (sensitivity in mV/Pa and full-scale voltage) to several files: the server stores it, the browser keeps a copy
 * for the restore after a restart (api/recovery.ts, through setCalibration) and the store is updated so every view shows it.
 * Returns the ids that could not be calibrated (the others are done).
 */
export async function applyCalibration(
  sessionId: string, audioIds: string[], sensitivityMvPa: number, fsVoltage: number, sensor: SensorSnapshot | null = null,
): Promise<string[]> {
  const uses = useOfChoice(sensor, sensitivityMvPa, fsVoltage)     // none when the values are not the sensor's own (#401)
  const failed: string[] = []
  for (const id of audioIds) {
    try {
      await apiSetCalibration(sessionId, id, sensitivityMvPa, fsVoltage)
      useStore.getState().setCalibration(id, sensitivityMvPa, fsVoltage)
      if (uses.length) useStore.getState().setSensorUses(id, uses)
    } catch { failed.push(id) }
  }
  return failed
}
