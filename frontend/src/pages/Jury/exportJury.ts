/**
 * Files of the listening test, all made in the browser: the test itself (`.pysqa-teste`, JSON with the stimuli) and the
 * results (XLSX with the analysis, the listeners, every answer and the metadata; CSV with every answer and the metadata as
 * `#` lines). Nothing goes through the server.
 */
import { downloadBlob, csvFromColumns, slug } from '../../api/exportApi'
import { getVersionInfo, librariesText } from '../../api/provenance'
import { t } from '../../i18n'
import { buildXlsx, type XlsxCell, type XlsxSheet } from '../../utils/xlsxLite'
import { ANSWERS_EXT, JURY_EXT, answersFile, earLevel, headphoneText, referenceDbfs, soundNumber, type JurySession, type JuryTest } from './model'
import { SCALE_RANGE, SEMANTIC_RANGE, adjectivePick, analyzePaired, analyzeRatings, scalePick } from './juryStats'

const r3 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000)
const p6 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Number(v.toPrecision(3)))
const r1 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)

export function downloadTestFile(test: JuryTest): void {
  downloadBlob(new Blob([JSON.stringify(test)], { type: 'application/json' }), `${slug(test.title) || 'teste'}${JURY_EXT}`)
}

/** Every session of the test, as a file that Results opens again (here or on another computer with the same test). */
export function downloadAnswersFile(test: JuryTest, sessions: JurySession[]): void {
  downloadBlob(new Blob([JSON.stringify(answersFile(test, sessions))], { type: 'application/json' }), `${slug(test.title) || 'teste'}${ANSWERS_EXT}`)
}

/** Text of one answer: the sound chosen, the 0–10 rating or the adjective ratings. */
export function answerText(test: JuryTest, v: number | number[]): string {
  if (Array.isArray(v)) return v.map((x, k) => `${test.adjectives[k]?.[0]}–${test.adjectives[k]?.[1]}: ${x}`).join('; ')
  return test.method === 'paired' ? `${t('jury.sound')} ${soundNumber(v)}` : String(v)
}

