import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import clsx from 'clsx'
import { useLang, useT } from '../../i18n'
import InfoTip from '../ui/InfoTip'
import { explainMetric, type ResultLike, type Tone } from '../../utils/metricExplain'
import { GLOSSARY } from '../../pages/Docs/glossary'

const TONE: Record<Tone, string> = {
  low: 'border-teal/40 bg-teal/10 text-teal',
  mid: 'border-sky-400/40 bg-sky-400/10 text-sky-300',
  high: 'border-orange/50 bg-orange/10 text-orange',
  unusual: 'border-red-400/50 bg-red-500/10 text-red-300',
  neutral: 'border-border text-muted',
}

/**
 * The result in words (issue #113), under the headline of the result card: a band of the value (low ... unusual), the comparison with the
 * sound that defines the unit, and an "i" with what the metric measures and how to read it (from the Glossary) and links to the Glossary
 * and to the example sounds. With compared files it describes A.
 */
export default function MetricInWords({ metricKey, result, prefix }: { metricKey: string; result: ResultLike | null | undefined; prefix?: string }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const ex = explainMetric(metricKey, result, lang)
  if (!ex) return null
  const g = GLOSSARY.find((e) => e.id === ex.glossary)
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]" data-testid="metric-in-words">
      <span className="text-[11px] text-muted">{prefix ? `${prefix} · ` : ''}{t('mx.inWords')}</span>
      {ex.band && <span className={clsx('inline-flex rounded-full border px-2 py-0.5 text-[11px]', TONE[ex.band.tone])} data-testid="metric-band">{ex.band.text}</span>}
      {ex.anchor && <span className="text-slate-300" data-testid="metric-anchor">{ex.anchor}</span>}
      {g && (
        <InfoTip label={t('mx.whatIs')} testId="metric-what">
          <div className="flex flex-col gap-2 max-w-[340px] text-[12px] leading-relaxed">
            <p className="font-semibold text-white">{g.term[lang]}</p>
            <p className="text-slate-200">{g.what[lang]}</p>
            {g.reading && <p className="text-slate-300"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted mr-1">{t('mx.howToRead')}</span>{g.reading[lang]}</p>}
            {ex.band && <p className="text-[11px] text-muted">{t('mx.bandNote')}</p>}
            <div className="flex flex-wrap gap-3">
              <Link to={`/docs/glossario#${g.id}`} className="text-teal hover:underline flex items-center gap-1">{t('mx.glossary')} <ArrowRight size={12} aria-hidden="true" /></Link>
              {ex.scale && <Link to={`/docs/exemplos#ex-${ex.scale}`} className="text-teal hover:underline flex items-center gap-1">{t('mx.hear')} <ArrowRight size={12} aria-hidden="true" /></Link>}
            </div>
          </div>
        </InfoTip>
      )}
    </div>
  )
}
