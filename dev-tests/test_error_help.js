// Every error says what to do next (#117): utils/errorHelp.ts, the file filters and the places that show errors.
// Run from frontend/: node ../dev-tests/test_error_help.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const H = loadTs('utils/errorHelp.ts')
const A = loadTs('utils/audioFormats.ts')
const SRC = path.join(__dirname, '..', 'frontend', 'src')
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')
const dict = (lang) => {
  const keys = {}
  for (const f of fs.readdirSync(path.join(SRC, 'i18n/locales', lang))) {
    for (const m of read(`i18n/locales/${lang}/${f}`).matchAll(/^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)'/gm)) keys[m[1]] = m[2]
  }
  return keys
}
const PT = dict('pt'), EN = dict('en')

// kinds
check('fetch with no answer = network; offline when the browser says so', H.kindOf({ name: 'TypeError' }) === 'network' && H.kindOf({ name: 'TypeError', online: false }) === 'offline')
check('full browser storage = quota', H.kindOf({ name: 'QuotaExceededError' }) === 'quota')
check('500 = server; 502/504 = gateway; 503 without a sentence = gateway', H.kindOf({ status: 500, hasDetail: true }) === 'server' && H.kindOf({ status: 502 }) === 'gateway' && H.kindOf({ status: 504 }) === 'gateway' && H.kindOf({ status: 503 }) === 'gateway')
check('503 "busy" with its sentence keeps it (it already says to try again)', H.kindOf({ status: 503, hasDetail: true }) === 'other')
check('400, 404, 410, 413, 429 keep the server sentence', [400, 404, 410, 413, 429].every((s) => H.kindOf({ status: s, hasDetail: true }) === 'other'))
check('422 = invalid values', H.kindOf({ status: 422, hasDetail: true }) === 'invalid')
check('any other error keeps its message', H.kindOf({ name: 'Error' }) === 'other' && H.nextStepKey('other') === null && H.headlineKey('other') === null)

// every kind with a step or headline has its texts
const kinds = ['offline', 'network', 'server', 'gateway', 'invalid', 'quota']
const keys = kinds.flatMap((k) => [H.nextStepKey(k), H.headlineKey(k)]).filter(Boolean).concat(['err.unknown', 'err.rejectedAudio', 'err.rejectedFiles'])
check('every error text exists in PT and EN', keys.every((k) => k in PT && k in EN), keys.filter((k) => !(k in PT && k in EN)).join(', '))
check('the gateway headline names the status', PT['err.gateway'].includes('{status}') && EN['err.gateway'].includes('{status}'))

// html pages are never shown; steps are not repeated
check('an HTML error page is recognised', H.looksLikeHtml('<!DOCTYPE html><html>502</html>') && H.looksLikeHtml('  <html>') && !H.looksLikeHtml('Audio not found'))
check('next step appended with a full stop', H.withNextStep('Erro interno do servidor (id ab12)', 'Tente de novo.') === 'Erro interno do servidor (id ab12) Tente de novo.' || H.withNextStep('Erro interno', 'Tente.') === 'Erro interno. Tente.')
check('a step already there is not repeated', H.withNextStep('Falhou. Tente de novo.', 'Tente de novo.') === 'Falhou. Tente de novo.')
check('no step = the message as it is', H.withNextStep('  X.  ', null) === 'X.')

// rejected files are named, never dropped silently
const files = ['a.wav', 'b.MP3', 'c.flac', 'd.m4a', 'e.AIFF'].map((name) => ({ name }))
const p = A.partitionByExtension(files, A.AUDIO_EXTENSIONS)
check('WAV, FLAC and AIFF accepted (any case); MP3 and M4A rejected', p.ok.map((f) => f.name).join() === 'a.wav,c.flac,e.AIFF' && p.rejected.map((f) => f.name).join() === 'b.MP3,d.m4a')
check('formats label', A.formatsLabel(A.AUDIO_EXTENSIONS) === 'WAV, FLAC, AIFF' && A.formatsLabel(['.uff', '.unv', '.wav', '.csv', '.txt']) === 'UFF, WAV, CSV')
for (const f of ['components/ImportCallout.tsx', 'components/FileDropzone.tsx', 'components/CalibrationSection.tsx']) {
  check(`${f} reports the files it leaves out`, read(f).includes('reportRejectedFiles(rejected'))
}

// no raw browser message on screen: every shown error goes through messageOf (logs and the microphone reason are kept raw)
const walk = (d) => fs.readdirSync(path.join(SRC, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : [])
const raw = []
for (const f of walk('.').filter((f) => !f.includes('/i18n/') && !f.endsWith('api/errors.ts'))) {
  read(f).split('\n').forEach((ln, i) => {
    if (/(?<![\w.?])(e|err)\??\.message\b|\(e as Error\)\??\.message/.test(ln) && !/logEvent\(|micErrorKey|console\.|addEventListener|browser's own reason/.test(ln)) raw.push(`${f}:${i + 1}`)
  })
}
check('no raw e.message shown (use messageOf)', raw.length === 0, raw.join(', '))

// texts that used to stop at the problem now say the next step
const steps = { 'pp.batch.noResult': ['Registro de eventos', 'Event log'], 'bp.empty': ['Adicionar coluna', 'Add column'], 'cal.wizard.noTone': ['grave de novo', 'record again'],
  'batch.chart.needValues': ['Calcular', 'Compute'], 'cal.api.requestFailed': ['Tente de novo', 'Try again'] }
const miss = Object.entries(steps).filter(([k, [pt, en]]) => !PT[k]?.includes(pt) || !EN[k]?.includes(en)).map(([k]) => k)
check('messages that stopped at the problem now give the next step', miss.length === 0, miss.join(', '))
check('no text sends the user to the server log', !Object.values(PT).some((v) => /registro do servidor/.test(v)) && !Object.values(EN).some((v) => /server log/.test(v)))

// empty Batch page is a "start here" card with a way in
const batch = read('pages/Batch/BatchPage.tsx')
check('empty Batch page: EmptyState with steps, Post-Processing and the example sounds', batch.includes('testId="batch-empty"') && batch.includes("t('batch.emptyS3')") && batch.includes('ExamplesDialog'))
done()