async function metadataRows(test: JuryTest, sessions: JurySession[], included: Set<string>): Promise<[string, string][]> {
  const v = await getVersionInfo()
  const rows: [string, string][] = [
    [t('jury.meta.app'), v ? `${v.app} ${v.version}` : 'PySQA Web'],
    [t('jury.meta.libs'), v ? librariesText(v) : ''],
    [t('jury.meta.date'), new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
    [t('jury.meta.test'), test.title],
    [t('jury.meta.created'), test.created],
    [t('jury.meta.method'), t(`jury.method.${test.method}`)],
    [t('jury.meta.question'), test.question],
  ]
  if (test.method === 'paired') rows.push([t('jury.meta.orders'), t(test.bothOrders ? 'jury.meta.bothOrders' : 'jury.meta.oneOrder')])
  else rows.push([t('jury.meta.presentations'), String(test.presentations)])
  if (test.method === 'scale') rows.push([t('jury.meta.scaleEnds'), `0 = ${test.scaleEnds[0]}; 10 = ${test.scaleEnds[1]}`])
  if (test.method === 'semantic') rows.push([t('jury.meta.adjectives'), test.adjectives.map(([a, b]) => `${a} (1) – ${b} (7)`).join('; ')])
  rows.push(
    [t('jury.meta.familiarize'), t(test.familiarize ? 'jury.yes' : 'jury.no')],
    [t('jury.meta.training'), String(test.training)],
    [t('jury.meta.refTone'), `${referenceDbfs(test).toFixed(1)} dBFS${test.fsDbSpl != null ? `; ${(test.fsDbSpl + referenceDbfs(test)).toFixed(1)} dB SPL` : ''}`],
    [t('jury.meta.headphone'), test.headphone || '—'],
    [t('jury.meta.fsDbSpl'), test.fsDbSpl == null ? t('jury.meta.notCalibrated') : `${test.fsDbSpl} dB SPL`],
    [t('jury.meta.headphoneCheck'), test.headphoneCheck ? t('jury.meta.headphoneCheckOn') : t('jury.meta.off')],
  )
  test.stimuli.forEach((s, i) => {
    const ear = earLevel(test, s)
    rows.push([`${t('jury.sound')} ${soundNumber(i)}`, `${s.name}; ${s.durationS.toFixed(2)} s; ${s.sampleRate} Hz; ${s.channels} ch; RMS ${s.rmsDbfs.toFixed(1)} dBFS${ear != null ? `; ${ear.toFixed(1)} dB SPL` : ''}`])
  })
  rows.push(
    [t('jury.meta.listeners'), sessions.map((s) => `${s.participant}${included.has(s.id) ? '' : ` (${t('jury.meta.excluded')})`}`).join(', ')],
    [t('jury.meta.seeds'), sessions.map((s) => `${s.participant}: ${s.seed}`).join('; ')],
    [t('jury.meta.consent'), test.consent],
    [t('jury.meta.note'), t('jury.meta.noteText')],
  )
  return rows
}

function resultSheets(test: JuryTest, sessions: JurySession[], included: Set<string>): XlsxSheet[] {
  const n = test.stimuli.length
  const inc = (s: JurySession) => included.has(s.id)
  const label = (i: number) => `${t('jury.sound')} ${soundNumber(i)}`
  const sheets: XlsxSheet[] = []
  const listenerRows: XlsxCell[][] = []
  if (test.method === 'paired') {
    const r = analyzePaired(n, sessions, inc)
    sheets.push({
      name: t('jury.x.results'), widths: [12, 30, 14, 14, 14, 12],
      rows: [
        [t('jury.sound'), t('jury.x.file'), t('jury.x.bt'), t('jury.x.ciLow'), t('jury.x.ciHigh'), t('jury.x.wins')],
        ...test.stimuli.map((s, i) => [label(i), s.name, r3(r.scale[i]), r3(r.ci[i]?.[0]), r3(r.ci[i]?.[1]), r.wins[i].reduce((a, b) => a + b, 0)]),
        [],
        [t('jury.x.u'), r3(r.u)],
        [t('jury.x.uP'), p6(r.uTest?.p), r.uTest ? t(r.uTest.exact ? 'jury.x.exact' : 'jury.x.byChi2') : null],
        [t('jury.x.firstSide'), r.side ? r3(r.side.first / r.side.n) : null, t('jury.x.binomP'), p6(r.side?.p)],
        [t('jury.x.nListeners'), r.listeners],
      ],
    })
    sheets.push({
      name: t('jury.x.matrix'),
      rows: [[t('jury.x.matrixCorner'), ...test.stimuli.map((_, j) => label(j))], ...r.wins.map((row, i) => [label(i), ...row.map((v, j) => (i === j ? null : v))])],
    })
    listenerRows.push([t('jury.x.participant'), t('jury.x.included'), 'ζ', t('jury.x.triads'), t('jury.x.pRandom'), t('jury.x.repeatAgree'), t('jury.x.firstSide'), t('jury.x.binomP')])
    r.perListener.forEach((l) => listenerRows.push([l.participant, t(included.has(l.id) ? 'jury.yes' : 'jury.no') + (l.flagged ? ` (${t('jury.x.flagged')})` : ''), r3(l.zeta), l.triads, r3(l.pRandom), r3(l.repeatAgreement), r3(l.firstSide), p6(l.firstSideP)]))
  } else {
    const picks = test.method === 'scale' ? [{ name: t('jury.x.rating'), pick: scalePick }] : test.adjectives.map(([a, b], k) => ({ name: `${a}–${b}`, pick: adjectivePick(k) }))
    const results = picks.map((p) => ({ ...p, r: analyzeRatings(n, sessions, p.pick, inc, test.method === 'scale' ? SCALE_RANGE : SEMANTIC_RANGE) }))
    const head: XlsxCell[] = [t('jury.sound'), t('jury.x.file')]
    results.forEach((x) => head.push(`${x.name} · ${t('jury.x.mean')}`, `${x.name} · ${t('jury.x.sd')}`, `${x.name} · ${t('jury.x.ciLow')}`, `${x.name} · ${t('jury.x.ciHigh')}`))
    sheets.push({
      name: t('jury.x.results'),
      rows: [
        head,
        ...test.stimuli.map((s, i) => [label(i), s.name, ...results.flatMap((x) => { const p = x.r.perStimulus[i]; return [r3(p.mean), r3(p.sd), r3(p.ci?.[0]), r3(p.ci?.[1])] })]),
        [],
        ...results.flatMap((x): XlsxCell[][] => [[`W · ${x.name}`, r3(x.r.w)], ...(x.r.wTest ? [[t('jury.x.friedman', { df: x.r.wTest.df }), r3(x.r.wTest.chi2), 'p', p6(x.r.wTest.p)]] : [])]),
        ...(results.some((x) => x.r.perStimulus.some((p) => p.ciCut)) ? [[t('jury.res.ciCut')]] : []),
        [t('jury.x.nListeners'), results[0]?.r.listeners ?? 0],
      ],
    })
    listenerRows.push([t('jury.x.participant'), t('jury.x.included'), ...results.map((x) => `${t('jury.x.repeatDiff')} · ${x.name}`)])
    sessions.forEach((s, k) => listenerRows.push([s.participant, t(included.has(s.id) ? 'jury.yes' : 'jury.no'), ...results.map((x) => r3(x.r.repeatDiff[k]))]))
  }
  const extra = listenerRows[0]
  extra.push(t('jury.x.age'), t('jury.x.hearing'), t('jury.x.headphoneScore'), t('jury.x.started'), t('jury.x.finished'), t('jury.x.medianRt'))
  sessions.forEach((s, k) => {
    const rts = s.answers.filter((a) => !a.training).map((a) => a.rtMs).sort((a, b) => a - b)
    listenerRows[k + 1].push(s.ageBand ?? '', s.hearingIssue ? t(`jury.${s.hearingIssue}`) : '', headphoneText(s), s.started, s.finished ?? t('jury.x.unfinished'), rts.length ? r1(rts[Math.floor(rts.length / 2)] / 1000) : null)
  })
  sheets.push({ name: t('jury.x.listeners'), rows: listenerRows })
  return sheets
}

/** Every answer, one per row (the "long" format statistics software reads). */
function answerColumns(test: JuryTest, sessions: JurySession[], included: Set<string>): Record<string, XlsxCell[]> {
  const cols: Record<string, XlsxCell[]> = {}
  const add = (k: string, v: XlsxCell) => { (cols[k] ??= []).push(v) }
  const P = t('jury.x.participant'), SE = t('jury.x.session'), I = t('jury.x.included'), ST = t('jury.x.status'), N = t('jury.x.trial'), TR = t('jury.x.practice')
  for (const s of sessions) s.answers.forEach((a, k) => {
    add(P, s.participant); add(SE, s.id); add(I, t(included.has(s.id) ? 'jury.yes' : 'jury.no')); add(ST, s.finished ? t('jury.res.finished') : t('jury.x.unfinished'))
    add(N, k + 1); add(TR, t(a.training ? 'jury.yes' : 'jury.no'))
    if (test.method === 'paired') {
      add(t('jury.x.soundA'), soundNumber(a.stimuli[0])); add(t('jury.x.soundB'), soundNumber(a.stimuli[1]))
      add(t('jury.x.chosen'), typeof a.value === 'number' ? soundNumber(a.value) : null)
    } else {
      add(t('jury.sound'), soundNumber(a.stimuli[0]))
      if (test.method === 'scale') add(t('jury.x.rating'), typeof a.value === 'number' ? a.value : null)
      else test.adjectives.forEach(([x, y], j) => add(`${x}–${y}`, Array.isArray(a.value) ? a.value[j] : null))
    }
    add(t('jury.x.rt'), r3(a.rtMs / 1000)); add(t('jury.x.time'), a.at)
  })
  return cols
}

export async function exportXlsx(test: JuryTest, sessions: JurySession[], included: Set<string>): Promise<void> {
  const cols = answerColumns(test, sessions, included)
  const names = Object.keys(cols)
  const answers: XlsxCell[][] = [names, ...Array.from({ length: cols[names[0]]?.length ?? 0 }, (_, i) => names.map((k) => cols[k][i]))]
  const meta = await metadataRows(test, sessions, included)
  const bytes = buildXlsx([
    ...resultSheets(test, sessions, included),
    { name: t('jury.x.answers'), rows: answers },
    { name: 'Metadata', rows: [[t('jury.meta.field'), t('jury.meta.value')], ...meta], widths: [28, 90] },
  ])
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${slug(test.title) || 'teste'}_juri.xlsx`)
}

export async function exportCsv(test: JuryTest, sessions: JurySession[], included: Set<string>): Promise<void> {
  const meta = await metadataRows(test, sessions, included)
  const lines = meta.map(([k, v]) => `# ${k}: ${v.replace(/[\r\n]+/g, ' ')}`)
  downloadBlob(new Blob(['﻿', csvFromColumns(answerColumns(test, sessions, included) as any, lines)], { type: 'text/csv;charset=utf-8' }), `${slug(test.title) || 'teste'}_juri.csv`)
}
