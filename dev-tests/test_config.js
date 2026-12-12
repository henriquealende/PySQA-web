// Analysis configuration file and the hand-offs that carry a calibration (pure TypeScript utils, no browser). Run: node dev-tests/test_config.js
const { loadTs, check, done } = require('./ts_load')
const { buildConfig, parseConfig, CONFIG_VERSION } = loadTs('utils/analysisConfig.ts')
const { handoffCalibration } = loadTs('utils/handoff.ts')
const { analysisFiles, calibratorFiles, isAnalysis } = loadTs('utils/fileRoles.ts')

const cur = { spectrogram: { nfft: 2048 }, spectrum: { scaling: 'spectrum', nperseg: null, overlap: 50, window: 'hann' }, envelope: { smoothing_ms: 0, lpf_hz: null } }
const state = {
  viewMode: 'normal', metricKey: 'loudness_zwk', fieldType: 'free', precision: 'exact', octaveWeighting: 'Z',
  spectrogramParams: cur.spectrogram, spectrumParams: cur.spectrum, envelopeParams: cur.envelope,
  batchMetrics: [], batchAnnoyance: [], batchLimits: {}, batchModels: [], loudnessMethod: 'timevarying', batchStats: {},
  files: [{ audio_id: 'a', name: 'fan_a.wav' }, { audio_id: 'b', name: 'fan_b.wav' }, { audio_id: 'c', name: 'cal94.wav', role: 'calibrator' }, { audio_id: 'd', name: 'raw.wav' }],
  calibrations: { a: 50, b: 12.5, c: null, d: null }, fsVoltages: { a: 2.5, b: 1 }, sections: { a: [0.5, 1.5] },
}
const cfg = buildConfig(state)
check('config: files without the calibrator recording', cfg.files.map(f => f.name).join() === 'fan_a.wav,fan_b.wav,raw.wav', JSON.stringify(cfg.files))
check('config: full-scale voltage saved', cfg.files[0].fs_voltage === 2.5 && cfg.files[1].fs_voltage === 1)
check('config: uncalibrated file has no calibration', cfg.files[2].calibration_mv_pa === null && cfg.files[2].fs_voltage === 1)

const back = parseConfig(JSON.stringify(cfg), cur)
check('config: round trip keeps sensitivity and voltage', back.files[0].calibration_mv_pa === 50 && back.files[0].fs_voltage === 2.5)
check('config: round trip keeps the section', JSON.stringify(back.files[0].section) === '[0.5,1.5]')

const old = JSON.parse(JSON.stringify(cfg)); old.files.forEach(f => delete f.fs_voltage)
check('config: an old file without the voltage reads as 1 V', parseConfig(JSON.stringify(old), cur).files.every(f => f.fs_voltage === 1))
const bad = JSON.parse(JSON.stringify(cfg)); bad.files[0].fs_voltage = -3; bad.files[1].fs_voltage = 'x'
check('config: an invalid voltage reads as 1 V', parseConfig(JSON.stringify(bad), cur).files.slice(0, 2).every(f => f.fs_voltage === 1))
check('config: version is a number the reader accepts', typeof CONFIG_VERSION === 'number' && back.version === CONFIG_VERSION)

// Data Acquisition -> Post-Processing
const h = handoffCalibration(0.05, { sensitivityMvPa: 10, fsVoltage: 4 })
check('handoff: a calibrated recording keeps its own calibration (1 V full scale)', Math.abs(h.sensitivityMvPa - 20000) < 1e-9 && h.fsVoltage === 1)
check('handoff: calibration_pa is the recorded one', Math.abs(h.fsVoltage * 1000 / h.sensitivityMvPa - 0.05) < 1e-12)
const l = handoffCalibration(null, { sensitivityMvPa: 10, fsVoltage: 4 })
check('handoff: an uncalibrated recording gets the "files added later" calibration with its voltage', l.sensitivityMvPa === 10 && l.fsVoltage === 4)
check('handoff: nothing to apply', handoffCalibration(undefined, null) === null && handoffCalibration(0, null) === null)

// Roles
const fs = state.files
check('roles: calibrator recordings are not analysis files', analysisFiles(fs).length === 3 && calibratorFiles(fs).length === 1 && !isAnalysis(fs[2]))
done()
