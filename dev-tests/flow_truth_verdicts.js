// Verdicts of a batch flow result (#230): the browser's own logic (utils/flowBatch.ts) on a FlowResult JSON written by
// test_flow_truth.py. Usage: node dev-tests/flow_truth_verdicts.js <result.json>  ->  prints JSON {verdicts, limits} on stdout.
const fs = require('fs')
const { loadTs } = require('./ts_load')
const B = loadTs('utils/flowBatch.ts')
const res = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const fb = B.flowBatch(res, res.flow)
const name = Object.fromEntries(res.files.map(f => [f.audio_id, f.name]))
const out = { verdicts: {}, limits: [], flags: {} }
for (const [id, v] of Object.entries(fb.verdicts)) out.verdicts[name[id]] = { pass: v.pass, failed: v.failed, open: v.open }
for (const l of fb.limits) out.limits.push({ id: l.block.id, problem: l.problem ?? null, refN: l.refN ?? null,
  files: Object.fromEntries(l.files.map(f => [name[f.audio_id], { pass: f.pass, margin: f.margin, reason: f.reason ?? null }])) })
for (const [job, m] of Object.entries(fb.flags)) for (const [id, fl] of Object.entries(m)) (out.flags[name[id]] ??= []).push(...fl.map(f => `${job}:${f.kind}`))
process.stdout.write(JSON.stringify(out))
