// The project file (issue #53): utils/project.ts. ZIP round trip and damage, the checks on project.json (ids, processing
// endpoints, result keys, parents before children), the originals a project without audio needs, the file name.
const { loadTs, check, done } = require('./ts_load')
const P = loadTs('utils/project.ts')

const enc = new TextEncoder(), dec = new TextDecoder()
const join = (parts) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; parts.forEach((p) => { out.set(p, o); o += p.length }); return out }
const audio = new Uint8Array(1000).map((_, i) => (i * 37) & 255)
const zip = join(P.zipParts([{ name: 'project.json', data: enc.encode('{"a":1}') }, { name: 'audio/abcdefgh12.wav', data: audio }]))
const back = P.unzipStored(zip)
check('zip: two entries back', back.size === 2 && dec.decode(back.get('project.json')) === '{"a":1}')
check('zip: binary data intact', back.get('audio/abcdefgh12.wav').every((v, i) => v === audio[i]))
const bad = zip.slice(); bad[100] ^= 0xff
let code = null; try { P.unzipStored(bad) } catch (e) { code = e.code }
check('zip: changed byte refused (CRC)', code === 'damaged')
code = null; try { P.unzipStored(enc.encode('not a zip at all, just text that is long enough')) } catch (e) { code = e.code }
check('zip: not a zip', code === 'notZip')
code = null; try { P.unzipStored(zip.slice(0, zip.length - 30)) } catch (e) { code = e.code }
check('zip: truncated refused', code === 'notZip' || code === 'damaged')

const cur = { spectrogram: { nfft: 2048 }, spectrum: { scaling: 'spectrum' }, envelope: { smoothing_ms: 10 } }
const config = { app: 'pysqa-web', version: 1, view: { viewMode: 'normal', metricKey: 'loudness_zwk' }, batch: {}, files: [], compare: {} }
const A = 'aaaaaaaa01', B = 'bbbbbbbb02', C = 'cccccccc03'
const base = {
  app: 'pysqa-web', kind: 'project', format: 1, saved_at: '2026-12-13T00:00:00Z', app_version: '0.6.0', name: 'Teste',
  config, selected: B, compare: [A, 'zz', A],
  files: [
    { audioId: B, name: 'b.wav', kind: 'derived', seq: 2, parents: [A], path: '/api/processing/filter', body: { audio_id: A }, calibration: null },
    { audioId: A, name: 'a.wav', kind: 'upload', seq: 1, parents: [], calibration: { sensitivityMvPa: 50, fsVoltage: 1 }, size: 1000, entry: 'audio/aaaaaaaa01.wav' },
    { audioId: C, name: 'c.wav', kind: 'derived', seq: 3, parents: [A], path: '/api/feedback', body: {}, calibration: null },
    { audioId: 'bad id!', name: 'x.wav', kind: 'upload', seq: 4, parents: [], calibration: null },
    { audioId: 'dddddddd04', name: 'd.wav', kind: 'derived', seq: 5, parents: ['nothere00'], path: '/api/processing/gain', body: {}, calibration: null },
    { audioId: 'eeeeeeee05', name: 'e.wav', kind: 'upload', seq: 6, parents: [], calibration: { sensitivityMvPa: -3, fsVoltage: 1 }, entry: '../../etc/passwd' },
  ],
  results: [
    { audioId: A, detail: 'loudness_zwk|free|', result: { global: 10 } },
    { audioId: A, detail: 'loudness_zwk|free|0.5-1.25|c1', result: { global: 9 } },
    { audioId: A, detail: 'tonality_ecma|diffuse||fast|bin', result: { global: 1 } },
    { audioId: A, detail: 'x|free|; drop', result: { global: 1 } },
    { audioId: A, detail: 'loudness_zwk|free|', result: { error: 'no' } },
    { audioId: 'nothere00', detail: 'loudness_zwk|free|', result: { global: 1 } },
  ],
  batch: { result: { rows: [{ audio_id: A, name: 'a.wav' }, { audio_id: 'nothere00', name: 'n' }], keys: ['loudness_zwk'], skipped: [] }, jury: { map: { 'a.wav': 3 } } },
}
const p = P.parseProject(JSON.stringify(base), cur)
const ids = p.files.map((f) => f.audioId)
check('parent comes before its child', ids[0] === A && ids[1] === B)
check('unknown endpoint dropped', !ids.includes(C))
check('unsafe id dropped', !ids.includes('bad id!'))
check('file whose parent is missing dropped', !ids.includes('dddddddd04'))
check('negative calibration ignored', p.files.find((f) => f.audioId === 'eeeeeeee05').calibration === null)
check('archive path must be the expected one', p.files.find((f) => f.audioId === 'eeeeeeee05').entry === null && p.files[0].entry === 'audio/aaaaaaaa01.wav')
check('calibration kept', p.files[0].calibration.sensitivityMvPa === 50)
check('results: valid keys kept', p.results.length === 3 && p.results.every((r) => r.audioId === A))
check('selection and comparison by id, cleaned', p.selected === B && p.compare.length === 1 && p.compare[0] === A)
check('batch rows of unknown files dropped', p.batch.result.rows.length === 1 && p.batch.jury.map['a.wav'] === 3)
check('no flow in an old project', p.batch.flow === null && p.batch.flowResult === null)
const flowFile = { format: 'pysqa-batch-flow', version: 1, flow: { tacho: 1, trunk: [{ id: 'w1', type: 'weighting', params: { curve: 'A' } }], branches: [{ id: 'r1', name: 'x', blocks: [{ id: 'o1', type: 'octave', params: {} }] }] } }
const pf = P.parseProject(JSON.stringify({ ...base, batch: { ...base.batch, flow: flowFile,
  flowResult: { jobs: [{ id: 'o1', type: 'octave' }], files: [{ audio_id: A, name: 'a.wav' }, { audio_id: 'nothere00', name: 'n' }], cells: { o1: { [A]: { ok: false, error: 'e' } } }, flow: flowFile } } }), cur)
