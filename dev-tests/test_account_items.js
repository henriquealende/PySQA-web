// What an account keeps (#384): utils/accountItems.ts. Run: node dev-tests/test_account_items.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const I = loadTs('utils/accountItems.ts')
const F = loadTs('utils/batchFlow.ts')
const src = path.resolve(__dirname, '..', 'frontend', 'src')
const read = (f) => fs.readFileSync(path.join(src, f), 'utf8')
const contract = fs.readFileSync(path.resolve(__dirname, '..', 'backend', 'accounts', 'contract.py'), 'utf8')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ID = '00000000-0000-0000-0000-00000000000a'
const head = { id: ID, kind: 'batch_flow', name: 'L1', revision: 2, updated_at: '2026-12-30T10:00:00Z' }
/** What the database does to a payload: keys in another order. */
const reorder = (v) => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().reverse().map((k) => [k, reorder(v[k])])) : v

check('limits of the contract', contract.includes(`MAX_NAME = ${I.MAX_ITEM_NAME}\n`) && contract.includes(`PREFERENCES_NAME = "${I.PREFERENCES_NAME}"`))
check('kinds of the contract', contract.includes('ItemKind = Literal["batch_model", "batch_flow", "preferences", "sensors", "targets"]'))

// ── the server's answers ──
check('list: read', same(I.parseItemList({ items: [head], max_items: 200 }), [head]))
check('list: not one', I.parseItemList(null) === null && I.parseItemList({ detail: 'x' }) === null && I.parseItemList('<html>') === null)
check('list: a bad entry is left out', I.parseItemList({ items: [head, { ...head, id: '../me' }, { ...head, kind: 'audio' }, { ...head, revision: '2' }] }).length === 1)
check('item: needs a payload object', I.parseItem({ ...head, payload: {} }) && !I.parseItem(head) && !I.parseItem({ ...head, payload: [1] }))

// ── models ──
const model = { id: 'abc123', name: 'Motor', unit: 'pt', intercept: 1.5, weights: { loudness_zwk: 2, ipm: 0.1 }, stats: { loudness_zwk: 'n5' }, on: true }
const back = I.readModel(reorder(I.modelPayload(model)), 'Motor')
check('model: round trip', back && I.sameModel(back, model) && back.weights.loudness_zwk === 2 && back.stats.loudness_zwk === 'n5')
check('model: the item name is the name, cut to the model limit', I.readModel(I.modelPayload(model), 'x'.repeat(100)).name.length === I.MAX_MODEL_NAME)
check('model: not one', I.readModel({ model }, 'a') === null && I.readModel({ ...I.modelPayload(model), version: 2 }, 'a') === null && I.readModel(I.modelPayload({ ...model, id: '' }), 'a') === null)
const dirty = I.readModel({ format: I.MODEL_FORMAT, version: 1, model: { ...model, weights: { loudness_zwk: 'x', nope: 3, ipm: 4 }, extra: 1 } }, 'a')
check('model: read with the parser of the files (unknown dropped)', same(dirty.weights, { ipm: 4 }) && !('extra' in dirty) && !dirty.stats)
check('model: the column on or off and the id do not count', I.sameModel(model, { ...model, on: false, id: 'zzz' }) && !I.sameModel(model, { ...model, intercept: 2 }))

// ── flows ──
const flow = F.defaultFlow()
check('flow: the example is the example, whatever its ids', I.isDefaultFlow(flow) && I.isDefaultFlow(F.defaultFlow()))
const mine = F.addBranch(flow, 'B')
check('flow: an edited one is not', !I.isDefaultFlow(mine))
check('flow: kept as the file of Save flow', same(I.flowPayload(mine), JSON.parse(F.serializeFlow(mine))))
check('flow: round trip through the database', I.sameFlow(I.readFlow(reorder(I.flowPayload(mine))), mine) && !I.sameFlow(mine, flow))
let err = ''
try { I.readFlow({ ...I.flowPayload(mine), version: 9 }) } catch (e) { err = e.message }
check('flow: a newer format is refused', err === 'flow.err.newer')
err = ''
try { I.readFlow({ branches: [] }) } catch (e) { err = e.message }
check('flow: only the format', err === 'flow.err.format')
check('flow: names of files', !I.flowNamesFiles(mine) && I.flowNamesFiles({ ...mine, groups: 'base, var' })
  && I.flowNamesFiles({ ...mine, branches: [{ id: 'r', name: '', blocks: [F.newBlock('limit', { limit_mode: 'golden', golden: 'peca01.wav' })] }] }))

