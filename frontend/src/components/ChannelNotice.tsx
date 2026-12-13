import Notice from './Notice'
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
    <Notice id={batch ? 'channels.batch' : 'channels.post'} signature={text} tone="info" hideable className={className}>{text}</Notice>
  )
}