check('the Batch flow comes back with the project', pf.batch.flow && pf.batch.flow.tacho === 1 && pf.batch.flow.trunk[0].type === 'weighting')
check('its result keeps only the project files', pf.batch.flowResult && pf.batch.flowResult.files.length === 1 && pf.batch.flowResult.cells.o1[A].error === 'e')
check('a broken flow is left out, not fatal', P.parseProject(JSON.stringify({ ...base, batch: { flow: { format: 'nope' } } }), cur).batch.flow === null)
check('config read through parseConfig', p.config.view.metricKey === 'loudness_zwk' && p.config.view.spectrogram.nfft === 2048)
check('detail checker', P.isResultDetail('sii_ansi|free|') && !P.isResultDetail('a|b|c') && !P.isResultDetail(3))

const expectErr = (txt, want) => { let c = null; try { P.parseProject(txt, cur) } catch (e) { c = e.code } return c === want }
check('not JSON', expectErr('{', 'notPysqa'))
check('a set-up file is not a project', expectErr(JSON.stringify(config), 'notPysqa'))
check('newer format', expectErr(JSON.stringify({ ...base, format: 99 }), 'newer'))
check('newer config inside', expectErr(JSON.stringify({ ...base, config: { ...config, version: 99 } }), 'newer'))

const need = P.missingOriginals(p, new Set(['project.json']))
check('without audio: both uploads needed', need.length === 2 && need[0].audioId === A)
check('with audio: only the one not carried', P.missingOriginals(p, new Set(['audio/aaaaaaaa01.wav'])).map((f) => f.audioId).join() === 'eeeeeeee05')
const m = P.matchOriginals(need, [{ name: 'E.WAV', size: 5 }, { name: 'a.wav', size: 999 }, { name: 'a.wav', size: 1000 }])
check('match by name (case ignored) and size', m.get(A) === 2 && m.get('eeeeeeee05') === 0)
check('wrong size not matched', !P.matchOriginals(need, [{ name: 'a.wav', size: 1 }]).has(A))
check('audio entry name', P.audioEntryName(A, 'Som.FLAC') === 'audio/aaaaaaaa01.flac' && P.audioEntryName(A, 'noext') === 'audio/aaaaaaaa01.wav')
check('file name', P.projectFileName('Projeto São Paulo') === 'Projeto-Sao-Paulo.pysqa' && P.projectFileName('') === 'pysqa-project.pysqa')
done()
