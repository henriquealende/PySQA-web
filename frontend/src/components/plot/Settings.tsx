import { useT } from '../../i18n'
import type { SpectrogramParams, EnvelopeParams } from '../../types'
import { LabeledRow, inputCls, selectCls } from './parts'

export function SpectrogramSettings({ params, onChange }: { params: SpectrogramParams; onChange: (p: Partial<SpectrogramParams>) => void }) {
  const t = useT()
  return (
    <div className="space-y-0.5">
      <LabeledRow label="NFFT">
        <select className={selectCls} value={params.nfft} onChange={e => onChange({ nfft: Number(e.target.value) })}>
          {[256,512,1024,2048,4096,8192].map(v => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
      <LabeledRow label={t('plot.spec.overlap')}>
        <input className={inputCls} type="number" min={0} max={99} step={5} value={params.overlap}
          onChange={e => onChange({ overlap: Number(e.target.value) })} />
      </LabeledRow>
      <LabeledRow label={t('plot.spec.window')}>
        <select className={selectCls} value={params.window} onChange={e => onChange({ window: e.target.value })}>
          {['hann','hamming','blackman','bartlett','flattop','boxcar','kaiser'].map(v => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
      {params.window === 'kaiser' && (
        <LabeledRow label={t('plot.spec.kaiser')}>
          <input className={inputCls} type="number" min={0} max={100} step={1}
            value={params.kaiser_beta ?? 14}
            onChange={e => onChange({ kaiser_beta: Number(e.target.value) })} />
        </LabeledRow>
      )}
      <LabeledRow label={t('plot.spec.colormap')}>
        <select className={selectCls} value={params.cmap} onChange={e => onChange({ cmap: e.target.value })}>
          {['magma','viridis','inferno','plasma','hot','jet','greys'].map(v => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
      <LabeledRow label={t('plot.spec.freqScale')}>
        <select className={selectCls} value={params.freq_scale} onChange={e => onChange({ freq_scale: e.target.value })}>
          <option value="log">{t('plot.spec.log')}</option>
          <option value="linear">{t('plot.spec.linear')}</option>
        </select>
      </LabeledRow>
      <LabeledRow label={t('plot.spec.fmax')}>
        <input className={inputCls} type="number" min={100} placeholder={t('plot.spec.auto')} value={params.fmax ?? ''}
          onChange={e => onChange({ fmax: e.target.value ? Number(e.target.value) : null })} />
      </LabeledRow>
      <LabeledRow label={t('plot.spec.dyn')}>
        <input className={inputCls} type="number" min={20} max={120} step={10} value={params.dyn_range}
          onChange={e => onChange({ dyn_range: Number(e.target.value) })} />
      </LabeledRow>
    </div>
  )
}
export function OctaveSettings({ weighting, onChange }: { weighting: string; onChange: (w: string) => void }) {
  const t = useT()
  return (
    <LabeledRow label={t('plot.oct.weighting')}>
      <select className={selectCls} value={weighting} onChange={e => onChange(e.target.value)}>
        <option value="Z">{t('plot.oct.z')}</option>
        <option value="A">{t('plot.oct.a')}</option>
        <option value="C">{t('plot.oct.c')}</option>
      </select>
    </LabeledRow>
  )
}
export function EnvelopeSettings({ params, onChange }: { params: EnvelopeParams; onChange: (p: Partial<EnvelopeParams>) => void }) {
  const t = useT()
  return (
    <div className="space-y-0.5">
      <LabeledRow label={t('plot.env.smoothing')}>
        <input className={inputCls} type="number" min={0} step={1} value={params.smoothing_ms}
          onChange={e => onChange({ smoothing_ms: Number(e.target.value) })} />
      </LabeledRow>
      <LabeledRow label={t('plot.env.lpf')}>
        <input className={inputCls} type="number" min={1} placeholder={t('plot.env.none')} value={params.lpf_hz ?? ''}
          onChange={e => onChange({ lpf_hz: e.target.value ? Number(e.target.value) : null })} />
      </LabeledRow>
    </div>
  )
}
