// Audio Preparation chain as a JSON file (#31): utils/auralChain.ts. Run from frontend/: node ../dev-tests/test_aural_chain.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const C = loadTs('utils/auralChain.ts')
const ROOT = path.join(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

// every range sits inside the server's schema (a value the file allows is never refused by /render or /synth)
const router = read('backend/routers/auralization.py')
const field = (cls, name) => {
  const body = router.split(`class ${cls}(BaseModel):`)[1].split('\nclass ')[0]
  const m = body.match(new RegExp(`${name}: [^=]+= Field\\([^,]+, ge=(-?[\\d.]+), le=(-?[\\d.]+)\\)`))
  return m ? [Number(m[1]), Number(m[2])] : null
}
const inside = (r, s) => s && r[0] >= s[0] && r[1] <= s[1]
const pairs = [
  ['azimuth', 'HrtfBlock', 'azimuth'], ['elevation', 'HrtfBlock', 'elevation'], ['distance_m', 'HrtfBlock', 'distance_m'],
  ['reverb_gain_db', 'EnvironmentBlock', 'reverb_gain_db'], ['snr_db', 'NoiseBlock', 'snr_db'], ['max_boost_db', 'HeadphoneBlock', 'max_boost_db'],
  ['target_db_spl', 'LevelBlock', 'target_db_spl'], ['fs_db_spl', 'LevelBlock', 'fs_db_spl'], ['volume_m3', 'SynthRequest', 'volume_m3'],
  ['synth_distance_m', 'SynthRequest', 'distance_m'],
]
const off = pairs.filter(([k, cls, f]) => !inside(C.RANGES[k], field(cls, f))).map(([k]) => k)
check('every range is inside the server schema', off.length === 0, off.join(', '))
check('the level and the headphone take the server defaults', /fs_db_spl: float = Field\(100\.0/.test(router) && C.DEFAULT_CHAIN.level.fs_db_spl === 100)

// a full chain round-trips through the file
const assets = [
  { asset_id: 'h1', kind: 'hrtf', name: 'KEMAR.sofa' }, { asset_id: 'r1', kind: 'rir', name: 'sala.wav' },
  { asset_id: 's1', kind: 'rir', name: 'Cozinha (sintética)' }, { asset_id: 'p1', kind: 'headphone', name: 'meu-fone.csv' },
]
const synth = { volume_m3: 40, distance_m: 2.5, rt60: { '125': 0.7, '250': 0.6, '500': 0.5, '1000': 0.5, '2000': 0.45, '4000': 0.4 } }
const state = {
  hrtf: { enabled: true, asset: 'h1', azimuth: 30, elevation: 10, distance_m: 2 }, env: { type: 'rir', asset: 'r1', reverb_gain_db: -6 },
  noise: { type: 'pink', snr_db: 12 }, headphone: { mode: 'compensate', asset: 'p1', max_boost_db: 9 },
  level: { mode: 'spl', target_db_spl: 65, fs_db_spl: 104, weighting: 'A' }, synth, synthAssetId: 's1', synthUsed: synth, scene: null,
}
const port = C.toPortable(state, assets)
check('uploaded files are named, not referenced by id', port.hrtf.set.file === 'KEMAR.sofa' && port.environment.room.file === 'sala.wav' && port.headphone.response.file === 'meu-fone.csv')
const file = C.chainFile(port, new Date('2026-12-15T10:00:00Z'), '0.6.0')
check('the file says its format, version and date', file.format === 'pysqa-aural-chain' && file.version === 1 && file.saved === '2026-12-15T10:00:00.000Z' && file.app === '0.6.0')
const back = C.parseChainFile(JSON.stringify(file))
check('the file reads back to the same chain', back.ok && JSON.stringify(back.chain) === JSON.stringify(port), JSON.stringify(back))
const r = C.resolveChain(back.chain, assets)
check('same session: every file found, state as it was', JSON.stringify({ hrtf: r.hrtf, env: r.env, noise: r.noise, headphone: r.headphone, level: r.level }) ===
  JSON.stringify({ hrtf: state.hrtf, env: state.env, noise: state.noise, headphone: state.headphone, level: state.level }) && r.missing.length === 0 && r.synth === null)

// another session: the uploaded files are missing, each block falls back and says so
const r2 = C.resolveChain(back.chain, [])
check('missing files are listed', JSON.stringify(r2.missing.sort()) === JSON.stringify(['KEMAR.sofa', 'meu-fone.csv', 'sala.wav']))
check('missing files fall back to the built-in head, no room, headphone off', r2.hrtf.asset === C.SPHERE && r2.env.type === 'none' && r2.env.asset === null && r2.headphone.mode === 'off')
check('positions, noise and level survive anyway', r2.hrtf.azimuth === 30 && r2.noise.type === 'pink' && r2.level.fs_db_spl === 104)
check('a file of the same name but another kind is not taken', C.resolveChain(back.chain, [{ asset_id: 'x', kind: 'rir', name: 'KEMAR.sofa' }]).hrtf.asset === C.SPHERE)

// a synthetic room travels by its parameters; a library headphone by its id
const st2 = { ...state, hrtf: { ...state.hrtf, asset: 'builtin:sphere' }, env: { type: 'rir', asset: 's1', reverb_gain_db: 0 }, headphone: { mode: 'simulate', asset: 'lib:sbaf:cEAR32:Sennheiser-HD600', max_boost_db: 12 }, scene: 'kitchen' }
const p2 = C.toPortable(st2, assets)
check('synthetic room saved as parameters', JSON.stringify(p2.environment.room) === JSON.stringify({ synthetic: synth }) && p2.scene === 'kitchen')
const r3 = C.resolveChain(C.parseChainFile(JSON.stringify(C.chainFile(p2, new Date()))).chain, [])
check('synthetic room is made again in any session', JSON.stringify(r3.synth) === JSON.stringify(synth) && r3.env.type === 'rir' && r3.env.asset === null && r3.scene === 'kitchen' && r3.missing.length === 0)
check('library headphone comes back in any session', r3.headphone.asset === 'lib:sbaf:cEAR32:Sennheiser-HD600' && r3.headphone.mode === 'simulate')
check('a room file with a scene drops the scene', C.resolveChain({ ...port, scene: 'kitchen' }, assets).scene === null)

// the file is checked: wrong things are refused or clamped, never passed on
check('not JSON', !C.parseChainFile('{x').ok && C.parseChainFile('{x').error === 'json')
check('another JSON', C.parseChainFile('{"a":1}').error === 'format' && C.parseChainFile('{"format":"pysqa-aural-chain"}').error === 'format')
check('a newer version is refused', C.parseChainFile(JSON.stringify({ format: 'pysqa-aural-chain', version: 99, chain: {} })).error === 'newer')
const wild = C.parseChainFile(JSON.stringify({ format: 'pysqa-aural-chain', version: 1, chain: {
  hrtf: { set: { file: 7 }, azimuth: 9999, elevation: -500, distance_m: 'x' }, environment: { type: 'evil', room: { synthetic: { volume_m3: 1e9, rt60: { '500': 99, '9999': 1 } } }, reverb_gain_db: 100 },
  noise: { type: 'purple', snr_db: -1e9 }, headphone: { mode: 'compensate', response: { library: '../../etc' }, max_boost_db: 99 },
  level: { mode: 'loud', target_db_spl: 300, fs_db_spl: 0, weighting: 'C' }, extra: { anything: true },
} }))
const w = wild.chain
check('a wild file is clamped to the ranges', wild.ok && w.hrtf.azimuth === 180 && w.hrtf.elevation === -90 && w.hrtf.distance_m === 1 && w.environment.reverb_gain_db === 20 &&
  w.noise.snr_db === -20 && w.headphone.max_boost_db === 24 && w.level.target_db_spl === 140 && w.level.fs_db_spl === 40, JSON.stringify(w))
check('unknown choices fall back to defaults', w.noise.type === 'none' && w.level.mode === 'off' && w.level.weighting === 'A' && 'builtin' in w.hrtf.set)
{
  const form = { ...synth, volume_m3: 999, rt60: { ...synth.rt60, '1000': 2 } }
  const saved = C.toPortable({ ...st2, synth: form }, assets)
  check('the room in use is saved, not the numbers typed since (#351)', JSON.stringify(saved.environment.room) === JSON.stringify({ synthetic: synth }), saved.environment.room)
}
{
  const off = C.toPortable({ ...state, hrtf: { ...state.hrtf, enabled: false } }, assets)
  const again = C.parseChainFile(JSON.stringify(C.chainFile(off, new Date())))
  check('the HRTF switched off is saved and comes back off (#357)', off.hrtf.enabled === false && C.resolveChain(again.chain, assets).hrtf.enabled === false && !C.isDefault({ ...C.DEFAULT_CHAIN, hrtf: { ...C.DEFAULT_CHAIN.hrtf, enabled: false } }))
  delete off.hrtf.enabled
  check('a chain saved before the switch opens with the HRTF on', C.parseChainFile(JSON.stringify(C.chainFile(off, new Date()))).chain.hrtf.enabled === true)
}
check('a synthetic room keeps known bands only, clamped', w.environment.type === 'rir' && JSON.stringify(w.environment.room) === JSON.stringify({ synthetic: { volume_m3: 5000, distance_m: 2, rt60: { '500': 6 } } }))
check('a library id must be one (lib:...), otherwise the headphone is off', w.headphone.response === null && w.headphone.mode === 'off')
check('unknown fields are dropped', !('extra' in w))
check('the default chain is recognised (nothing to remember)', C.isDefault(C.DEFAULT_CHAIN) && !C.isDefault(port))
check('file name', C.chainFileName(new Date('2026-12-15T10:00:00Z')) === 'pysqa-cadeia-2026-12-15.json')

// wiring
const page = read('frontend/src/pages/Auralization/AuralizationPage.tsx')
check('the page offers save / open and sends the result to Post-Processing', page.includes('<ChainMenu') && page.includes("navigate('/post-processing')") && page.includes('r.calibration'))
check('the chain is kept in this browser', page.includes('storeChain(currentChain())') && read('frontend/src/pages/Auralization/chainIO.ts').includes("'pysqa.auralChain'"))

done()
