import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Callout, K, P, Section, UL } from './ui'
import { useLang } from '../../i18n'
import ReferenceSounds from '../../components/ReferenceSounds'

interface Case {
  group: string
  case: { pt: string; en: string }
  source: string
  signal: { pt: string; en: string }
  expected: number
  obtained: number | null
  mode?: 'abs' | 'min'
  tolerance: number
  tolerance_text: string
  unit: string
  pass: boolean
  source_checked: boolean
  note?: { pt: string; en: string }
  /** outside the tolerance by a documented limitation of the model itself, within `limit` */
  known?: { pt: string; en: string; limit: number }
}
interface Report {
  generated: string
  app_version: string
  libraries: Record<string, string>
  n_cases: number
  n_pass: number
  n_pending_source: number
  n_known?: number
  command: string
  cases: Case[]
}

const GROUPS: Record<string, { pt: string; en: string }> = {
  'Loudness ISO 532-1': { pt: 'Loudness ISO 532-1', en: 'Loudness ISO 532-1' },
  'Sharpness DIN 45692': { pt: 'Sharpness DIN 45692', en: 'Sharpness DIN 45692' },
  'Roughness': { pt: 'Roughness', en: 'Roughness' },
  'Fluctuation strength': { pt: 'Fluctuation strength', en: 'Fluctuation strength' },
  'ECMA-418-2': { pt: 'Loudness e tonalidade ECMA-418-2', en: 'Loudness and tonality ECMA-418-2' },
  'A weighting': { pt: 'Ponderação A (IEC 61672-1)', en: 'A weighting (IEC 61672-1)' },
  'C weighting': { pt: 'Ponderação C (IEC 61672-1)', en: 'C weighting (IEC 61672-1)' },
  '1/3-octave IEC 61260-1': { pt: '1/3 de oitava (IEC 61260-1)', en: '1/3-octave (IEC 61260-1)' },
  'Spectrum': { pt: 'Espectro', en: 'Spectrum' },
  'Sound pressure levels': { pt: 'Níveis de pressão sonora', en: 'Sound pressure levels' },
  'Time-weighted levels': { pt: 'Níveis com ponderação temporal (IEC 61672-1)', en: 'Time-weighted levels (IEC 61672-1)' },
  'Modulation spectrum': { pt: 'Espectro de modulação', en: 'Modulation spectrum' },
  'Aures tonality': { pt: 'Tonalidade de Aures', en: 'Aures tonality' },
  'Tonal audibility': { pt: 'Audibilidade tonal (ISO/TS 20065)', en: 'Tonal audibility (ISO/TS 20065)' },
  'Binaural ECMA-418-2': { pt: 'Binaural ECMA-418-2', en: 'Binaural ECMA-418-2' },
  'TNR and PR (ECMA-74)': { pt: 'TNR e PR (ECMA-74)', en: 'TNR and PR (ECMA-74)' },
  'Speech Intelligibility Index (ANSI S3.5)': { pt: 'Índice de inteligibilidade de fala (ANSI S3.5)', en: 'Speech Intelligibility Index (ANSI S3.5)' },
  'Order analysis': { pt: 'Análise de ordens', en: 'Order analysis' },
  'Modal analysis (pLSCF)': { pt: 'Análise modal (pLSCF)', en: 'Modal analysis (pLSCF)' },
  'Reference sounds': { pt: 'Biblioteca de sons de referência', en: 'Library of reference sounds' },
  'ISO 532-1 Annex B files': { pt: 'Arquivos do Anexo B da ISO 532-1 (loudness variável no tempo)', en: 'ISO 532-1 Annex B files (time-varying loudness)' },
  'DIN 45692 test signals': { pt: 'Sinais de teste da DIN 45692 (agudeza)', en: 'DIN 45692 test signals (sharpness)' },
  'Roughness of AM tones': { pt: 'Flutuação rápida de tons modulados (Zwicker & Fastl, fig. 11.2)', en: 'Roughness of AM tones (Zwicker & Fastl, Fig. 11.2)' },
}

const fmt = (v: number | null) => (v == null ? '–' : Number(v.toPrecision(5)).toString())

