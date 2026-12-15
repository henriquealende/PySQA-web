import { useNavigate } from 'react-router'
import { GraduationCap, Play, RotateCcw } from 'lucide-react'
import { Callout, P, Section } from './ui'
import { useLang, useT } from '../../i18n'
import { useTrails } from '../../store/useTrails'
import { toast } from '../../store/useToast'
import { completed, resumeStep, score, TRAILS, txt } from '../../utils/trails'

/** Documentation > Learning paths (#118): how a path works, then one card per path with its progress and Start / Continue. */
export default function TrailsDoc() {
  const lang = useLang((s) => s.lang)
  const L = lang === 'pt'
  const t = useT()
  const navigate = useNavigate()
  const { progress, start, reset } = useTrails()

  const begin = (id: (typeof TRAILS)[number]['id'], fresh: boolean) => {
    start(id, fresh)
    navigate('/post-processing')
  }

  return (
    <div className="flex flex-col gap-6">
      <Section id="como-funciona" title={L ? 'Como funciona' : 'How it works'}>
        <P>
          {L
            ? 'Uma trilha é um roteiro de análise do começo ao fim, para estudantes. Ela abre um painel no canto da tela e você trabalha nas próprias páginas do PySQA: cada passo diz o que fazer e se marca sozinho quando o site vê que foi feito.'
            : 'A learning path is an analysis from start to end, for students. It opens a panel in a corner of the screen and you work on the PySQA pages themselves: each step says what to do and ticks itself when the site sees it done.'}
        </P>
        <P>
          {L
            ? 'Preso num passo? “Fazer por mim” faz por você: abre o som, calibra ou escolhe a métrica. Alguns passos terminam com uma pergunta; a resposta vem explicada, com um link para o Glossário. Os sons são os de referência e os de exemplo do próprio site.'
            : 'Stuck on a step? “Do it for me” does it: it opens the sound, calibrates it or picks the metric. Some steps end with a question; the answer comes explained, with a link to the Glossary. The sounds are the site’s own reference and example sounds.'}
        </P>
        <Callout kind="info" title={L ? 'Nada vai para o servidor' : 'Nothing goes to the server'}>
          {L
            ? 'O progresso e as respostas ficam só neste navegador. Fechar o painel não apaga nada: “Continuar” volta ao primeiro passo que falta.'
            : 'The progress and the answers stay in this browser only. Closing the panel loses nothing: “Continue” goes back to the first step left.'}
        </Callout>
      </Section>

      <Section id="trilhas" title={L ? 'Trilhas' : 'Paths'}>
        <div className="grid gap-3 lg:grid-cols-2">
          {TRAILS.map((tr) => {
            const p = progress[tr.id]
            const d = completed(tr, p)
            const n = tr.steps.length
            const sc = p ? score(tr, p) : { right: 0, total: 0 }
            const started = !!p && (p.achieved.length > 0 || Object.keys(p.answers).length > 0)
            const finished = resumeStep(tr, p) >= n
            return (
              <article key={tr.id} id={`trilha-${tr.id}`} data-testid={`trail-card-${tr.id}`}
                className="scroll-mt-4 rounded-lg border border-border bg-panel/40 p-3 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <GraduationCap size={16} className="text-teal" aria-hidden="true" />
                  <h3 className="text-[14px] font-semibold text-white flex-1">{txt(tr.title, lang)}</h3>
                  <span className="text-xs text-muted">{t('trail.minutes', { m: tr.minutes })}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{txt(tr.about, lang)}</p>
                <ol className="text-xs text-slate-300 list-decimal pl-5 space-y-0.5">
                  {tr.steps.map((s) => <li key={s.id}>{txt(s.title, lang)}</li>)}
                </ol>
                <div className="h-1.5 rounded-full bg-border overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={d}
                  aria-label={t('trail.progress', { d, n })}>
                  <div className="h-full bg-teal" style={{ width: `${(100 * d) / n}%` }} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => begin(tr.id, finished)} className="btn btn-primary btn-sm" data-testid={`trail-start-${tr.id}`}>
                    <Play size={13} aria-hidden="true" />{t(finished ? 'trail.again' : started ? 'trail.continue' : 'trail.start')}
                  </button>
                  <span className="text-xs text-muted">
                    {t('trail.progress', { d, n })}{sc.total > 0 && started ? ` · ${t('trail.finishScore', { r: sc.right, n: sc.total })}` : ''}
                  </span>
                </div>
              </article>
            )
          })}
        </div>
        <button type="button" onClick={() => { reset(); toast.info(t('trail.resetDone')) }} className="self-start btn btn-ghost btn-sm border border-border mt-2" data-testid="trail-reset">
          <RotateCcw size={13} aria-hidden="true" />{t('trail.resetAll')}
        </button>
      </Section>
    </div>
  )
}
