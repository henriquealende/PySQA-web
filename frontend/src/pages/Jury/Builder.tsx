import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, Copy, Lock, Loader2, Play, Plus, Square, Trash2, Upload } from 'lucide-react'
import { useT } from '../../i18n'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { apiFetch } from '../../api/http'
import { getStreamUrl } from '../../api/audioApi'
import { analysisFiles } from '../../utils/fileRoles'
import NumberInput from '../../components/NumberInput'
import InfoTip from '../../components/ui/InfoTip'
import { JURY_METHODS, QUESTION_PRESETS, MAX_STIMULI, countedTrials, earLevel, estimateMinutes, levelRisk, newId, soundNumber, type JuryMethod, type JuryTest, type Stimulus } from './model'
import { EDGE_WARN_DB } from './stimulusLevels'
import { Player, base64ToBytes, bytesToBase64, decodeStimuli, describeAudio } from './audio'
import { useBusyWhile } from '../../store/useBusy'
import { useAuralStore } from '../../store/useAuralStore'
import { fetchHeadphoneLibrary, type HeadphoneLibrary } from '../../api/auralizationApi'
import { errorText } from '../../api/errors'

const MAX_TEST_MB = 200

function Card({ title, children, step, help }: { title: string; children: React.ReactNode; step: number; help?: string }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3">
      <h2 className="text-sm font-semibold flex items-center gap-2"><span className="w-5 h-5 rounded-full border border-teal/60 text-teal text-[11px] flex items-center justify-center">{step}</span>{title}{help && <InfoTip label={title}>{help}</InfoTip>}</h2>
      {children}
    </section>
  )
}

const input = 'bg-dark border border-field rounded px-2 py-1 text-sm text-fg focus:border-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'

