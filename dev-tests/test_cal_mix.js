// Calibration of several files (#146): which files are calibrated, the Batch warning for a mix, and the offer after "This file only".
// Run: node dev-tests/test_cal_mix.js
const { loadTs, check, done } = require('./ts_load')
const M = loadTs('utils/calibrationMix.ts')

const cal = { a: 100, b: null, c: 50, d: 0 }
const m = M.calibrationMix(['a', 'b', 'c', 'd'], cal)
check('calibrated and uncalibrated files are split (0 and null count as uncalibrated)', m.calibrated.join() === 'a,c' && m.uncalibrated.join() === 'b,d')
check('a mix is flagged', m.mixed === true)
check('all calibrated is no mix', M.calibrationMix(['a', 'c'], cal).mixed === false)
check('none calibrated is no mix (the summary chip already says it)', M.calibrationMix(['b', 'd'], cal).mixed === false)
check('a file missing from the map is uncalibrated', M.calibrationMix(['a', 'zz'], cal).uncalibrated.join() === 'zz')
check('others without calibration leave out the selected file', M.uncalibratedOthers(['a', 'b', 'c', 'd'], 'b', cal).join() === 'd')
check('no others when every other file is calibrated', M.uncalibratedOthers(['a', 'b', 'c'], 'b', cal).length === 0)

// the panel and the Batch page use the helpers and the texts exist in both languages
const fs = require('fs'), path = require('path')
const src = (p) => fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', p), 'utf8')
const panel = src('components/CalibrationSection.tsx'), batch = src('pages/Batch/BatchPage.tsx')
check('calibration panel: "All files" is the main button with several files, "This file only" the other',
  /several && \([\s\S]*?btn-primary[\s\S]*?cal-all/.test(panel) && panel.includes("t('pp.cal.onlyThis')") && panel.includes('uncalibratedOthers('))
check('Batch warns before running when the chosen files mix calibrations', batch.includes('calibrationMix(') && batch.includes('batch-cal-mix'))
for (const lang of ['pt', 'en']) {
  const all = fs.readdirSync(path.join(__dirname, '..', 'frontend', 'src', 'i18n', 'locales', lang)).map((f) => src(`i18n/locales/${lang}/${f}`)).join('\n')
  const keys = ['pp.cal.onlyThis', 'pp.cal.onlyThisTip', 'pp.cal.othersOne', 'pp.cal.othersMany', 'pp.cal.othersApply', 'batch.calMix', 'batch.calMixFix']
  check(`texts in ${lang}`, keys.every((k) => all.includes(`'${k}'`)), keys.filter((k) => !all.includes(`'${k}'`)))
}
done()
