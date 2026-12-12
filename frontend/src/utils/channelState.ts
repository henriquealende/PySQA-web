/** The channel choice of a file as the app holds it now (read straight from the store: the API layer uses it for every request). */
import { useStore } from '../store/useStore'
import { normalizeSel, type ChannelSel } from './channels'

/** The choice for a file (null for a mono file). */
export function selOf(audioId: string): ChannelSel | null {
  const s = useStore.getState()
  const f = s.files.find((x) => x.audio_id === audioId)
  if (!f || f.channels <= 1) return null
  return normalizeSel(s.channelSel[audioId], f.channels)
}

/** The query parameters of the charts: `channel` and `channel2` (nothing for a mono file). */
export function viewParams(audioId: string): { channel?: number; channel2?: number } {
  const sel = selOf(audioId)
  if (!sel) return {}
  return { channel: sel.view[0], ...(sel.view[1] != null ? { channel2: sel.view[1] } : {}) }
}

/** The ECMA-418-2 metrics the standard combines over the two ears (loudness 8.1.5, roughness 7.1.11). */
export const BINAURAL_METRICS: string[] = ['loudness_ecma', 'roughness_ecma']

/** Whether a metric of a file is computed binaurally: the option is on, the metric has a binaural form and the file has two channels or more. */
export function binauralFor(audioId: string, metricKey: string): boolean {
  const s = useStore.getState()
  const f = s.files.find((x) => x.audio_id === audioId)
  return !!s.binaural && BINAURAL_METRICS.includes(metricKey) && !!f && f.channels > 1
}

/** The channel the metrics of a file use (0 for a mono file). */
export const metricChannel = (audioId: string): number => selOf(audioId)?.metric ?? 0

/** A short text that changes when the choice of the file changes: part of the stamp of a request. */
export function channelStamp(audioId: string): string {
  const sel = selOf(audioId)
  return sel ? `${sel.metric}/${sel.view.join('+')}` : ''
}
