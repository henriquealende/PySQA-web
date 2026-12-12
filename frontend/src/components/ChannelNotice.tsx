import { Info } from 'lucide-react'
import { useT } from '../i18n'
import { useStore } from '../store/useStore'
import { channelName, normalizeSel } from '../utils/channels'

/** Says which channel of a file with several channels the metrics use (and which ones the charts show); in the Batch, where each file has its own. */
export default function ChannelNotice({ audioId, batch = false, className = '' }: { audioId?: string; batch?: boolean; className?: string }) {
  const t = useT()
  const files = useStore((s) => s.files)
  const channelSel = useStore((s) => s.channelSel)
  const file = audioId ? files.find((f) => f.audio_id === audioId) : undefined
  if (!batch && !file) return null
  const n = file?.channels ?? 0
  const sel = normalizeSel(channelSel[audioId ?? ''], n)
  const text = batch
    ? t('pp.channels.batch')
    : t('pp.channels.notice', { n, ch: channelName(sel.metric, n), shown: sel.view.map((c) => channelName(c, n)).join(', ') })
  return (
    <p role="note" className={`flex gap-1.5 rounded border border-teal/30 bg-teal/5 px-2 py-1.5 text-[11px] leading-snug text-muted ${className}`}>
      <Info size={12} className="mt-0.5 shrink-0 text-teal" aria-hidden="true" />
      <span>{text}</span>
    </p>
  )
}