function Chip({ ok, known, pending, lang }: { ok: boolean; known?: boolean; pending?: boolean; lang: 'pt' | 'en' }) {
  const text = ok ? (lang === 'pt' ? 'passou' : 'pass') : known ? (lang === 'pt' ? 'limitação do modelo' : 'model limitation') : (lang === 'pt' ? 'falhou' : 'fail')
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={clsx('px-2 py-0.5 rounded-full text-[11px] font-semibold', ok ? 'bg-teal/15 text-teal border border-teal/40'
        : known ? 'bg-amber/10 text-amber border border-amber/40' : 'bg-orange/15 text-orange border border-orange/50')}>{text}</span>
      {pending && <span title={lang === 'pt' ? 'Referência a conferir com a norma' : 'Reference to be checked against the standard'}
        className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber/10 text-amber border border-amber/40">{lang === 'pt' ? 'a conferir' : 'to verify'}</span>}
    </span>
  )
}

function CasesTable({ cases, lang }: { cases: Case[]; lang: 'pt' | 'en' }) {
  const L = lang === 'pt'
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12px] border-collapse min-w-[760px]">
        <thead>
          <tr className="text-left text-muted border-b border-border">
            <th className="px-2 py-2 font-medium">{L ? 'Caso' : 'Case'}</th>
            <th className="px-2 py-2 font-medium text-right">{L ? 'Esperado' : 'Expected'}</th>
            <th className="px-2 py-2 font-medium text-right">{L ? 'Obtido' : 'Obtained'}</th>
            <th className="px-2 py-2 font-medium">{L ? 'Tolerância' : 'Tolerance'}</th>
            <th className="px-2 py-2 font-medium">{L ? 'Resultado' : 'Result'}</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c, i) => (
            <tr key={i} className="border-b border-border/50 align-top">
              <td className="px-2 py-2 text-fg max-w-[420px]">
                <p className="text-fg font-medium">{c.case[lang]}</p>
                <p className="text-muted mt-0.5">{c.signal[lang]}</p>
                <p className="text-muted mt-0.5"><span className="text-muted">{L ? 'Fonte: ' : 'Source: '}</span>{c.source}</p>
                {c.note && <p className="text-amber/90 mt-0.5">{c.note[lang]}</p>}
                {c.known && <p className="text-amber/90 mt-0.5">{c.known[lang]}</p>}
              </td>
              <td className="px-2 py-2 text-right tabular-nums text-fg whitespace-nowrap">{fmt(c.expected)} {c.mode === 'min' ? '' : c.unit}</td>
              <td className="px-2 py-2 text-right tabular-nums text-fg whitespace-nowrap">{fmt(c.obtained)} {c.unit}</td>
              <td className="px-2 py-2 text-fg">{c.tolerance_text}</td>
              <td className="px-2 py-2"><Chip ok={c.pass} known={!!c.known} pending={!c.source_checked} lang={lang} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ValidationDoc() {
  const lang = useLang((s) => s.lang)
  const L = lang === 'pt'
  const [report, setReport] = useState<Report | null>(null)
  const [failed, setFailed] = useState(false)

  // The report is a separate chunk: it is fetched only when this page is opened
  useEffect(() => {
    let alive = true
    import('./validation.json').then((m) => { if (alive) setReport((m.default ?? m) as unknown as Report) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])

  const groups = report ? Array.from(new Set(report.cases.map((c) => c.group))) : []
  const pending = report ? report.cases.filter((c) => !c.source_checked) : []
  const known = report ? report.cases.filter((c) => c.known) : []
  const allPass = report ? report.n_pass + known.length === report.n_cases : false

  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">{L ? 'Validação' : 'Validation'}</h1>
        <P>
          {L
            ? 'Cada métrica e cada filtro do PySQA Web é calculado com os sinais de referência das normas, pelas mesmas funções que o aplicativo usa, e comparado com o valor de referência e uma tolerância declarada. A tabela abaixo é gerada pelo teste automático, não escrita à mão.'
            : 'Every metric and filter of PySQA Web is computed on the reference signals of the standards, through the same functions the app uses, and compared with the reference value and a stated tolerance. The table below is produced by the automatic test, not written by hand.'}
        </P>
      </header>

      {failed && <Callout kind="warn">{L ? 'Não foi possível carregar o relatório de validação.' : 'The validation report could not be loaded.'}</Callout>}
      {!report && !failed && <p className="text-xs text-teal animate-pulse">{L ? 'Carregando o relatório…' : 'Loading the report…'}</p>}

      {report && (
        <>
          <Section id="resumo" title={L ? 'Resumo' : 'Summary'}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={clsx('px-3 py-1 rounded-full text-sm font-semibold', allPass ? 'bg-teal/15 text-teal border border-teal/40' : 'bg-orange/15 text-orange border border-orange/50')}>
                {report.n_pass} / {report.n_cases} {L ? 'casos passaram' : 'cases pass'}
              </span>
              {known.length > 0 && (
                <a href="#limitacoes" className="px-3 py-1 rounded-full text-sm font-semibold bg-amber/10 text-amber border border-amber/40">
                  {known.length} {L ? 'fora por limitação conhecida do modelo' : 'outside by a known limitation of the model'}
                </a>
              )}
              {report.n_pending_source > 0 && (
                <span className="px-3 py-1 rounded-full text-sm font-semibold bg-amber/10 text-amber border border-amber/40">
                  {report.n_pending_source} {L ? 'com referência a conferir' : 'with a reference to verify'}
                </span>
              )}
            </div>
            <ul className="text-[13px] text-fg leading-relaxed flex flex-col gap-0.5 max-w-[72ch]">
              <li><span className="text-muted">{L ? 'Gerado em: ' : 'Generated: '}</span>{report.generated}</li>
              <li><span className="text-muted">PySQA Web: </span>{report.app_version}</li>
              <li><span className="text-muted">{L ? 'Bibliotecas: ' : 'Libraries: '}</span>{Object.entries(report.libraries).map(([k, v]) => `${k} ${v}`).join(', ')}</li>
            </ul>
          </Section>

          <Section id="como" title={L ? 'Como é produzida e como repetir' : 'How it is produced and how to repeat it'}>
            <P>
              {L
                ? <>O script <K>dev-tests/validation.py</K> gera os sinais de referência em código (senoides, ruído de banda estreita, tons modulados em amplitude, ruído branco), calcula cada métrica por <K>_dispatch_metric</K>, <K>compute_spectrum</K>, <K>compute_octave_bands</K> e as funções de ponderação, compara com a referência e escreve este relatório (<K>validation.json</K>). Ele termina com erro se algum caso falhar e roda a cada <em>push</em> no CI. As versões das bibliotecas acima ficam fixadas em <K>backend/requirements.txt</K>.</>
                : <>The script <K>dev-tests/validation.py</K> builds the reference signals in code (sines, narrow-band noise, amplitude-modulated tones, white noise), computes each metric through <K>_dispatch_metric</K>, <K>compute_spectrum</K>, <K>compute_octave_bands</K> and the weighting functions, compares with the reference and writes this report (<K>validation.json</K>). It exits with an error when a case fails and runs on every push in CI. The library versions above are pinned in <K>backend/requirements.txt</K>.</>}
            </P>
            <P>{L ? 'Para repetir no seu computador, a partir da pasta do repositório:' : 'To repeat it on your computer, from the repository folder:'}</P>
            <pre className="rounded-lg bg-panel border border-border px-4 py-3 text-[12px] text-teal overflow-x-auto max-w-[72ch]">{`cd backend\npython ../dev-tests/validation.py`}</pre>
            <UL>
              <li>{L ? <>A <strong>tolerância</strong> de cada caso é o que a implementação deve atingir, e não o que a norma admite; ela aparece na tabela.</>
                : <>The <strong>tolerance</strong> of each case is what the implementation is expected to achieve, not what the standard allows; it is shown in the table.</>}</li>
              <li>{L ? <>Em sinais modulados, o nível de 60 dB é o do sinal modulado inteiro (valor eficaz), como nos sinais de referência da ECMA-418-2 (convenção confirmada pelo autor).</>
                : <>For modulated signals, the 60 dB level is that of the whole modulated signal (RMS), as in the ECMA-418-2 reference signals (convention confirmed by the author).</>}</li>
              <li>{L ? <>A ponderação aplicada ao sinal é conferida com o valor nominal da tabela da IEC 61672-1; a tabela é arredondada e difere da fórmula analítica em até 0,13 dB.</>
                : <>The weighting applied to the signal is checked against the nominal values of the IEC 61672-1 table; the table is rounded and differs from the analytic formula by up to 0.13 dB.</>}</li>
            </UL>
          </Section>

          <Section id="sons-referencia" title={L ? 'Sons de referência' : 'Reference sounds'}>
            <P>
              {L
                ? 'Os sinais que definem as unidades da psicoacústica e da medição de nível, para ouvir e para conferir o aplicativo: abra um deles no Pós-Processamento e compare o valor obtido com o esperado. Os mesmos arquivos passam pelo teste automático (grupo “Biblioteca de sons de referência” abaixo).'
                : 'The signals that define the units of psychoacoustics and of level measurement, to listen to and to check the app with: open one in Post-Processing and compare the value obtained with the expected one. The same files go through the automatic test (group “Library of reference sounds” below).'}
            </P>
            <ReferenceSounds />
          </Section>

          <Section id="casos" title={L ? 'Casos' : 'Cases'}>
            {groups.map((g) => (
              <Section key={g} id={`val-${g.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} title={GROUPS[g]?.[lang] ?? g} level={3}>
                <CasesTable cases={report.cases.filter((c) => c.group === g)} lang={lang} />
              </Section>
            ))}
          </Section>

          {known.length > 0 && (
            <Section id="limitacoes" title={L ? 'Limitações conhecidas dos modelos' : 'Known limitations of the models'}>
              <P>{L
                ? 'Estes casos ficam fora da tolerância por uma propriedade do próprio modelo, confirmada por outras implementações independentes, e não por um erro do PySQA. Eles continuam no teste automático com um limite próprio: se o desvio crescer além dele, o teste falha.'
                : 'These cases are outside the tolerance because of a property of the model itself, confirmed by other independent implementations, not because of an error of PySQA. They stay in the automatic test with a limit of their own: if the deviation grows beyond it, the test fails.'}</P>
              <UL>{known.map((c, i) => <li key={i}><strong>{c.case[lang]}</strong>: {fmt(c.obtained)} {L ? 'contra' : 'against'} {fmt(c.expected)} {c.unit} ({L ? 'limite' : 'limit'} ±{c.known!.limit} {c.unit})</li>)}</UL>
              <P>{known[0].known![lang]}</P>
            </Section>
          )}

          <Section id="pendentes" title={L ? 'Pendente de conferência' : 'Pending verification'}>
            {pending.length === 0
              ? <P>{L ? 'Nenhum caso aguarda conferência.' : 'No case is waiting for verification.'}</P>
              : (
                <>
                  <P>{L
                    ? 'Os limites abaixo foram digitados de memória e ainda precisam ser conferidos com o texto da norma pelo autor. Até lá, o resultado “passou” mostra apenas que a implementação respeita esses valores.'
                    : 'The limits below were typed from memory and still have to be checked against the text of the standard by the author. Until then, “pass” only shows that the implementation respects these values.'}</P>
                  <UL>{pending.map((c, i) => <li key={i}><strong>{c.case[lang]}</strong> {c.note ? `: ${c.note[lang]}` : ''}</li>)}</UL>
                </>
              )}
          </Section>

          <Section id="limites-val" title={L ? 'O que a validação não cobre' : 'What the validation does not cover'}>
            <UL>
              <li>{L ? 'Os sinais de referência verificam pontos de calibração das métricas, não o comportamento em sons reais; para isso, compare com outro software com os mesmos arquivos.' : 'The reference signals check calibration points of the metrics, not the behaviour on real sounds; for that, compare with other software on the same files.'}</li>
              <li>{L ? 'Os exemplos numéricos do anexo B da ISO 532-1 e da ECMA-418-2 ainda não estão incluídos: dependem das tabelas da norma.' : 'The numerical examples of annex B of ISO 532-1 and of ECMA-418-2 are not included yet: they depend on the tables of the standard.'}</li>
              <li>{L ? 'TNR, PR, SII, IPM e as demais métricas sem valor de referência publicado não têm caso aqui.' : 'TNR, PR, SII, IPM and the other metrics with no published reference value have no case here.'}</li>
            </UL>
          </Section>
        </>
      )}
    </article>
  )
}
