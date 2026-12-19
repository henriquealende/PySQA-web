// Feed 128-sample blocks to the recorder worklet and check that clipping between report boundaries is seen.
const fs = require('fs')
const vm = require('vm')

function load(path, opts = { preRollSec: 1 }) {
  const messages = []
  let Registered
  const sandbox = {
    sampleRate: 48000,
    registerProcessor: (_name, cls) => { Registered = cls },
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => messages.push(m), onmessage: null } } },
    console,
  }
  vm.runInNewContext(fs.readFileSync(path, 'utf8'), sandbox)
  return { proc: new Registered({ processorOptions: opts }), messages }
}

function run(path, clipBlock) {
  const { proc, messages } = load(path)
  // 60 blocks (~160 ms): everything at 0.1 except one block that contains a full-scale sample
  for (let b = 0; b < 60; b++) {
    const block = new Float32Array(128).fill(0.1)
    if (b === clipBlock) block[64] = 1.0
    proc.process([[block]])
  }
  return messages.filter(m => m.type === 'level').map(m => m.peak)
}

const file = process.argv[2]      // path of frontend/public/recorder-processor.js
if (!file) { console.error('usage: node test_worklet.js <recorder-processor.js>'); process.exit(2) }
const peaks = run(file, 7)           // block 7 is NOT the one that lands on a report boundary
const seenClip = peaks.some(p => p >= 0.999)
console.log(file.split(/[\\/]/).slice(-2).join('/'), '-> level reports:', peaks.map(p => p.toFixed(2)).join(' '), '| clip seen:', seenClip)
if (!seenClip) console.log('FAIL: a clipped sample between report boundaries was not reported')

// #148: three channels kept apart, the pre-roll of every channel, levels per channel, a missing input channel = silence
const fails = seenClip ? [] : ['clip']
const mc = load(file, { preRollSec: 0.01, channels: 3 })
const blk = (v) => new Float32Array(128).fill(v)
for (let b = 0; b < 10; b++) mc.proc.process([[blk(0.1), blk(-0.2)]])       // only 2 of the 3 channels arrive
mc.proc._onMessage({ type: 'start', preRoll: true, maxSamples: 256, rules: [] })
for (let b = 0; b < 4; b++) mc.proc.process([[blk(0.3), blk(0.5)]])
for (let b = 0; b < 20; b++) mc.proc.process([[blk(0.3), blk(0.5)]])     // after the take: enough for level reports
const chunks = mc.messages.filter((m) => m.type === 'chunk')
const per = (k) => chunks.flatMap((m) => Array.from(new Float32Array(k === 0 ? m.data : m.more[k - 1])))
const c0 = per(0), c1 = per(1), c2 = per(2)
const ok1 = chunks.every((m) => Array.isArray(m.more) && m.more.length === 2)
const ok2 = c0.length === c1.length && c1.length === c2.length && c0.length > 256
const ok3 = c0.slice(-256).every((v) => Math.abs(v - 0.3) < 1e-6) && c1.slice(-256).every((v) => Math.abs(v - 0.5) < 1e-6)
const ok4 = c0.slice(0, 128).every((v) => Math.abs(v - 0.1) < 1e-6) && c1.slice(0, 128).every((v) => Math.abs(v + 0.2) < 1e-6)
const ok5 = c2.every((v) => v === 0)
const stopped = mc.messages.find((m) => m.type === 'stopped')
const lv = mc.messages.filter((m) => m.type === 'level')
const ok6 = lv.length > 0 && lv.every((m) => Array.isArray(m.peaks) && m.peaks.length === 3) && lv.some((m) => m.peaks[1] >= 0.5 - 1e-6 && m.peak >= 0.5 - 1e-6)
console.log('multichannel: more per chunk', ok1, '| equal lengths', ok2, c0.length, '| take values', ok3, '| pre-roll per channel', ok4,
  '| missing channel silent', ok5, '| stopped after 256', stopped && stopped.sinceStart === 256, '| peaks per channel', ok6)
for (const [n, ok] of [['more', ok1], ['lengths', ok2], ['values', ok3], ['preroll', ok4], ['silent', ok5], ['stopped', stopped && stopped.sinceStart === 256], ['peaks', ok6]]) if (!ok) fails.push(n)
console.log('FAILS:', JSON.stringify(fails))
process.exit(fails.length ? 1 : 0)
