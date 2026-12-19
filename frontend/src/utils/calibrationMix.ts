/**
 * Which files are calibrated (#146). Pure: tested by dev-tests/test_cal_mix.js.
 *
 * A Batch that mixes calibrated and uncalibrated files compares dB SPL with dBFS-like numbers: the page warns before it runs.
 * After "This file only" the calibration panel offers the same values to the other files that still have none.
 */
export type Calibrations = Record<string, number | null | undefined>

export interface CalibrationMix { calibrated: string[]; uncalibrated: string[]; mixed: boolean }

/** Split `ids` by calibration; `mixed` when both groups have a file. */
export function calibrationMix(ids: string[], cal: Calibrations): CalibrationMix {
  const calibrated = ids.filter((id) => (cal[id] ?? 0) > 0)
  const uncalibrated = ids.filter((id) => !((cal[id] ?? 0) > 0))
  return { calibrated, uncalibrated, mixed: calibrated.length > 0 && uncalibrated.length > 0 }
}

/** The files other than `selected` that have no calibration. */
export function uncalibratedOthers(ids: string[], selected: string, cal: Calibrations): string[] {
  return ids.filter((id) => id !== selected && !((cal[id] ?? 0) > 0))
}
