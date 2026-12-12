import { useStore } from '../store/useStore'
import { useT } from '../i18n'

/**
 * Binaural ECMA-418-2 loudness / roughness: the first two channels of a file are the left and the right ear, computed apart and combined band by
 * band as the standard defines (loudness 8.1.5, roughness 7.1.11). Shown only for those metrics when a file of the view has two channels or more.
 */
export default function BinauralToggle({ compact = false, disabled = false }: { compact?: boolean; disabled?: boolean }) {
  const t = useT()
  const binaural = useStore((s) => s.binaural)
  const setBinaural = useStore((s) => s.setBinaural)
  const buttons = ([false, true] as const).map((v) => (
    <button key={String(v)} type="button" aria-pressed={binaural === v} onClick={() => setBinaural(v)} disabled={disabled}
      title={compact ? t('pp.page.binauralHint') : undefined}>
      {t(v ? 'pp.page.binauralOn' : 'pp.page.binauralOff')}
    </button>
  ))
  if (compact) {
    return (
      <div className="flex items-center gap-2" role="group" aria-label={t('pp.page.binaural')}>
        <span className="text-xs text-muted">{t('pp.page.binaural')}</span>
        <div className="seg">{buttons}</div>
      </div>
    )
  }
  return (
    <div className="border-t border-border pt-3 space-y-2">
      <p className="text-xs font-semibold text-muted">{t('pp.page.binaural')}</p>
      <div className="seg seg-fill" role="group" aria-label={t('pp.page.binaural')}>{buttons}</div>
      <p className="text-xs text-muted leading-snug">{t('pp.page.binauralHint')}</p>
    </div>
  )
}
