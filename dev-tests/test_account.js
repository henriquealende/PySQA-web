// Optional accounts (#381): the pure rules of utils/account.ts. Run: node dev-tests/test_account.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const A = loadTs('utils/account.ts')
const src = path.resolve(__dirname, '..', 'frontend', 'src')
const read = (f) => fs.readFileSync(path.join(src, f), 'utf8')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ── accounts off: anything that is not exactly an enabled answer ──
const on = { enabled: true, providers: [{ id: 'google', label: 'Google' }, { id: 'microsoft', label: 'Microsoft' }], policy_version: 'v1' }
check('providers: an enabled answer', same(A.parseProviders(on), { providers: ['google', 'microsoft'], policyVersion: 'v1' }))
for (const [name, body] of Object.entries({
  disabled: { ...on, enabled: false }, 'no providers': { ...on, providers: [] }, 'unknown provider': { ...on, providers: [{ id: 'other' }] },
  'no policy version': { ...on, policy_version: null }, 'not JSON': null, 'a page': '<!doctype html>', 'a 404 body': { detail: 'Not Found' },
  'enabled as text': { ...on, enabled: 'true' },
})) check(`providers: ${name} = off`, A.parseProviders(body) === null)

// ── me ──
const me = { display_name: 'Ana Exemplo', language: 'pt', company: '', sector: '', intended_use: '', created_at: 'x',
  identities: [{ provider: 'google', email: 'ana@example.com' }], consent: { policy_version: 'v1', accepted_at: '2026-01-01T00:00:00Z' }, policy_version: 'v1' }
check('me: read', A.parseMe(me)?.display_name === 'Ana Exemplo' && A.parseMe(me).identities[0].email === 'ana@example.com')
check('me: an error body is not one', A.parseMe({ detail: 'x', code: 'auth_required' }) === null && A.parseMe(null) === null)
check('consent: current', !A.needsConsent(A.parseMe(me)))
check('consent: the policy changed', A.needsConsent(A.parseMe({ ...me, policy_version: 'v2' })))
check('consent: never accepted', A.needsConsent(A.parseMe({ ...me, consent: null })))
check('consent: signed out asks nothing', !A.needsConsent(null))

// ── the way out and back ──
check('return_to: path and query', A.safeReturnTo('/docs/sobre', '?x=1') === '/docs/sobre?x=1')
check('return_to: an old login_error is not sent back', A.safeReturnTo('/batch', '?login_error=login_failed') === '/batch')
check('return_to: "//", "\\" and non-ASCII are never sent', A.safeReturnTo('//evil.example') === '/' && A.safeReturnTo('/a\\b') === '/' && A.safeReturnTo('/a b') === '/' && A.safeReturnTo('/ç') === '/')
check('return_to: a query that does not pass is dropped', A.safeReturnTo('/a', '?u=https://evil.example') === '/a' && A.safeReturnTo('/a', '?q=' + 'x'.repeat(600)) === '/a' && A.safeReturnTo('/' + 'x'.repeat(600)) === '/')
const url = new URL(A.loginUrl('microsoft', '/batch', 'v1', 'en'), 'https://site.example')
check('login address', url.pathname === '/api/auth/microsoft/login' && url.searchParams.get('return_to') === '/batch' && url.searchParams.get('policy_version') === 'v1' && url.searchParams.get('language') === 'en')
check('login_error: read and removed, the rest stays', same(A.stripLoginError('?a=1&login_error=login_cancelled'), { code: 'login_cancelled', search: '?a=1' }))
check('login_error: an unknown code is a failed sign-in', A.stripLoginError('?login_error=<b>').code === 'login_failed')
check('login_error: absent', same(A.stripLoginError('?a=1'), { code: null, search: '?a=1' }))

