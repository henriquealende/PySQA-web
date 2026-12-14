import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, Download, FolderInput, Pause, Play } from 'lucide-react'
import { useStore } from '../store/useStore'
import { uploadFiles, setCalibration as apiSetCalibration } from '../api/audioApi'
import { exampleSoundUrl, fetchExampleCatalogue, fetchExampleFile, type ExampleCatalogue, type ExampleLevel } from '../api/exampleSounds'
import { toast } from '../store/useToast'
import { useBusyWhile } from '../store/useBusy'
import { useLang, useT } from '../i18n'
import { metricLabel } from './MetricSelector'
import type { MetricKey } from '../types'
import { messageOf } from '../api/errors'

const LEVEL_TEXT: Record<ExampleLevel, { pt: string; en: string; cls: string }> = {
  low: { pt: 'Baixo', en: 'Low', cls: 'border-teal/30' },
  mid: { pt: 'Médio', en: 'Medium', cls: 'border-teal/55' },
  high: { pt: 'Alto', en: 'High', cls: 'border-teal' },
}

/**
 * The bank of example sounds (#116): for each sensation three versions in which one physical quantity grows (hear low, medium and
 * high), opened together in Post-Processing, compared (A = low), calibrated and with the metric chosen; and synthetic scenes (a fan,
 * a motor run-up with a tachometer) that open in the view that suits them. Shown in Documentation > Example sounds and in a dialog
 * of the empty Post-Processing page (`onOpened` closes it).
 */
