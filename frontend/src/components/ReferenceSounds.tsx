import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Download, FolderInput } from 'lucide-react'
import { useStore } from '../store/useStore'
import { uploadFiles, setCalibration as apiSetCalibration } from '../api/audioApi'
import { fetchReferenceCatalogue, fetchReferenceSound, referenceSoundUrl, type ReferenceCatalogue, type ReferenceSound } from '../api/referenceSounds'
import { toast } from '../store/useToast'
import { useLang } from '../i18n'
import { metricLabel } from './MetricSelector'
import type { MetricKey } from '../types'
import { messageOf } from '../api/errors'

/**
 * The library of reference sounds: the signals that define 1 sone, 1 acum, 1 asper, 1 vacil, a calibrator tone, tone bursts for the time
 * weighting and pink noise. Each one can be heard, downloaded (32-bit float WAV, full scale = 10 Pa) or opened in Post-Processing with
 * the calibration that makes it exact (100 mV/Pa, 1 V), the metric that it defines already chosen. The same files are run by the
 * validation suite, so the expected values listed here are checked on every push.
 */
export default function ReferenceSounds() {
  const lang = useLang((s) => s.lang)
  const L = lang === 'pt'
  const navigate = useNavigate()
  const { sessionId, addFiles, setCalibration, selectFile, setMetricKey, setViewMode } = useStore()
  const [cat, setCat] = useState<ReferenceCatalogue | null>(null)
  const [failed, setFailed] = useState('')            // what went wrong, said with its next step (#117)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setFailed('')
    fetchReferenceCatalogue().then((c) => { if (alive) setCat(c) }).catch((e) => { if (alive) setFailed(messageOf(e)) })
    return () => { alive = false }
  }, [lang, attempt])

  const open = async (s: ReferenceSound) => {
    if (!cat) return
    setBusy(s.id)
    try {
      const uploaded = await uploadFiles(sessionId, [await fetchReferenceSound(s)])
      addFiles(uploaded)
      const id = uploaded[0]?.audio_id
      if (id) {
        await apiSetCalibration(sessionId, id, cat.sensitivity_mv_pa, cat.fs_voltage)
        setCalibration(id, cat.sensitivity_mv_pa, cat.fs_voltage)
        selectFile(id)
        const first = s.expect[0]
        if (first?.analysis === 'octave') { setMetricKey('none'); setViewMode('octave') }
        else if (first?.metric) { setViewMode('normal'); setMetricKey(first.metric as MetricKey) }
      }
      toast.success(L ? `${s.file_name} aberto, calibrado com ${cat.sensitivity_mv_pa} mV/Pa.` : `${s.file_name} opened, calibrated with ${cat.sensitivity_mv_pa} mV/Pa.`)
      navigate('/post-processing')
    } catch (e: any) {
      toast.error((L ? 'Não foi possível abrir o som: ' : 'The sound could not be opened: ') + messageOf(e))
    } finally { setBusy(null) }
  }

  const num = (v: number) => Number(v.toPrecision(4)).toLocaleString(L ? 'pt-BR' : 'en-GB')
  const tol = (e: ReferenceSound['expect'][number]) => (e.relative ? `±${num(e.tolerance * 100)} %` : `±${num(e.tolerance)}${e.unit ? ' ' + e.unit : ''}`)
  const where = (e: ReferenceSound['expect'][number]) =>
    e.analysis === 'octave' ? (L ? 'vista 1/3 de oitava' : '1/3-octave view') : metricLabel(e.metric as MetricKey)

  if (failed) return (
    <div className="flex flex-col items-start gap-2 text-[13px]" data-testid="catalogue-failed">
      <p className="text-orange">{L ? 'Não foi possível carregar a biblioteca de sons.' : 'The library of sounds could not be loaded.'} {failed}</p>
      <button type="button" onClick={() => setAttempt((a) => a + 1)} className="btn btn-ghost btn-sm border border-border">{L ? 'Tentar de novo' : 'Try again'}</button>
    </div>
  )
  if (!cat) return <p className="text-xs text-teal animate-pulse">{L ? 'Carregando a biblioteca…' : 'Loading the library…'}</p>

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12px] text-amber/90 max-w-[72ch]">
        {L
          ? 'O nível de reprodução no seu fone ou alto-falante não é calibrado: comece com o volume baixo. Os sons vão de 40 dB (o de 1 sone, quase inaudível) a 94 dB (o calibrador), uma diferença de 54 dB entre os arquivos.'
          : 'The playback level on your headphones or loudspeaker is not calibrated: start with the volume low. The sounds range from 40 dB (the 1 sone one, nearly inaudible) to 94 dB (the calibrator), 54 dB apart between files.'}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {cat.sounds.map((s) => (
          <section key={s.id} className="rounded-lg border border-border bg-panel/40 p-3 flex flex-col gap-2" data-testid={`ref-${s.id}`}>
            <h4 className="text-[14px] font-semibold text-white">{s.title}</h4>
            <p className="text-[12px] text-slate-300 leading-relaxed">{s.about}</p>
            <table className="text-[12px]">
              <tbody>
                {s.expect.map((e, i) => (
                  <tr key={i} className="align-top">
                    <td className="pr-2 text-muted">{where(e)}</td>
                    <td className="pr-2 text-slate-300">{e.what}</td>
                    <td className="tabular-nums text-white whitespace-nowrap">{num(e.value)} {e.unit} <span className="text-muted">({tol(e)})</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-muted">{L ? 'Fonte: ' : 'Source: '}{s.source} · {num(s.seconds)} s, {num(s.fs / 1000)} kHz</p>
            <audio controls preload="none" src={referenceSoundUrl(s.id)} className="w-full h-8" aria-label={s.title} />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => open(s)} disabled={busy !== null}
                className="flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded border border-teal/50 text-teal hover:bg-teal/10 disabled:opacity-40">
                <FolderInput size={13} />{busy === s.id ? (L ? 'Abrindo…' : 'Opening…') : (L ? 'Abrir no Pós-Processamento' : 'Open in Post-Processing')}
              </button>
              <a href={referenceSoundUrl(s.id)} download={s.file_name}
                className="flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded border border-border text-slate-300 hover:text-white">
                <Download size={13} />{L ? 'Baixar WAV' : 'Download WAV'}
              </a>
            </div>
          </section>
        ))}
      </div>
      <p className="text-[12px] text-muted max-w-[72ch]">
        {L
          ? `Os arquivos são WAV de ponto flutuante de 32 bits em que o fundo de escala vale ${num(cat.full_scale_pa)} Pa. Para usá-los fora daqui, calibre com ${num(cat.sensitivity_mv_pa)} mV/Pa e fundo de escala de ${num(cat.fs_voltage)} V. “Abrir no Pós-Processamento” já faz isso e escolhe a métrica que o som define.`
          : `The files are 32-bit floating-point WAV whose full scale stands for ${num(cat.full_scale_pa)} Pa. To use them elsewhere, calibrate with ${num(cat.sensitivity_mv_pa)} mV/Pa and a ${num(cat.fs_voltage)} V full scale. “Open in Post-Processing” does that and picks the metric the sound defines.`}
      </p>
    </div>
  )
}