/** Step "Build": stimuli, method and question, order, session, reproduction. A test that already has answers is locked. */
export default function Builder({ test, update, locked, onDuplicate }: {
  test: JuryTest; update: (p: Partial<JuryTest> | ((cur: JuryTest) => Partial<JuryTest> | null)) => void; locked: boolean; onDuplicate: () => void
}) {
  const t = useT()
  const { sessionId, files } = useStore()
  const usable = analysisFiles(files)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.jury'))
  const [playing, setPlaying] = useState<number | null>(null)
  const player = useRef(new Player())
  const local = useRef<HTMLInputElement>(null)
  const latest = useRef(test)
  latest.current = test

  // #108: the headphone field offers the headphones Audio Preparation knows (its library and the user's own files),
  // and the one chosen there; the test still keeps a plain name, so a model outside the list can be typed
  const [hpLib, setHpLib] = useState<HeadphoneLibrary | null>(null)
  useEffect(() => { void fetchHeadphoneLibrary().then(setHpLib).catch(() => undefined) }, [])
  const auralHp = useAuralStore((s) => s.headphone)
  const auralAssets = useAuralStore((s) => s.assets)
  const hpName = (id: string | null) => !id ? '' : id.startsWith('lib:')
    ? (hpLib?.items.find((i) => i.id === id)?.label ?? '')
    : (auralAssets.find((a) => a.asset_id === id)?.name ?? '')
  const auralHpName = auralHp.mode !== 'off' ? hpName(auralHp.asset) : ''
  const hpOptions = useMemo(() => [...new Set([
    ...auralAssets.filter((a) => a.kind === 'headphone').map((a) => a.name),
    ...(hpLib?.items.map((i) => i.label) ?? []),
  ])], [auralAssets, hpLib])

  const addBytes = async (name: string, mime: string, bytes: Uint8Array) => {
    const info = await describeAudio(bytes)
    const s: Stimulus = { id: newId('s'), name, mime: mime || 'audio/wav', data: bytesToBase64(bytes), ...info }
    return s
  }

  const addMany = async (items: (() => Promise<Stimulus>)[]) => {
    if (test.stimuli.length + items.length > MAX_STIMULI) { toast.error(t('jury.err.tooMany', { n: MAX_STIMULI })); return }
    setBusy(true)
    const testId = test.id
    const added: Stimulus[] = []
    for (const make of items) {
      try { added.push(await make()) } catch { toast.error(t('jury.err.decode')) }
    }
    setBusy(false)
    // Added to the test on screen when the action began, after what it holds now (another addition may have finished meanwhile)
    const now = latest.current
    if (now.id !== testId) return
    const all = [...now.stimuli, ...added]
    const mb = all.reduce((s, x) => s + x.data.length * 0.75, 0) / 1048576
    if (all.length > MAX_STIMULI) { toast.error(t('jury.err.tooMany', { n: MAX_STIMULI })); return }
    if (mb > MAX_TEST_MB) { toast.error(t('jury.err.tooLarge', { mb: Math.round(mb), max: MAX_TEST_MB })); return }
    update((cur) => (cur.id === testId ? { stimuli: [...cur.stimuli, ...added] } : null))
  }

  const fromSession = (audioId: string) => async () => {
    const f = files.find((x) => x.audio_id === audioId)!
    const res = await apiFetch(sessionId, getStreamUrl(sessionId, audioId))
    if (!res.ok) throw new Error(await errorText(res))
    return addBytes(f.name, res.headers.get('Content-Type') ?? 'audio/wav', new Uint8Array(await res.arrayBuffer()))
  }

  const play = async (i: number) => {
    if (playing === i) { player.current.stop(); setPlaying(null); return }
    const [buf] = await decodeStimuli([test.stimuli[i]])
    setPlaying(i)
    player.current.play(buf, () => setPlaying(null))
  }

  const move = (i: number, d: -1 | 1) => {
    const a = test.stimuli.slice(); const j = i + d
    if (j < 0 || j >= a.length) return
    ;[a[i], a[j]] = [a[j], a[i]]
    update({ stimuli: a })
  }

  const setMethod = (m: JuryMethod) => update({ method: m, question: t(`jury.q.${QUESTION_PRESETS[m][0]}`) })

  // Warnings that make a test unfair without meaning to: very different durations or levels
  const warnings = useMemo(() => {
    const w: string[] = []
    const s = test.stimuli
    if (s.length >= 2) {
      const d = s.map((x) => x.durationS), l = s.map((x) => x.rmsDbfs)
      if (Math.max(...d) > 1.5 * Math.min(...d)) w.push(t('jury.warn.duration', { min: Math.min(...d).toFixed(1), max: Math.max(...d).toFixed(1) }))
      if (Math.max(...l) - Math.min(...l) > 15) w.push(t('jury.warn.level', { db: (Math.max(...l) - Math.min(...l)).toFixed(0) }))
    }
    if (s.some((x) => x.peakDbfs > -0.1)) w.push(t('jury.warn.clip'))
    const cut = s.flatMap((x, i) => ((x.edgeDb ?? -200) > EDGE_WARN_DB ? [soundNumber(i)] : []))
    if (cut.length) w.push(t('jury.warn.edges', { list: cut.join(', ') }))
    if (s.some((x) => x.sampleRate !== s[0].sampleRate)) w.push(t('jury.warn.rate'))
    const risk = levelRisk(test)
    if (risk?.warn) w.push(t('jury.warn.highLevel', { db: risk.maxDb.toFixed(0), unit: risk.unit }))
    return w
  }, [test.stimuli, test.fsDbSpl, t])   // eslint-disable-line react-hooks/exhaustive-deps

  const n = test.stimuli.length
  const enough = test.method === 'paired' ? n >= 2 : n >= 1
  const dis = locked

  return (
    <div className="flex flex-col gap-4" data-testid="jury-builder">
      {locked && (
        <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded px-3 py-2 flex items-center gap-2">
          <Lock size={14} aria-hidden="true" />{t('jury.locked')}
          <button onClick={onDuplicate} className="btn btn-sm btn-secondary ml-auto"><Copy size={13} aria-hidden="true" />{t('jury.duplicate')}</button>
        </p>
      )}

      <label className="flex flex-col gap-1 text-xs text-muted">{t('jury.field.title')}
        <input value={test.title} onChange={(e) => update({ title: e.target.value })} className={input} data-testid="jury-title" />
      </label>

      <Card step={1} title={t('jury.step.stimuli')} help={t('jury.stimuliHelp')}>
        <div className="flex flex-wrap items-center gap-2">
          <select value={pick} onChange={(e) => setPick(e.target.value)} disabled={dis || busy || !usable.length} className={clsx(input, 'min-w-[14rem]')} aria-label={t('jury.fromPp')}>
            <option value="">{usable.length ? t('jury.fromPpPick') : t('jury.fromPpNone')}</option>
            {usable.map((f) => <option key={f.audio_id} value={f.audio_id}>{f.name} · {f.duration_s.toFixed(1)} s</option>)}
          </select>
          <button disabled={dis || busy || !pick} onClick={() => { void addMany([fromSession(pick)]); setPick('') }} className="btn btn-sm btn-secondary"><Plus size={13} aria-hidden="true" />{t('jury.add')}</button>
          <button disabled={dis || busy || !usable.length} onClick={() => void addMany(usable.filter((f) => !test.stimuli.some((s) => s.name === f.name)).map((f) => fromSession(f.audio_id)))} className="btn btn-sm btn-ghost">{t('jury.addAll')}</button>
          <span className="text-xs text-muted">{t('jury.or')}</span>
          <button disabled={dis || busy} onClick={() => local.current?.click()} className="btn btn-sm btn-secondary"><Upload size={13} aria-hidden="true" />{t('jury.fromDisk')}</button>
          <input ref={local} type="file" multiple accept=".wav,.flac,audio/wav,audio/flac,audio/x-wav" className="hidden" data-testid="jury-stim-input"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []); e.target.value = ''
              void addMany(fs.map((f) => async () => addBytes(f.name, f.type, new Uint8Array(await f.arrayBuffer()))))
            }} />
          {busy && <Loader2 size={16} className="animate-spin text-teal" aria-label={t('jury.loading')} />}
        </div>
        {n > 0 && (
          <table className="w-full text-xs">
            <thead><tr className="text-muted text-left">
              <th className="py-1 pr-2">{t('jury.col.n')}</th><th className="pr-2">{t('jury.col.file')}</th><th className="pr-2 text-right">{t('jury.col.duration')}</th>
              <th className="pr-2 text-right">RMS (dBFS)</th><th className="pr-2 text-right">{t('jury.col.ear')}</th><th />
            </tr></thead>
            <tbody>
              {test.stimuli.map((s, i) => {
                const ear = earLevel(test, s)
                return (
                  <tr key={s.id} className="border-t border-border" data-testid="jury-stimulus">
                    <td className="py-1 pr-2 text-muted">{soundNumber(i)}</td>
                    <td className="pr-2 [overflow-wrap:anywhere] max-w-[18rem]" title={s.name}>{s.name}</td>
                    <td className="pr-2 text-right tabular-nums">{s.durationS.toFixed(2)} s</td>
                    <td className="pr-2 text-right tabular-nums">{s.rmsDbfs.toFixed(1)}</td>
                    <td className="pr-2 text-right tabular-nums">{ear == null ? '—' : ear.toFixed(1)}</td>
                    <td className="text-right whitespace-nowrap">
                      <button onClick={() => void play(i)} className="icon-btn icon-btn-ghost !w-7 !h-7" aria-label={t(playing === i ? 'jury.stop' : 'jury.listen')}>{playing === i ? <Square size={12} /> : <Play size={12} />}</button>
                      <button onClick={() => move(i, -1)} disabled={dis || i === 0} className="icon-btn icon-btn-ghost !w-7 !h-7" aria-label={t('jury.up')}>↑</button>
                      <button onClick={() => move(i, 1)} disabled={dis || i === n - 1} className="icon-btn icon-btn-ghost !w-7 !h-7" aria-label={t('jury.down')}>↓</button>
                      <button title={t('jury.remove')} onClick={() => update({ stimuli: test.stimuli.filter((_, k) => k !== i) })} disabled={dis} className="icon-btn icon-btn-ghost !w-7 !h-7 hover:!text-orange" aria-label={t('jury.remove')}><Trash2 size={12} /></button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {warnings.map((w) => <p key={w} className="text-[11px] text-amber-300 flex items-start gap-1.5"><AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />{w}</p>)}
      </Card>

      <Card step={2} title={t('jury.step.method')}>
        <div className="grid sm:grid-cols-3 gap-2" role="radiogroup" aria-label={t('jury.step.method')}>
          {JURY_METHODS.map((m) => (
            <button key={m} role="radio" aria-checked={test.method === m} disabled={dis} onClick={() => setMethod(m)} data-testid={`jury-method-${m}`}
              className={clsx('text-left rounded-md border p-3 transition-colors', test.method === m ? 'border-teal bg-teal/10' : 'border-field bg-panel hover:border-teal/60')}>
              <span className="block text-sm font-semibold">{t(`jury.method.${m}`)}</span>
              <span className="block text-[11px] text-muted mt-1">{t(`jury.methodHelp.${m}`)}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1 text-xs text-muted">
          <span className="flex items-center gap-2">{t('jury.field.question')}
            {QUESTION_PRESETS[test.method].length > 1 && QUESTION_PRESETS[test.method].map((q) => (
              <button key={q} disabled={dis} onClick={() => update({ question: t(`jury.q.${q}`) })} className="underline hover:text-fg">{t(`jury.qName.${q}`)}</button>
            ))}
          </span>
          <input value={test.question} disabled={dis} onChange={(e) => update({ question: e.target.value })} className={input} />
        </div>
        {test.method === 'scale' && (
          <div className="flex flex-wrap gap-3 text-xs text-muted">
            <label className="flex items-center gap-2">0 = <input value={test.scaleEnds[0]} disabled={dis} onChange={(e) => update({ scaleEnds: [e.target.value, test.scaleEnds[1]] })} className={input} /></label>
            <label className="flex items-center gap-2">10 = <input value={test.scaleEnds[1]} disabled={dis} onChange={(e) => update({ scaleEnds: [test.scaleEnds[0], e.target.value] })} className={input} /></label>
          </div>
        )}
        {test.method === 'semantic' && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">{t('jury.field.adjectives')}</span>
            {test.adjectives.map(([a, b], k) => (
              <div key={k} className="flex items-center gap-2">
                <input value={a} disabled={dis} aria-label={t('jury.adjLeft', { n: k + 1 })} onChange={(e) => update({ adjectives: test.adjectives.map((p, j) => (j === k ? [e.target.value, p[1]] : p)) })} className={clsx(input, 'w-40')} />
                <span className="text-muted text-xs">1 · · · 7</span>
                <input value={b} disabled={dis} aria-label={t('jury.adjRight', { n: k + 1 })} onChange={(e) => update({ adjectives: test.adjectives.map((p, j) => (j === k ? [p[0], e.target.value] : p)) })} className={clsx(input, 'w-40')} />
                <button title={t('jury.remove')} disabled={dis || test.adjectives.length <= 1} onClick={() => update({ adjectives: test.adjectives.filter((_, j) => j !== k) })} className="icon-btn icon-btn-ghost !w-7 !h-7" aria-label={t('jury.remove')}><Trash2 size={12} /></button>
              </div>
            ))}
            <button disabled={dis || test.adjectives.length >= 12} onClick={() => update({ adjectives: [...test.adjectives, ['', '']] })} className="btn btn-sm btn-ghost self-start"><Plus size={13} aria-hidden="true" />{t('jury.addPair')}</button>
          </div>
        )}
      </Card>

      <Card step={3} title={t('jury.step.order')} help={t('jury.orderHelp')}>
        {test.method === 'paired' ? (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={test.bothOrders} disabled={dis} onChange={(e) => update({ bothOrders: e.target.checked })} />{t('jury.bothOrders')}</label>
        ) : (
          <label className="flex items-center gap-2 text-sm">{t('jury.presentations')}
            <select value={test.presentations} disabled={dis} onChange={(e) => update({ presentations: Number(e.target.value) })} className={input}>
              {[1, 2, 3].map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        )}
      </Card>

      <Card step={4} title={t('jury.step.session')}>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="flex items-center gap-2">
            <label className="flex items-center gap-2"><input type="checkbox" checked={test.familiarize} disabled={dis} onChange={(e) => update({ familiarize: e.target.checked })} data-testid="jury-familiarize" />{t('jury.familiarize')}</label>
            <InfoTip label={t('jury.familiarize')}>{t('jury.familiarizeHelp')}</InfoTip>
          </span>
          <label className="flex items-center gap-2">{t('jury.training')}
            <select value={test.training} disabled={dis} onChange={(e) => update({ training: Number(e.target.value) })} className={input}>{[0, 1, 2, 3, 4, 5].map((k) => <option key={k} value={k}>{k}</option>)}</select>
          </label>
          <label className="flex items-center gap-2">{t('jury.pauseEvery')}
            <select value={test.pauseEvery} disabled={dis} onChange={(e) => update({ pauseEvery: Number(e.target.value) })} className={input}>{[0, 10, 15, 20, 30, 40].map((k) => <option key={k} value={k}>{k || t('jury.never')}</option>)}</select>
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={test.askAge} disabled={dis} onChange={(e) => update({ askAge: e.target.checked })} />{t('jury.askAge')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={test.askHearing} disabled={dis} onChange={(e) => update({ askHearing: e.target.checked })} />{t('jury.askHearing')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={test.headphoneCheck} disabled={dis} onChange={(e) => update({ headphoneCheck: e.target.checked })} />{t('jury.headphoneCheck')}</label>
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm">{t('jury.pin')}
          <input type="text" value={test.researcherPin} disabled={dis} maxLength={32} autoComplete="off" spellCheck={false}
            onChange={(e) => update({ researcherPin: e.target.value })} className={clsx(input, 'w-36')} placeholder={t('jury.pinPh')} data-testid="jury-pin" />
          <InfoTip label={t('jury.pin')}>{t('jury.pinHelp')}</InfoTip>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">{t('jury.field.consent')}
          <textarea value={test.consent} disabled={dis} rows={5} onChange={(e) => update({ consent: e.target.value })} className={input} />
        </label>
        <p className="text-[11px] text-muted">{t('jury.ethics')}</p>
      </Card>

      <Card step={5} title={t('jury.step.level')} help={t('jury.levelHelp')}>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">{t('jury.fsDbSpl')}
            <NumberInput value={test.fsDbSpl} onChange={(v) => update({ fsDbSpl: v })} title={t('jury.fsDbSpl')} disabled={dis} className="w-20" />
            <span className="text-xs text-muted">dB SPL</span>
          </label>
          <label className="flex items-center gap-2">{t('jury.headphone')}
            <input value={test.headphone} disabled={dis} onChange={(e) => update({ headphone: e.target.value })} className={clsx(input, 'w-64')}
              placeholder={t('jury.headphonePh')} list="jury-hp-list" data-testid="jury-headphone" />
            <datalist id="jury-hp-list">{hpOptions.map((n) => <option key={n} value={n} />)}</datalist>
          </label>
          {auralHpName && test.headphone !== auralHpName && !dis && (
            <button type="button" onClick={() => update({ headphone: auralHpName })} className="btn btn-secondary btn-sm" data-testid="jury-hp-aural">
              {t('jury.headphoneFromAural', { name: auralHpName })}
            </button>
          )}
        </div>
        {test.fsDbSpl == null && <p className="text-[11px] text-amber-300 flex items-start gap-1.5"><AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />{t('jury.warn.noCal')}</p>}
      </Card>

      <p className="text-sm text-muted" data-testid="jury-summary">
        {enough
          ? t('jury.summary', { n, trials: countedTrials(test), min: Math.max(1, Math.round(estimateMinutes(test))) })
          : t(test.method === 'paired' ? 'jury.needTwo' : 'jury.needOne')}
      </p>
    </div>
  )
}
