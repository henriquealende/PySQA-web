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

// The in-house fluctuation strength was removed in 0.3.0: a setup that names it is migrated to the ECMA-418-2 one, once, with a flag for the notice
check('migration: a current setup is not flagged', back.migrated === undefined)
const oldCfg = JSON.parse(JSON.stringify(cfg))
oldCfg.view.metricKey = 'fluctuation_strength'
oldCfg.batch = {
  metrics: ['loudness_zwk', 'fluctuation_strength', 'fluctuation_ecma'], annoyance: ['zwk'],
  limits: { fluctuation_strength: { min: null, max: 1.5 }, loudness_zwk: { min: null, max: 20 } },
  statistics: { fluctuation_strength: 'global' },
  models: [{ id: 'm1', name: 'mine', unit: 'AU', intercept: 1, on: true, weights: { fluctuation_strength: 2, loudness_zwk: 3 } },
           { id: 'm2', name: 'both', unit: '', intercept: 0, on: true, weights: { fluctuation_strength: 5, fluctuation_ecma: 7 } }],
}
const mig = parseConfig(JSON.stringify(oldCfg), cur)
check('migration: the selected metric becomes fluctuation_ecma', mig.view.metricKey === 'fluctuation_ecma', mig.view.metricKey)
check('migration: batch metrics have no old key and no duplicate', mig.batch.metrics.join() === 'loudness_zwk,fluctuation_ecma', mig.batch.metrics.join())
check('migration: limits and statistics move to the new key', JSON.stringify(mig.batch.limits.fluctuation_ecma) === '{"min":null,"max":1.5}' && !('fluctuation_strength' in mig.batch.limits)
  && mig.batch.limits.loudness_zwk.max === 20 && mig.batch.statistics.fluctuation_ecma === 'global' && !('fluctuation_strength' in mig.batch.statistics))
check('migration: model weights move, and an existing ECMA weight wins', mig.batch.models[0].weights.fluctuation_ecma === 2 && mig.batch.models[0].weights.loudness_zwk === 3
  && !('fluctuation_strength' in mig.batch.models[0].weights) && mig.batch.models[1].weights.fluctuation_ecma === 7 && !('fluctuation_strength' in mig.batch.models[1].weights))
check('migration: the notice flag is set', mig.migrated === true)
check('migration: nothing of the old key is written again', !JSON.stringify(buildConfig({ ...state, metricKey: mig.view.metricKey, batchMetrics: mig.batch.metrics, batchModels: mig.batch.models, batchLimits: mig.batch.limits, batchStats: mig.batch.statistics })).includes('fluctuation_strength'))
// A model saved from the jury regression keeps the statistic of each metric; invalid or orphan statistics are dropped (issue #27)
{
  const withStats = { ...oldCfg, batch: { ...oldCfg.batch, models: [{ id: 'j1', name: 'Jury', unit: '0–10', intercept: -1, on: true,
    weights: { loudness_zwk: 0.2, sharpness_din: 2 }, stats: { loudness_zwk: 'n5', sharpness_din: 'global', roughness_dw: 'max', tonality_ecma: 'bogus' } }] } }
  const back = parseConfig(JSON.stringify(withStats), cur).batch.models[0]
  check('config: model statistics are kept (N5), global and orphan/invalid ones dropped', JSON.stringify(back.stats) === JSON.stringify({ loudness_zwk: 'n5' }), JSON.stringify(back.stats))
  const again = parseConfig(JSON.stringify(buildConfig({ ...state, batchModels: [back] })), cur).batch.models[0]
  check('config: model statistics survive a save and a load', again.stats && again.stats.loudness_zwk === 'n5')
}

