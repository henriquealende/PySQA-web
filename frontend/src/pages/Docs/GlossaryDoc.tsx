import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Pause, Play, Search } from 'lucide-react'
import { Bibliography, Callout, Cite, P, Section } from './ui'
import { useLang } from '../../i18n'
import { referenceSoundUrl } from '../../api/referenceSounds'
import { GLOSSARY, GLOSSARY_GROUPS, type GlossaryEntry } from './glossary'
import GlossaryArt from './GlossaryArt'

/** every source of the glossary, so the list does not shrink while a search hides entries */
const ALL_REFS = [...new Set(GLOSSARY.flatMap((e) => e.refs ?? []))]

/** Plain text of an entry, for the search box (accents ignored). */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Glossary page of the Documentation (issue #110): the terms of the app in plain words, PT and EN, from glossary.ts. */
export default function GlossaryDoc() {
  const lang = useLang((s) => s.lang)
  const L = lang === 'pt'
  const [q, setQ] = useState('')
  const [playing, setPlaying] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => { audio.current?.pause() }, [])

  const shown = useMemo(() => {
    const f = fold(q.trim())
    if (!f) return GLOSSARY
    return GLOSSARY.filter((e) => fold([e.term.pt, e.term.en, e.aka?.pt, e.aka?.en, e.unit, e.what[lang]].filter(Boolean).join(' ')).includes(f))
  }, [q, lang])

  const play = (e: GlossaryEntry) => {
    if (!e.sound) return
    if (playing === e.id) { audio.current?.pause(); setPlaying(null); return }
    audio.current?.pause()
    const a = new Audio(referenceSoundUrl(e.sound))
    a.onended = () => setPlaying(null)
    audio.current = a
    setPlaying(e.id)
    a.play().catch(() => setPlaying(null))
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-semibold">{L ? 'Glossário' : 'Glossary'}</h2>
      <P>
        {L
          ? 'Os termos que aparecem no PySQA, em palavras simples: o que cada um é, o que quer dizer um valor alto ou baixo e onde está a explicação técnica. Onde há um som de referência, dá para ouvi-lo aqui.'
          : 'The terms you meet in PySQA, in plain words: what each one is, what a high or a low value means and where the technical explanation is. Where there is a reference sound, you can listen to it here.'}
      </P>

      <label className="flex items-center gap-2 rounded-lg border border-field bg-panel px-3 py-2 max-w-md focus-within:border-teal">
        <Search size={15} className="text-muted shrink-0" aria-hidden="true" />
        <input
          type="search" value={q} onChange={(e) => setQ(e.target.value)} data-testid="glossary-search"
          placeholder={L ? 'Procurar um termo (por exemplo, agudeza, dB, Bark)' : 'Find a term (for example sharpness, dB, Bark)'}
          aria-label={L ? 'Procurar um termo' : 'Find a term'}
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
        />
      </label>

      <Section id="nomes" title={L ? 'Por que estes nomes em português' : 'About the Portuguese names'}>
        {L ? (
          <>
            <P>
              Várias sensações sonoras não têm um nome consagrado em português. Traduções como “aspereza” para <em>roughness</em> confundem: quem ouve
              a palavra pensa numa textura, não num volume que oscila. O PySQA usa nomes que dizem o que se ouve:
            </P>
            <Callout kind="info" title="Os nomes usados no PySQA">
              <strong>Agudeza</strong> = <em>sharpness</em> · <strong>Flutuação rápida</strong> = <em>roughness</em> · <strong>Flutuação lenta</strong> = <em>fluctuation strength</em>.
              Na interface, o nome em inglês pode aparecer ao lado, como nas normas e nos artigos.
            </Callout>
          </>
        ) : (
          <P>
            Several sound sensations have no established name in Portuguese, and literal translations mislead. The Portuguese interface therefore uses
            names that describe what is heard: <em>agudeza</em> (sharpness), <em>flutuação rápida</em> (roughness) and <em>flutuação lenta</em> (fluctuation
            strength). The English interface uses the usual English names.
          </P>
        )}
      </Section>

      {shown.length === 0 && (
        <p className="text-sm text-muted flex flex-wrap items-center gap-2" data-testid="glossary-empty">
          {L ? 'Nenhum termo encontrado. Tente uma palavra mais curta ou o nome em inglês.' : 'No term found. Try a shorter word or the Portuguese name.'}
          <button type="button" onClick={() => setQ('')} className="btn btn-ghost btn-sm border border-border">{L ? 'Ver todos os termos' : 'Show all terms'}</button>
        </p>
      )}

      {GLOSSARY_GROUPS.map((g) => {
        const items = shown.filter((e) => e.group === g.id)
        if (!items.length) return null
        return (
          <Section key={g.id} id={g.id} title={g.title[lang]}>
            <div className="flex flex-col gap-3">
              {items.map((e) => {
                const [page, anchor] = (e.doc ?? '').split('#')
                return (
                  <article key={e.id} id={e.id} className={`scroll-mt-4 rounded-xl border border-border bg-surface p-4 flex flex-col gap-4 lg:flex-row lg:items-start ${e.art ? 'max-w-[124ch]' : 'max-w-[80ch]'}`} data-testid={`glossary-${e.id}`}>
                    <div className="flex flex-col gap-2 min-w-0 flex-1 max-w-[80ch]">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h3 className="text-base font-semibold text-white">{e.term[lang]}</h3>
                      {e.unit && <span className="rounded bg-panel px-2 py-0.5 text-xs text-teal">{e.unit}</span>}
                      {e.aka && <span className="text-xs text-muted">{e.aka[lang]}</span>}
                    </div>
                    <p className="text-sm text-slate-200 leading-relaxed">{e.what[lang]}</p>
                    {e.reading && (
                      <p className="text-sm text-slate-300 leading-relaxed">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted mr-1.5">{L ? 'Como ler' : 'How to read it'}</span>
                        {e.reading[lang]}
                      </p>
                    )}
                    {e.refs && e.refs.length > 0 && (
                      <p className="text-xs text-muted" data-testid={`glossary-refs-${e.id}`}>
                        <span className="font-semibold uppercase tracking-wide mr-1.5">{L ? 'Fontes' : 'Sources'}</span><Cite ids={e.refs} />
                      </p>
                    )}
                    <div className="flex items-center gap-3 flex-wrap pt-0.5">
                      {e.sound && (
                        <button type="button" onClick={() => play(e)} className="btn btn-secondary btn-sm" aria-pressed={playing === e.id}>
                          {playing === e.id ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          {L ? 'Ouvir o som de referência' : 'Listen to the reference sound'}
                        </button>
                      )}
                      {e.doc && (
                        <Link to={`/docs/${page}#${anchor}`} className="text-xs text-teal hover:underline flex items-center gap-1">
                          {L ? 'Explicação técnica' : 'Technical explanation'} <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      )}
                      {e.scale && (
                        <Link to={`/docs/exemplos#ex-${e.scale}`} className="text-xs text-teal hover:underline flex items-center gap-1" data-testid={`glossary-scale-${e.id}`}>
                          {L ? 'Ouvir baixo, médio e alto' : 'Hear low, medium and high'} <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                    </div>
                    {e.art && <GlossaryArt kind={e.art} lang={lang} />}
                  </article>
                )
              })}
            </div>
          </Section>
        )
      })}
      <p className="text-xs text-muted max-w-[72ch]">
        {L
          ? 'Os sons de referência são os da biblioteca da Validação; o volume que você ouve depende do seu equipamento, então compare os sons entre si, não com um nível absoluto.'
          : 'The reference sounds are those of the Validation library; the volume you hear depends on your equipment, so compare the sounds with each other, not with an absolute level.'}
      </p>
      <Section id="referencias" title={L ? 'Referências' : 'References'}>
        <P>
          {L
            ? 'Os textos do glossário são explicações em linguagem simples escritas para o PySQA; as fontes de cada termo são onde a definição pode ser conferida.'
            : 'The glossary texts are plain-language explanations written for PySQA; the sources of each term are where the definition can be checked.'}
        </P>
        <Bibliography extra={ALL_REFS} />
      </Section>
    </div>
  )
}
