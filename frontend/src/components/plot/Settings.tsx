import { useT } from '../../i18n'
import type { SpectrogramParams, EnvelopeParams, OrderParams } from '../../types'
import { channelName } from '../../utils/channels'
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
export function OrderSettings({ params, nChannels, onChange }: { params: OrderParams; nChannels: number; onChange: (p: Partial<OrderParams>) => void }) {
  const t = useT()
  const tacho = params.rpm_source === 'tacho' && nChannels > 1
  const num = (v: string) => (v === '' ? null : Number(v))
  return (
    <div className="space-y-0.5" data-testid="ord-settings">
      <LabeledRow label={t('ord.set.source')}>
        <select className={selectCls} value={tacho ? 'tacho' : 'sound'} data-testid="ord-source"
          onChange={(e) => onChange({ rpm_source: e.target.value as OrderParams['rpm_source'] })}>
          <option value="sound">{t('ord.set.sourceSound')}</option>
          <option value="tacho" disabled={nChannels < 2}>{t('ord.set.sourceTacho')}</option>
        </select>
      </LabeledRow>
      {nChannels < 2 && <p className="text-[11px] text-muted pb-1">{t('ord.set.monoNote')}</p>}
      {tacho ? (<>
        <LabeledRow label={t('ord.set.tachoChannel')}>
          <select className={selectCls} value={params.tacho_channel ?? nChannels - 1} data-testid="ord-tacho-ch"
            onChange={(e) => onChange({ tacho_channel: Number(e.target.value) })}>
            {Array.from({ length: nChannels }, (_, i) => <option key={i} value={i}>{channelName(i, nChannels)}</option>)}
          </select>
        </LabeledRow>
        <LabeledRow label={t('ord.set.ppr')}>
          <input className={inputCls} type="number" min={1} max={10000} step={1} value={params.ppr}
            onChange={(e) => onChange({ ppr: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
        </LabeledRow>
      </>) : (<>
        <LabeledRow label={t('ord.set.refOrder')}>
          <input className={inputCls} type="number" min={0.5} step={0.5} value={params.ref_order}
            onChange={(e) => onChange({ ref_order: Number(e.target.value) || 1 })} />
        </LabeledRow>
        <LabeledRow label={t('ord.set.rpmRange')}>
          <div className="flex gap-1">
            <input className={inputCls} type="number" min={1} step={100} value={params.rpm_min} aria-label={t('ord.set.rpmMin')}
              onChange={(e) => onChange({ rpm_min: Number(e.target.value) || 1 })} />
            <input className={inputCls} type="number" min={1} step={100} value={params.rpm_max} aria-label={t('ord.set.rpmMax')}
              onChange={(e) => onChange({ rpm_max: Number(e.target.value) || 1 })} />
          </div>
        </LabeledRow>
      </>)}
      <LabeledRow label={t('ord.set.cuts')}>
        <input className={inputCls} type="text" value={params.cuts} placeholder="1, 2, 4.5" data-testid="ord-cuts"
          onChange={(e) => onChange({ cuts: e.target.value })} />
      </LabeledRow>
      <LabeledRow label={t('ord.set.vkBandwidth')}>
        <select className={selectCls} value={params.vk_bandwidth} data-testid="ord-vk-bw" onChange={(e) => onChange({ vk_bandwidth: Number(e.target.value) })}>
          {[1, 2, 5, 10, 20, 50].map((v) => <option key={v} value={v}>{v} Hz</option>)}
        </select>
      </LabeledRow>
      <LabeledRow label={t('ord.set.vkJoint')}>
        <select className={selectCls} value={params.vk_joint === false ? 'single' : 'joint'} data-testid="ord-vk-joint"
          onChange={(e) => onChange({ vk_joint: e.target.value === 'joint' })}>
          <option value="joint">{t('ord.set.vkJointYes')}</option>
          <option value="single">{t('ord.set.vkJointNo')}</option>
        </select>
      </LabeledRow>
      <LabeledRow label={t('ord.set.vkPoles')}>
        <select className={selectCls} value={params.vk_poles} onChange={(e) => onChange({ vk_poles: Number(e.target.value) as 1 | 2 })}>
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </LabeledRow>
      <LabeledRow label={t('ord.set.maxOrder')}>
        <input className={inputCls} type="number" min={1} max={200} step={1} value={params.max_order}
          onChange={(e) => onChange({ max_order: Math.min(200, Math.max(1, Number(e.target.value) || 20)) })} />
      </LabeledRow>
      <LabeledRow label={t('ord.set.orderRes')}>
        <select className={selectCls} value={params.order_resolution} onChange={(e) => onChange({ order_resolution: Number(e.target.value) })}>
          {[1, 0.5, 0.25, 0.125, 0.0625].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
      <LabeledRow label="NFFT">
        <select className={selectCls} value={params.nfft} onChange={(e) => onChange({ nfft: Number(e.target.value) })}>
          {[1024, 2048, 4096, 8192, 16384].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
      <LabeledRow label={t('plot.spec.fmax')}>
        <input className={inputCls} type="number" min={10} placeholder={t('plot.spec.auto')} value={params.fmax ?? ''}
          onChange={(e) => onChange({ fmax: num(e.target.value) })} />
      </LabeledRow>
      <LabeledRow label={t('ord.set.rpmStep')}>
        <input className={inputCls} type="number" min={1} placeholder={t('plot.spec.auto')} value={params.rpm_step ?? ''}
          onChange={(e) => onChange({ rpm_step: num(e.target.value) })} />
      </LabeledRow>
      <LabeledRow label={t('plot.spec.dyn')}>
        <input className={inputCls} type="number" min={20} max={160} step={10} value={params.dyn_range}
          onChange={(e) => onChange({ dyn_range: Number(e.target.value) || 80 })} />
      </LabeledRow>
      <LabeledRow label={t('plot.spec.colormap')}>
        <select className={selectCls} value={params.cmap} onChange={(e) => onChange({ cmap: e.target.value })}>
          {['magma', 'viridis', 'inferno', 'plasma', 'hot', 'jet', 'greys'].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </LabeledRow>
    </div>
  )
}
