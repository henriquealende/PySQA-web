import clsx from 'clsx'
import { CheckSquare, Square } from 'lucide-react'
import { useT } from '../../i18n'
import type { AudioFile, Section } from '../../types'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import { channelName } from '../../utils/channels'
import { metricChannel } from '../../utils/channelState'
import SensorApply from './SensorApply'

/** The files of the session, with a tick for the ones the batch uses, the calibration mark and the section chosen in Post-Processing. */
export default function FileColumn({ files, checked, onToggle, onToggleAll, calibrations, sections }: {
  files: AudioFile[]; checked: Set<string>; onToggle: (id: string) => void; onToggleAll: () => void
  calibrations: Record<string, number | null>; sections: Record<string, Section | undefined>
}) {
  const t = useT()
  const allChecked = files.length > 0 && files.every(f => checked.has(f.audio_id))
  const count = files.filter(f => checked.has(f.audio_id)).length
  return (
    <div className="w-full sm:w-52 shrink-0 max-h-72 sm:max-h-none border-b sm:border-b-0 sm:border-r border-border flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border shrink-0">
        <span className="eyebrow">{t('pp.batch.files')}</span>
        <button onClick={onToggleAll} className="text-[11px] text-muted hover:text-teal transition-colors">
          {allChecked ? t('pp.batch.none') : t('pp.batch.all')}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-1">
        {files.length === 0 && <p className="text-[11px] text-muted text-center py-6">{t('pp.batch.noFiles')}</p>}
        {files.map(f => (
          <button
            key={f.audio_id}
            onClick={() => onToggle(f.audio_id)}
            aria-pressed={checked.has(f.audio_id)}
            className={clsx('w-full flex items-center gap-2 px-3 py-2 text-left transition-colors', checked.has(f.audio_id) ? 'text-fg' : 'text-muted/70')}
          >
            {checked.has(f.audio_id) ? <CheckSquare size={13} className="text-teal shrink-0" /> : <Square size={13} className="shrink-0" />}
            <span className="flex flex-col min-w-0">
              <span className="text-xs line-clamp-3 [overflow-wrap:anywhere]" title={f.name}>
                {f.name.replace(AUDIO_EXT_RE, '')}
                {f.channels > 1 && <span className="ml-1 rounded border border-border px-1 text-[11px] text-muted" data-testid="file-channel">{t('pp.ch.chip', { name: channelName(metricChannel(f.audio_id), f.channels) })}</span>}
                {!calibrations[f.audio_id] && <span className="ml-1 text-amber-400" title={t('pp.batch.uncalibratedTip')} aria-label={t('pp.batch.notCalibrated')}>*</span>}
              </span>
              {sections[f.audio_id] && (
                <span className="text-[11px] text-teal/80 truncate">{t('pp.batch.section', { a: sections[f.audio_id]![0], b: sections[f.audio_id]![1] })}</span>
              )}
            </span>
          </button>
        ))}
      </div>
      <SensorApply ids={files.filter(f => checked.has(f.audio_id)).map(f => f.audio_id)} />
      <div className="px-3 py-2 border-t border-border shrink-0">
        <span className="text-[11px] text-muted">{t('pp.batch.selectedCount', { n: count, total: files.length })}</span>
      </div>
    </div>
  )
}
