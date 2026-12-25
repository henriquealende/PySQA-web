import clsx from 'clsx'
import { useStore } from '../store/useStore'
import { useCompare } from '../hooks/useCompare'
import { analysisFiles } from '../utils/fileRoles'
import { MAX_COMPARED_FILES, FILE_COLORS, assignColors } from '../utils/compare'
import { useTheme } from '../store/usePrefs'
import { themeColor } from '../utils/chartTheme'
import { useMemo } from 'react'
import { useT } from '../i18n'
import InfoTip from './ui/InfoTip'
import { AUDIO_EXT_RE } from '../utils/audioFormats'

/**
 * Side-panel list of the files to overlay on the selected one: a checkbox and a colour dot per file (the dot is the file's colour in every chart),
 * up to MAX_COMPARED_FILES files with the reference. The selected file is the reference (A); the ticked ones are B, C ... in the order they were ticked.
 */
export default function CompareSelect() {
  const t = useT()
  const { files, selectedId, compareIds, toggleCompare, setCompareIds } = useStore()
  const cmp = useCompare()
  const list = useMemo(() => analysisFiles(files), [files])
  const full = compareIds.length >= MAX_COMPARED_FILES - 1
  // The colour a file would have if it were ticked now (so the dot is a preview before the click)
  const order = list.map(f => f.audio_id)
  const theme = useTheme()
  const colorOf = (id: string) => cmp.byId[id]?.color ?? themeColor(FILE_COLORS[assignColors(order, [...cmp.ids, id])[id] ?? 0], theme)
  if (!selectedId || list.length < 2) return null

  return (
    <div className="space-y-2" data-testid="compare-select">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold text-muted flex-1">{t('pp.page.compareWith')}</p>
        {compareIds.length > 0 && (
          <button onClick={() => setCompareIds([])} className="text-[11px] text-muted hover:text-red-400 transition-colors" data-testid="compare-clear">{t('cmp.clear')}</button>
        )}
      </div>
      {cmp.ref && (
        <div className="flex items-center gap-2 rounded border border-teal/30 bg-teal/5 px-2 py-1 text-[11px]" title={cmp.ref.name}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: cmp.ref.color }} aria-hidden="true" />
          <span className="font-semibold" style={{ color: cmp.ref.color }}>A</span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-fg">{cmp.ref.short}</span>
          <span className="shrink-0 text-muted">{t('cmp.reference')}</span>
        </div>
      )}
      <ul className="max-h-56 space-y-0.5 overflow-y-auto" role="group" aria-label={t('cmp.pick')}>
        {list.filter(f => f.audio_id !== selectedId).map(f => {
          const on = compareIds.includes(f.audio_id)
          const disabled = !on && full
          const letter = on ? cmp.byId[f.audio_id]?.letter : null
          return (
            <li key={f.audio_id}>
              <label className={clsx('flex items-center gap-2 rounded px-2 py-1 text-[11px] cursor-pointer border transition-colors',
                on ? 'border-border bg-panel' : 'border-transparent hover:bg-panel/60', disabled && 'opacity-40 cursor-not-allowed')} title={disabled ? t('cmp.maxReached', { n: MAX_COMPARED_FILES }) : f.name}>
                <input type="checkbox" className="accent-teal" checked={on} disabled={disabled} onChange={() => toggleCompare(f.audio_id)} data-testid="compare-check" />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border" style={on ? { background: colorOf(f.audio_id), borderColor: colorOf(f.audio_id) } : { borderColor: colorOf(f.audio_id) }} aria-hidden="true" />
                {letter && <span className="font-semibold" style={{ color: colorOf(f.audio_id) }}>{letter}</span>}
                <span className={clsx('min-w-0 flex-1 [overflow-wrap:anywhere]', on ? 'text-fg' : 'text-fg-soft')}>{f.name.replace(AUDIO_EXT_RE, '')}</span>
              </label>
            </li>
          )
        })}
      </ul>
      <p className="flex items-center gap-1.5 text-[11px] leading-snug text-muted">
        {full ? t('cmp.maxReached', { n: MAX_COMPARED_FILES }) : t('cmp.helpShort', { n: MAX_COMPARED_FILES })}
        <InfoTip label={t('pp.page.compareWith')}>{t('cmp.help', { n: MAX_COMPARED_FILES })}</InfoTip>
      </p>
    </div>
  )
}
