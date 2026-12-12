/**
 * Data Acquisition → Post-Processing: the calibration a recording arrives with.
 *
 * The microphone calibration of Data Acquisition is the pressure that a full-scale sample stands for (`calibrationPa`, Pa at full scale), which is
 * already the whole calibration: Post-Processing derives the same number from `calibration_pa = fs_voltage * 1000 / sensitivity`. A recording is
 * therefore sent with the sensitivity of a 1 V full scale (so that `calibration_pa` is exactly the recorded one) and its voltage is stored as that 1 V,
 * not as whatever the "files added later" setting says. A recording with no calibration of its own gets the "files added later" calibration
 * (sensitivity and full-scale voltage, as typed) when that option is on, like any other file added later.
 */
export interface HandoffCalibration { sensitivityMvPa: number; fsVoltage: number }

export function handoffCalibration(
  calibrationPa: number | null | undefined,
  later: HandoffCalibration | null,
): HandoffCalibration | null {
  if (calibrationPa != null && Number.isFinite(calibrationPa) && calibrationPa > 0) return { sensitivityMvPa: 1000 / calibrationPa, fsVoltage: 1 }
  return later ? { ...later } : null
}
