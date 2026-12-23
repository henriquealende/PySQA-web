import { useStore } from '../store/useStore'
import { useT } from '../i18n'
import type { FieldType, MetricKey } from '../types'
import { FIELD_TYPE_METRICS } from '../utils/fieldType'
import { BINAURAL_METRICS } from '../utils/channelState'
import { fieldTypeMetricList } from './MetricSelector'
import TonalityPrecisionSelect from './TonalityPrecision'
import BinauralToggle from './BinauralToggle'
import InfoTip from './ui/InfoTip'

/** The options `metric` really uses, in one row beside its selector: field type, tonality precision and (when `binaural`) the two-ear calculation. */
export default function MetricOptions({ metric, binaural = false }: { metric: MetricKey; binaural?: boolean }) {
  const t = useT()
  const fieldType = useStore((s) => s.fieldType)
  const setFieldType = useStore((s) => s.setFieldType)
  return (
    <>
      {(FIELD_TYPE_METRICS as MetricKey[]).includes(metric) && (
        <div className="flex items-center gap-2" role="group" aria-label={t('pp.page.fieldType')}>
          <span className="text-xs text-muted">{t('pp.page.fieldType')}</span>
          <div className="seg">
            {(['free', 'diffuse'] as FieldType[]).map((ft) => (
              <button key={ft} type="button" onClick={() => setFieldType(ft)} aria-pressed={fieldType === ft} data-testid={`field-${ft}`}>
                {t(ft === 'free' ? 'pp.page.freeField' : 'pp.page.diffuse')}
              </button>
            ))}
          </div>
          <InfoTip label={t('pp.page.fieldType')} testId="field-help">{t('pp.page.fieldHelp', { list: fieldTypeMetricList() })}</InfoTip>
        </div>
      )}
      {metric === 'tonality_ecma' && (
        <div className="flex items-center gap-2">
          <TonalityPrecisionSelect compact />
          <InfoTip label={t('pp.page.tonalityPrecision')}>{t('pp.page.precisionHint')}</InfoTip>
        </div>
      )}
      {binaural && BINAURAL_METRICS.includes(metric) && (
        <div className="flex items-center gap-2">
          <BinauralToggle compact />
          <InfoTip label={t('pp.page.binaural')}>{t('pp.page.binauralHint')}</InfoTip>
        </div>
      )}
    </>
  )
}