// ── what crosses the round trip ──
check('pickData: no actions, no excluded fields', same(A.pickData({ a: 1, b: () => 0, c: [2], d: null, skip: 3 }, ['skip']), { a: 1, c: [2], d: null }))
check('resume: fresh, stale, none, nonsense', A.resumeIsFresh('1000', 2000) && !A.resumeIsFresh('1000', 1000 + A.RESUME_MAX_MS) && !A.resumeIsFresh(null, 1) && !A.resumeIsFresh('x', 1))
check('stale screens: old or unreadable ones go, fresh ones of other tabs stay', A.resumeIsStale(0, A.RESUME_MAX_MS) && A.resumeIsStale(undefined, 1) && A.resumeIsStale('5', 6) && !A.resumeIsStale(1000, 2000) && !A.resumeIsStale(1000, 999 + A.RESUME_MAX_MS))
check('delete word', A.confirmsDelete(' excluir ', 'EXCLUIR') && !A.confirmsDelete('exclui', 'EXCLUIR') && !A.confirmsDelete('', 'DELETE'))

// ── texts and limits agree with the contract ──
const contract = fs.readFileSync(path.resolve(__dirname, '..', 'backend', 'accounts', 'contract.py'), 'utf8')
for (const code of A.LOGIN_ERRORS) {
  check(`${code}: in the contract`, contract.includes(`"${code}": (`))
  for (const lang of ['pt', 'en']) check(`${code}: ${lang} text`, read(`i18n/locales/${lang}/account.ts`).includes(`'acc.error.${code}':`))
}
check("profile limits are the contract's", contract.includes(`MAX_NAME = ${A.PROFILE_MAX.company}`) && contract.includes(`MAX_USE = ${A.PROFILE_MAX.intended_use}`))
const keys = (lang) => [...read(`i18n/locales/${lang}/account.ts`).matchAll(/^\s*'([\w.]+)':/gm)].map((m) => m[1]).sort()
check('PT and EN have the same keys', same(keys('pt'), keys('en')))
check('the account screens ask nothing from a third party', !/https?:\/\//.test(['components/account/ProviderButton.tsx', 'components/account/SignInDialog.tsx', 'pages/Account/AccountPage.tsx', 'api/accountApi.ts'].map(read).join('')))

// ── tools with a free account (#383) ──
const G = loadTs('utils/accountGate.ts')
check('gate: only the code says account_required', G.isAccountRequired(401, '{"detail":"x","code":"account_required"}'))
for (const [n, st, body] of [['another 401', 401, '{"detail":"x","code":"auth_required"}'], ['bare 401', 401, '{"detail":"conta gratuita"}'], ['a page', 401, '<html>'],
  ['null', 401, 'null'], ['another status', 403, '{"code":"account_required"}']]) check(`gate: ${n} is not it`, !G.isAccountRequired(st, body))
check('gate: a calculation that starts by itself asks once', G.shouldAsk(new Set(), 'vk:a') && !G.shouldAsk(new Set(['vk:a']), 'vk:a') && G.shouldAsk(new Set(['vk:a'])))
const sounds = fs.readFileSync(path.resolve(__dirname, '..', 'backend', 'utils', 'example_sounds.py'), 'utf8')
check('gate: the examples of each tool exist', G.EXAMPLES_OF.vk === '/docs/exemplos#ex-runup' && sounds.includes('"id": "runup"')
  && read('pages/Docs/ExamplesDoc.tsx').includes('id="medicoes"') && read('pages/Docs/ExamplesDoc.tsx').includes('id="banco"'))
for (const f of ['api/http.ts', 'api/frfApi.ts', 'api/recovery.ts']) check(`gate: ${f} tells the refusal apart`, read(f).includes('serverError(res)'))
check('gate: the flow stops at the first refusal', read('pages/Batch/flow/useFlowRun.ts').includes('e instanceof AccountRequiredError) throw e'))
for (const lang of ['pt', 'en']) {
  const texts = read(`i18n/locales/${lang}/gate.ts`)
  for (const tool of ['batch', 'flow', 'modal', 'vk']) check(`gate: ${lang} texts of ${tool}`, texts.includes(`'gate.reason.${tool}'`) && texts.includes(`'gate.example.${tool}'`))
}
// the Batch page (#403): one question before the first calculation, on the person's own files
const run = read('pages/Batch/useBatchRun.ts')
const at = (s) => run.indexOf(s)
check('batch: asks before calculating or replacing the table', at('await checkBatchAccess(') > 0 && at('await checkBatchAccess(') < at('setBatchResult(null)')
  && at('setBatchResult(null)') < at('await fetchMetric('))
check('batch: its calculations say they come from the Batch', run.includes('precision, batch: true })') && read('api/audioApi.ts').includes('{ batch: true }'))
check('batch: a refusal on the way stops the run and asks', run.includes('e instanceof AccountRequiredError) throw e') && run.includes("askForAccount('batch'"))
check('batch: nothing is asked where the site has no accounts', run.includes("status !== 'off'"))
check('batch: the run goes on after signing in', /pending\?\.tool === 'batch'/.test(read('pages/Batch/BatchPage.tsx')))
check('batch: only the Batch sends the parameter', !['components/plot/MetricView.tsx', 'api/exportData.ts', 'api/report.ts'].some((f) => read(f).includes('batch: true')))
check('batch: the example leads to the sound bank', G.EXAMPLES_OF.batch === '/docs/exemplos#banco')
for (const f of ['PostProcessingDoc.tsx', 'PostProcessingDocEn.tsx']) check(`batch: ${f} says it needs an account`, /<Section id="lote"[^>]*>\s*<AccountNote \/>/.test(read(`pages/Docs/${f}`)))
check('gate: the documentation line shows only where accounts exist', /status\) !== 'on'\) return null/.test(read('components/account/AccountNote.tsx')))

