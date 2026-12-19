// Multichannel recording (#148): joining blocks, the WAV file, the average of takes and one calibration for the file.
// Run: node dev-tests/test_multichannel.js        It must end with FAILS: []
const fs = require('fs')
const path = require('path')
const { loadTs, check, done } = require('./ts_load')
const m = loadTs('utils/multichannel.ts')
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol

// join: blocks of two channels
const j = m.joinChunks([[new Float32Array([1, 2]), new Float32Array([5, 6])], [new Float32Array([3]), new Float32Array([7])]])
check('joinChunks keeps the channels apart and in order', j.length === 2 && Array.from(j[0]).join() === '1,2,3' && Array.from(j[1]).join() === '5,6,7')
check('joinChunks of nothing is no channel', m.joinChunks([]).length === 0)

// WAV: header and interleaving
const L = new Float32Array([0.5, -0.25, 0.125]), R = new Float32Array([-0.5, 0.75, 1.5])
const w32 = new DataView(m.encodeWav([L, R], 48000, 32))
const str = (v, o, n) => String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(o + i)))
check('WAV 32: RIFF/WAVE, float, 2 channels, 48 kHz', str(w32, 0, 4) === 'RIFF' && str(w32, 8, 4) === 'WAVE' && w32.getUint16(20, true) === 3
  && w32.getUint16(22, true) === 2 && w32.getUint32(24, true) === 48000 && w32.getUint32(28, true) === 48000 * 8 && w32.getUint16(32, true) === 8)
check('WAV 32: data interleaved L R L R', near(w32.getFloat32(44, true), 0.5) && near(w32.getFloat32(48, true), -0.5) && near(w32.getFloat32(52, true), -0.25)
  && near(w32.getFloat32(56, true), 0.75) && w32.getUint32(40, true) === 3 * 2 * 4)
check('WAV 32: a value above full scale is kept (float)', near(w32.getFloat32(64, true), 1.5))
const w16 = new DataView(m.encodeWav([L, R], 44100, 16))
check('WAV 16: PCM, block align 4, data length', w16.getUint16(20, true) === 1 && w16.getUint16(32, true) === 4 && w16.getUint32(40, true) === 12)
check('WAV 16: samples scaled and clipped', w16.getInt16(44, true) === Math.trunc(0.5 * 0x7fff) && w16.getInt16(46, true) === -0x4000 && w16.getInt16(54, true) === 0x7fff)
const w1 = new DataView(m.encodeWav([L], 48000, 16))
check('WAV of one channel: the same header as before (mono)', w1.getUint16(22, true) === 1 && w1.getUint32(28, true) === 96000 && w1.getUint16(32, true) === 2)

// average: channel by channel, over the shortest take
const avg = m.averageTakes([[new Float32Array([1, 2, 3]), new Float32Array([0, 0, 0])], [new Float32Array([3, 4]), new Float32Array([2, 4])]])
check('averageTakes: mean per channel over the shortest take', avg.length === 2 && Array.from(avg[0]).join() === '2,3' && Array.from(avg[1]).join() === '1,2')

// calibration: 20 Pa and 5 Pa at full scale -> the file says 20 Pa, the second channel is scaled by 1/4
const a = new Float32Array([0.4, -0.2]), b = new Float32Array([0.8, 0.1]), t = new Float32Array([1, 0])
const bk = m.bakeCalibration([a, b, t], [20, 5, null])
check('bake: the file calibration is the largest full scale', bk.calibrationPa === 20 && near(bk.gains[0], 1) && near(bk.gains[1], 0.25) && bk.gains[2] === 1)
check('bake: each calibrated channel reads the same pascals', near(bk.chans[1][0] * 20, 0.8 * 5) && near(bk.chans[0][0] * 20, 0.4 * 20))
check('bake: an uncalibrated channel is left as it is', bk.chans[2] === t)
check('bake: the input is not changed', near(b[0], 0.8))
const none = m.bakeCalibration([a, b], [null, undefined])
check('bake: no calibration, no file calibration', none.calibrationPa === null && none.chans[0] === a)
check('uncalibratedChannels: only when another one is calibrated', JSON.stringify(m.uncalibratedChannels(3, [20, 5, null])) === '[2]' && m.uncalibratedChannels(2, [null, null]).length === 0)

// channel keys and worklet channels
check('channelKeys: channel 1 keeps the microphone keys, the others get #chN', JSON.stringify(m.channelKeys(['a', 'b'], 0)) === '["a","b"]'
  && JSON.stringify(m.channelKeys(['a'], 2)) === '["a#ch3"]')
check('workletChannels: mono and mix keep one, multi 2..8', m.workletChannels('mono', 4) === 1 && m.workletChannels('mix', 4) === 1
  && m.workletChannels('multi', 4) === 4 && m.workletChannels('multi', 99) === 8 && m.workletChannels('multi', 1) === 2)

// the page uses the helpers: N channels to the worklet, the calibration baked, the wizard on the open stream
const page = fs.readFileSync(path.join(__dirname, '../frontend/src/pages/DataAcquisition/RecordingPage.tsx'), 'utf8')
const wiz = fs.readFileSync(path.join(__dirname, '../frontend/src/pages/DataAcquisition/CalibrationWizard.tsx'), 'utf8')
check('page: the worklet is told the channel count', /processorOptions: \{[^}]*channels: nW/.test(page) && /channelInterpretation: nW > 1 \? 'discrete'/.test(page))
check('page: the recording bakes the calibration of each channel', /bakeCalibration\(chans, channelCals\(n\)\)/.test(page) && /encodeWav\(baked\.chans/.test(page))
check('page: calibrating is allowed while monitoring', /calLocked\s*=\s*\['waiting','recording','busy'\]/.test(page) && /stream=\{isArmed \? streamRef\.current : null\}/.test(page))
check('wizard: a lent stream is not stopped', /if \(r\.own\) r\.stream\.getTracks\(\)/.test(wiz) && /createChannelSplitter\(channelCount\)/.test(wiz))
check('worklet URL version raised with the new messages', /recorder-processor\.js\?v=3/.test(fs.readFileSync(path.join(__dirname, '../frontend/src/pages/DataAcquisition/worklet.ts'), 'utf8')))

// texts in both languages
for (const lang of ['pt', 'en']) {
  const txt = fs.readFileSync(path.join(__dirname, `../frontend/src/i18n/locales/${lang}/recording.ts`), 'utf8')
  check(`texts ${lang}`, ['rec.settings.multiN', 'rec.live.channel', 'rec.live.channelN', 'rec.list.channels', 'rec.cal.multiNote', 'rec.cal.multiHelp',
    'rec.mic.fewerChannels', 'rec.csv.channels', 'rec.csv.time', 'rec.csv.channelCol'].every((k) => txt.includes(`'${k}'`)))
}
done()