// Data Acquisition -> Post-Processing
const h = handoffCalibration(0.05, { sensitivityMvPa: 10, fsVoltage: 4 })
check('handoff: a calibrated recording keeps its own calibration (1 V full scale)', Math.abs(h.sensitivityMvPa - 20000) < 1e-9 && h.fsVoltage === 1)
check('handoff: calibration_pa is the recorded one', Math.abs(h.fsVoltage * 1000 / h.sensitivityMvPa - 0.05) < 1e-12)
const l = handoffCalibration(null, { sensitivityMvPa: 10, fsVoltage: 4 })
check('handoff: an uncalibrated recording gets the "files added later" calibration with its voltage', l.sensitivityMvPa === 10 && l.fsVoltage === 4)
check('handoff: nothing to apply', handoffCalibration(undefined, null) === null && handoffCalibration(0, null) === null)

// Channels: the choice of a file with several channels is saved by file name, read back, and a damaged one is dropped
const { normalizeSel, toggleViewChannel, defaultSel, channelName, sameSel } = loadTs('utils/channels.ts')
const chCfg = buildConfig({ ...state, channelSel: { a: { metric: 2, view: [2, 3] } } })
check('config: a channel choice is written for its file only', chCfg.files[0].channels && chCfg.files[0].channels.metric === 2 && !chCfg.files[1].channels, JSON.stringify(chCfg.files.map(f => f.channels)))
const chBack = parseConfig(JSON.stringify(chCfg), cur)
check('config: the channel choice round trips', JSON.stringify(chBack.files[0].channels) === '{"metric":2,"view":[2,3]}' && !chBack.files[1].channels)
const chBad = JSON.parse(JSON.stringify(chCfg)); chBad.files[0].channels = { metric: -1, view: [1.5, 'x'] }; chBad.files[1].channels = { metric: 1, view: [7, 7, 8, 9] }
const chBadBack = parseConfig(JSON.stringify(chBad), cur)
check('config: an invalid channel choice is dropped, a long view list is cut to two', !chBadBack.files[0].channels && JSON.stringify(chBadBack.files[1].channels) === '{"metric":1,"view":[7,8]}', JSON.stringify(chBadBack.files.map(f => f.channels)))
check('config: a file saved before channels existed has none', !parseConfig(JSON.stringify(cfg), cur).files[0].channels)
check('channels: a choice that refers to channels the file does not have is corrected', JSON.stringify(normalizeSel({ metric: 9, view: [8, 1, 2] }, 4)) === '{"metric":0,"view":[1,2]}' && JSON.stringify(normalizeSel({ metric: 3, view: [9] }, 4)) === '{"metric":3,"view":[0,1]}')
check('channels: mono and no choice use channel 0; stereo and more show the first two', JSON.stringify(defaultSel(1)) === '{"metric":0,"view":[0]}' && JSON.stringify(defaultSel(8)) === '{"metric":0,"view":[0,1]}' && JSON.stringify(normalizeSel(null, 4)) === '{"metric":0,"view":[0,1]}')
check('channels: toggling shows at most two, keeps at least one', JSON.stringify(toggleViewChannel({ metric: 0, view: [0, 1] }, 2).view) === '[1,2]' && JSON.stringify(toggleViewChannel({ metric: 0, view: [0, 1] }, 0).view) === '[1]' && JSON.stringify(toggleViewChannel({ metric: 0, view: [1] }, 1).view) === '[1]' && JSON.stringify(toggleViewChannel({ metric: 0, view: [1] }, 3).view) === '[1,3]')
check('channels: L and R for two channels, numbers from 1 otherwise', channelName(0, 2) === 'L' && channelName(1, 2) === 'R' && channelName(0, 4) === '1' && channelName(3, 4) === '4')
check('channels: sameSel compares metric and order of the view', sameSel({ metric: 1, view: [0, 1] }, { metric: 1, view: [0, 1] }) && !sameSel({ metric: 1, view: [0, 1] }, { metric: 1, view: [1, 0] }))

// Roles
const fs = state.files
check('roles: calibrator recordings are not analysis files', analysisFiles(fs).length === 3 && calibratorFiles(fs).length === 1 && !isAnalysis(fs[2]))
done()