// ── the listening test (#404): it runs in the browser, so the screen asks and nothing else does ──
check('jury: asks only where accounts exist and nobody is signed in', G.screenNeedsAccount('on', false) && !G.screenNeedsAccount('on', true))
check('jury: accounts off, the database down or still being asked leave everything open', ['off', 'loading'].every((s) => !G.screenNeedsAccount(s, false)))
const page = read('pages/Jury/JuryPage.tsx')
for (const what of ['new', 'copy', 'edit']) check(`jury: "${what}" goes through the question`, page.includes(`allowedOrAsk('jury', { do: '${what}'`))
check('jury: the question comes before anything is made or typed', /const createNew = async \(\) => \{\n\s*if \(!\(await allowedOrAsk/.test(page))
check('jury: signed out, the Build tab changes nothing', page.includes('readOnly={needsAccount}') && read('pages/Jury/Builder.tsx').includes('const dis = locked || readOnly') && read('pages/Jury/Builder.tsx').includes('disabled={readOnly}'))
check('jury: running, answering, results, exports and opening files know nothing of accounts',
  ['Apply.tsx', 'Runner.tsx', 'Results.tsx', 'exportJury.ts', 'storage.ts', 'audio.ts'].every((f) => !/useAccount|accountGate|allowedOrAsk/.test(read(`pages/Jury/${f}`)))
  && !/allowedOrAsk/.test(page.slice(page.indexOf('const importFile'), page.indexOf('const edit ='))))
check('jury: nothing of a test goes to the server or the account', ['JuryPage.tsx', 'Builder.tsx', 'storage.ts', 'example.ts'].every((f) => !/accountApi|method:\s*'(POST|PUT|PATCH)'/.test(read(`pages/Jury/${f}`))))
check("jury: the dialog's example is the page's own", G.EXAMPLES_OF.jury === '/listening-test?example=1' && page.includes("params.has('example')"))
check('jury: what was asked goes on after the sign-in', page.includes("s.pending?.tool === 'jury'") && page.includes("if (resume.do === 'new')"))
for (const lang of ['pt', 'en']) {
  const texts = read(`i18n/locales/${lang}/gate.ts`)
  check(`jury: ${lang} texts`, ['reason', 'example', 'doc'].every((k) => texts.includes(`'gate.${k}.jury'`)))
  check(`jury: ${lang} documentation says it only where accounts exist`, read(`pages/Docs/JuryDoc${lang === 'en' ? 'En' : ''}.tsx`).includes('<AccountNote body="gate.doc.jury" />'))
}
done()