// ── preferences ──
const prefs = { theme: 'light', language: 'en', startPage: 'home' }
check('prefs: round trip', same(I.readPrefs(reorder(I.prefsPayload(prefs))), { theme: 'light', language: 'en', startPage: 'home' }) || I.samePrefs(prefs, I.readPrefs(I.prefsPayload(prefs))))
check('prefs: unknown values left out', same(I.readPrefs({ format: I.PREFS_FORMAT, version: 1, theme: 'pink', language: 'en' }), { language: 'en' }))
check('prefs: not one', I.readPrefs({ theme: 'dark' }) === null && I.readPrefs({ format: I.PREFS_FORMAT, version: 1 }) === null)
check('prefs: only theme, language and start page', same(Object.keys(I.prefsPayload({ ...prefs, motion: 'reduce' })).sort(), ['format', 'language', 'startPage', 'theme', 'version']))

// ── names ──
check('freeName', I.freeName('a', new Set()) === 'a' && I.freeName('a', new Set(['a', 'a (2)'])) === 'a (3)')
check('freeName: within the limit', I.freeName('x'.repeat(40), new Set(['x'.repeat(40)]), 40).length === 40)

// ── the first offer ──
const plain = { theme: 'system', language: 'pt', startPage: 'home' }
const offer = (local, remote = []) => I.offerRows(local, remote, 'Fluxo', 'sem nome')
check('nothing of the person: nothing offered', offer({ models: [], flow: F.defaultFlow(), prefs: plain }).length === 0
  && offer({ models: [{ ...model, weights: {}, intercept: 0 }], flow: F.defaultFlow(), prefs: plain }).length === 0)
const rows = offer({ models: [model, { ...model, id: 'b', intercept: 9 }], flow: mine, prefs })
check('everything of the person is offered, names kept apart', same(rows.map((r) => [r.kind, r.name]), [['batch_model', 'Motor'], ['batch_model', 'Motor (2)'], ['batch_flow', 'Fluxo'], ['preferences', 'default']]))
check('the names to compare', same(I.offerNames({ models: [model], flow: mine, prefs: plain }, 'Fluxo', 'x'), [{ kind: 'batch_model', name: 'Motor' }, { kind: 'batch_flow', name: 'Fluxo' }]))
const there = (kind, name, payload) => ({ ...head, kind, name, payload: reorder(payload) })
const local = { models: [model], flow: mine, prefs }
check('the same content in the account: not offered', offer(local, [there('batch_model', 'Motor', I.modelPayload(model)),
  there('batch_flow', 'Fluxo', I.flowPayload(mine)), there('preferences', 'default', I.prefsPayload(prefs))]).length === 0)
const clash = offer(local, [there('batch_model', 'Motor', I.modelPayload({ ...model, intercept: 0 })), there('batch_flow', 'Fluxo', { junk: 1 }),
  there('preferences', 'default', I.prefsPayload({ ...prefs, theme: 'dark' }))])
check('another content: offered as a conflict, with the account item', clash.length === 3 && clash.every((r) => r.remote && r.remote.revision === 2))
check('accounts asked: only strings, the last twenty', same(I.parseAsked('["a",1,"b"]'), ['a', 'b']) && same(I.parseAsked('{'), []) && I.parseAsked(JSON.stringify(Array(30).fill('x'))).length === 20)

// ── on screen only when signed in; nothing sent on its own ──
check('the button exists only signed in', read('components/account/AccountItemsButton.tsx').includes('if (!useSignedIn()) return null'))
check('the offer waits for the sign-in and the policy', read('components/account/AccountHost.tsx').includes('{me && !needsConsent(me) && <OfferDialog'))
check('the offer keeps no name or e-mail', read('components/account/OfferDialog.tsx').includes('account={me') === false && read('components/account/AccountHost.tsx').includes('account={me.created_at}'))
done()
