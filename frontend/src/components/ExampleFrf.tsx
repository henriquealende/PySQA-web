import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Download, FolderInput } from 'lucide-react'
import { fetchFrfExamples, frfExampleUrl, openFrfExample, type FrfExampleCatalogue, type FrfExampleId } from '../api/exampleFrf'
import { messageOf } from '../api/errors'
import { toast } from '../store/useToast'
import { useBusyWhile } from '../store/useBusy'
import { currentLocale, useLang, useT } from '../i18n'

/**
 * Example measurements of System Analysis (#137): three records of one simulated three-mass bar (shaker, shaker with a noisy load
 * cell, impact hammer), opened with force -> accelerations and the settings that suit them, each also downloadable as UFF (#170),
 * plus the FRF set of the shaker test as UFF (opened in the MDOF view), and the exact modes the analysis should find. Shown in Documentation > Example sounds and in a dialog of the empty System Analysis page (`onOpened` closes it).
 */
export default function ExampleFrf({ compact = false, onOpened }: { compact?: boolean; onOpened?: () => void }) {
  const lang = useLang((s) => s.lang)
  const t = useT()
  const L = lang === 'pt'
  const navigate = useNavigate()
  const [cat, setCat] = useState<FrfExampleCatalogue | null>(null)
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  useBusyWhile(busy !== null, t('busy.frfExamples'))

  useEffect(() => {
    let alive = true
    setFailed('')
    fetchFrfExamples().then((c) => { if (alive) setCat(c) }).catch((e) => { if (alive) setFailed(messageOf(e)) })
    return () => { alive = false }
  }, [lang, attempt])

  const open = async (id: FrfExampleId, title: string) => {
    setBusy(id)
    try {
      await openFrfExample(id)
      toast.success(L ? `${title}: aberto.` : `${title}: opened.`)
      onOpened?.()
      navigate('/system-analysis')
    } catch (e) {
      toast.error((L ? 'Não foi possível abrir o exemplo: ' : 'The example could not be opened: ') + messageOf(e))
    } finally { setBusy(null) }
  }

  if (failed) return (
    <div className="flex flex-col items-start gap-2 text-[13px]" data-testid="frf-catalogue-failed">
      <p className="text-orange">{L ? 'Não foi possível carregar as medições de exemplo.' : 'The example measurements could not be loaded.'} {failed}</p>
      <button type="button" onClick={() => setAttempt((a) => a + 1)} className="btn btn-ghost btn-sm border border-border">{L ? 'Tentar de novo' : 'Try again'}</button>
    </div>
  )
  if (!cat) return <p className="text-xs text-teal animate-pulse">{L ? 'Carregando os exemplos…' : 'Loading the examples…'}</p>

  const loc = currentLocale()
  const n = (v: number, d: number) => v.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d })
  return (
    <div className="flex flex-col gap-4" data-testid="example-frf">
      <div className={`grid gap-3 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4'}`}>
        {cat.examples.map((e) => (
          <article key={e.id} id={`frf-${e.id}`} className="scroll-mt-4 rounded-lg border border-border bg-panel/40 p-3 flex flex-col gap-2" data-testid={`frf-ex-${e.id}`}>
            <h4 className="text-[14px] font-semibold text-fg">{e.title}</h4>
            <p className="text-xs text-fg-soft leading-relaxed flex-1">{e.about}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => open(e.id, e.title)} disabled={busy !== null} data-testid={`frf-open-${e.id}`}
                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border border-teal/50 text-teal hover:bg-teal/10 disabled:opacity-40">
                <FolderInput size={13} aria-hidden="true" />{L ? 'Abrir na Análise de Sistemas' : 'Open in System Analysis'}
              </button>
              {e.formats.map((fmt) => (
                <a key={fmt} href={frfExampleUrl(e.id, fmt)} download={e.files[fmt]} data-testid={`frf-dl-${e.id}-${fmt}`}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border border-border text-fg-soft hover:text-fg">
                  <Download size={13} aria-hidden="true" />{fmt.toUpperCase()}
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
      <section className="flex flex-col gap-2" data-testid="frf-exact-modes">
        <h3 className="eyebrow">{L ? 'O que a análise deve encontrar' : 'What the analysis should find'}</h3>
        <div className="overflow-x-auto">
          <table className="text-xs text-fg border-collapse">
            <thead>
              <tr className="text-muted text-left">
                <th className="pr-4 py-1 font-medium">{L ? 'Modo' : 'Mode'}</th>
                <th className="pr-4 py-1 font-medium">f (Hz)</th>
                <th className="pr-4 py-1 font-medium">ζ (%)</th>
                {cat.modes.shapes[0].map((_, k) => <th key={k} className="pr-4 py-1 font-medium">{L ? `Forma, massa ${k + 1}` : `Shape, mass ${k + 1}`}</th>)}
              </tr>
            </thead>
            <tbody>
              {cat.modes.freq_hz.map((f, i) => (
                <tr key={i} className="border-t border-border/60">
                  <td className="pr-4 py-1">{i + 1}</td>
                  <td className="pr-4 py-1 tabular-nums">{n(f, 1)}</td>
                  <td className="pr-4 py-1 tabular-nums">{n(cat.modes.damping_pct[i], 2)}</td>
                  {cat.modes.shapes[i].map((v, k) => <td key={k} className="pr-4 py-1 tabular-nums">{n(v, 2)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-muted max-w-[72ch]">
        {L ? `Barra simulada de três massas e molas, presa numa ponta; força na massa ${cat.force_point}, acelerômetros nas três massas. Tabelas CSV com o tempo na primeira coluna (${cat.fs} amostras/s), ou arquivos UFF (dataset 58) com o nó, a direção (+Z) e a unidade de cada canal: força e acelerômetro 1 no nó 1, acelerômetros 2 e 3 nos nós 2 e 3. Os valores acima são os exatos do modelo; abra um exemplo e compare com o que o PySQA estima.`
          : `A simulated bar of three masses and springs, fixed at one end; force on mass ${cat.force_point}, accelerometers on the three masses. CSV tables with time in the first column (${cat.fs} samples/s), or UFF files (dataset 58) with the node, direction (+Z) and unit of each channel: force and accelerometer 1 on node 1, accelerometers 2 and 3 on nodes 2 and 3. The values above are the model's exact ones; open an example and compare them with what PySQA estimates.`}
      </p>
    </div>
  )
}