export default function ExampleSounds({ compact = false, onOpened }: { compact?: boolean; onOpened?: () => void }) {
  const lang = useLang((s) => s.lang)
  const t = useT()
  const L = lang === 'pt'
  const navigate = useNavigate()
  const { sessionId, addFiles, setCalibration, selectFile, setCompareIds, setMetricKey, setViewMode, setOrderParams, setDeltaMode } = useStore()
  const [cat, setCat] = useState<ExampleCatalogue | null>(null)
  const [failed, setFailed] = useState('')            // what went wrong, said with its next step (#117)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  useBusyWhile(busy !== null, t('busy.examples'))

  useEffect(() => {
    let alive = true
    setFailed('')
    fetchExampleCatalogue().then((c) => { if (alive) setCat(c) }).catch((e) => { if (alive) setFailed(messageOf(e)) })
    return () => { alive = false }
  }, [lang, attempt])
  useEffect(() => () => { audio.current?.pause() }, [])

  const play = (id: string) => {
    audio.current?.pause()
    if (playing === id) { setPlaying(null); return }
    const a = new Audio(exampleSoundUrl(id))
    a.onended = () => setPlaying((p) => (p === id ? null : p))
    audio.current = a
    setPlaying(id)
    a.play().catch(() => setPlaying(null))
  }

  /** Uploads the files, calibrates each one (100 mV/Pa, 1 V) and returns their ids in the same order. */
  const upload = async (list: { id: string; file_name: string }[]): Promise<string[]> => {
    if (!cat) return []
    const files = await Promise.all(list.map((x) => fetchExampleFile(x.id, x.file_name)))
    const uploaded = await uploadFiles(sessionId, files)
    addFiles(uploaded)
    const ids = uploaded.map((u) => u.audio_id)
    for (const id of ids) {
      await apiSetCalibration(sessionId, id, cat.sensitivity_mv_pa, cat.fs_voltage)
      setCalibration(id, cat.sensitivity_mv_pa, cat.fs_voltage)
    }
    return ids
  }

  const done = (name: string) => {
    audio.current?.pause(); setPlaying(null)
    toast.success(L ? `${name}: aberto e calibrado.` : `${name}: opened and calibrated.`)
    onOpened?.()
    navigate('/post-processing')
  }
  const fail = (e: unknown) => toast.error((L ? 'Não foi possível abrir o exemplo: ' : 'The example could not be opened: ') + messageOf(e))

  const openScale = async (scaleId: string) => {
    const s = cat?.scales.find((x) => x.id === scaleId)
    if (!s) return
    setBusy(s.id)
    try {
      const ids = await upload(s.items)
      if (ids.length) {
        selectFile(ids[0]); setCompareIds(ids.slice(1)); setDeltaMode(false)
        setViewMode('normal'); setMetricKey(s.metric as MetricKey)
      }
      done(s.title)
    } catch (e) { fail(e) } finally { setBusy(null) }
  }

  const openScene = async (sceneId: string) => {
    const s = cat?.scenes.find((x) => x.id === sceneId)
    if (!s) return
    setBusy(s.id)
    try {
      const [id] = await upload([s])
      if (id) {
        selectFile(id); setCompareIds([])
        if (s.view === 'orders') { setOrderParams({ rpm_source: 'tacho', tacho_channel: s.channels - 1, ppr: 1 }); setMetricKey('none'); setViewMode('orders') }
        else { setViewMode('normal'); if (s.metric) setMetricKey(s.metric as MetricKey) }
      }
      done(s.title)
    } catch (e) { fail(e) } finally { setBusy(null) }
  }

  if (failed) return (
    <div className="flex flex-col items-start gap-2 text-[13px]" data-testid="catalogue-failed">
      <p className="text-orange">{L ? 'Não foi possível carregar os sons de exemplo.' : 'The example sounds could not be loaded.'} {failed}</p>
      <button type="button" onClick={() => setAttempt((a) => a + 1)} className="btn btn-ghost btn-sm border border-border">{L ? 'Tentar de novo' : 'Try again'}</button>
    </div>
  )
  if (!cat) return <p className="text-xs text-teal animate-pulse">{L ? 'Carregando os exemplos…' : 'Loading the examples…'}</p>

  const playBtn = (id: string, label: string, extra = '') => (
    <button type="button" key={id} onClick={() => play(id)} aria-pressed={playing === id} data-testid={`ex-play-${id}`}
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs text-slate-200 hover:bg-teal/10 ${playing === id ? 'bg-teal/15 text-white' : ''} ${extra}`}>
      {playing === id ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}{label}
    </button>
  )

  return (
    <div className="flex flex-col gap-4" data-testid="example-sounds">
      <p className="text-xs text-amber/90 max-w-[72ch]">
        {L ? 'Comece com o volume baixo: o nível no seu fone não é calibrado. Os sons de cada escala têm a mesma calibração, então compare-os entre si.'
          : 'Start with the volume low: the level on your headphones is not calibrated. The sounds of each scale share one calibration, so compare them with each other.'}
      </p>
      <section className="flex flex-col gap-2">
        <h3 className="eyebrow">{L ? 'Escalas: ouça baixo, médio e alto' : 'Scales: hear low, medium and high'}</h3>
        <div className={`grid gap-3 ${compact ? 'md:grid-cols-2' : 'lg:grid-cols-2'}`}>
          {cat.scales.map((s) => (
            <article key={s.id} id={`ex-${s.id}`} className="scroll-mt-4 rounded-lg border border-border bg-panel/40 p-3 flex flex-col gap-2" data-testid={`ex-scale-${s.id}`}>
              <h4 className="text-[14px] font-semibold text-white">{s.title}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{s.about}</p>
              <div className="flex flex-wrap gap-2">
                {s.items.map((it) => playBtn(it.id, `${LEVEL_TEXT[it.level][L ? 'pt' : 'en']} · ${it.label}`, LEVEL_TEXT[it.level].cls))}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                <button type="button" onClick={() => openScale(s.id)} disabled={busy !== null} data-testid={`ex-open-${s.id}`}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded border border-teal/50 text-teal hover:bg-teal/10 disabled:opacity-40">
                  <FolderInput size={13} aria-hidden="true" />{L ? 'Abrir os três e comparar' : 'Open the three and compare'}
                </button>
                <span className="text-xs text-muted">{L ? 'Métrica: ' : 'Metric: '}{metricLabel(s.metric as MetricKey)}</span>
                {!compact && (
                  <Link to={`/docs/glossario#${s.glossary}`} className="text-xs text-teal hover:underline flex items-center gap-1">
                    {L ? 'No glossário' : 'In the glossary'} <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="eyebrow">{L ? 'Cenas para experimentar (sintéticas)' : 'Scenes to try (synthetic)'}</h3>
        <div className={`grid gap-3 ${compact ? 'md:grid-cols-2' : 'lg:grid-cols-2'}`}>
          {cat.scenes.map((s) => (
            <article key={s.id} id={`ex-${s.id}`} className="scroll-mt-4 rounded-lg border border-border bg-panel/40 p-3 flex flex-col gap-2" data-testid={`ex-scene-${s.id}`}>
              <h4 className="text-[14px] font-semibold text-white">{s.title}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{s.about}</p>
              <div className="flex flex-wrap items-center gap-2">
                {playBtn(s.id, L ? 'Ouvir' : 'Listen', 'border-border')}
                <button type="button" onClick={() => openScene(s.id)} disabled={busy !== null} data-testid={`ex-open-${s.id}`}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border border-teal/50 text-teal hover:bg-teal/10 disabled:opacity-40">
                  <FolderInput size={13} aria-hidden="true" />{L ? 'Abrir no Pós-Processamento' : 'Open in Post-Processing'}
                </button>
                <a href={exampleSoundUrl(s.id)} download={s.file_name} className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border border-border text-slate-300 hover:text-white">
                  <Download size={13} aria-hidden="true" />WAV
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>
      <p className="text-xs text-muted max-w-[72ch]">
        {L ? `Arquivos WAV de ponto flutuante gerados pelo próprio PySQA (fundo de escala = ${cat.full_scale_pa} Pa). “Abrir” já calibra com ${cat.sensitivity_mv_pa} mV/Pa e ${cat.fs_voltage} V e escolhe a métrica; os valores são calculados na hora.`
          : `Floating-point WAV files generated by PySQA itself (full scale = ${cat.full_scale_pa} Pa). “Open” calibrates with ${cat.sensitivity_mv_pa} mV/Pa and ${cat.fs_voltage} V and picks the metric; the values are computed then.`}
      </p>
    </div>
  )
}
