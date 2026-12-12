/**
 * Channels of a file. A file can have any number of them (a binaural recording, a 16-channel measurement); channels are numbered from 0
 * in the store and in the API, and named "L" / "R" (two channels) or "1" ... "N" on screen.
 *
 * Each file has one choice (`ChannelSel`): the channel the metrics are computed on, and the one or two channels the charts show.
 * A file without a choice uses channel 0 for metrics and its first two channels for the charts (what a stereo file always did).
 */

export interface ChannelSel {
  metric: number          // the channel the metrics use
  view: number[]          // the channels the charts show: one or two, in the order they are drawn
}

export const MAX_VIEW_CHANNELS = 2

export const channelName = (i: number, n: number): string => (n === 2 ? (i === 0 ? 'L' : 'R') : String(i + 1))

export const defaultSel = (n: number): ChannelSel => ({ metric: 0, view: n > 1 ? [0, 1] : [0] })

/** The choice of a file of `n` channels, made valid for it (a stored choice may refer to a channel the file does not have). */
export function normalizeSel(sel: ChannelSel | undefined | null, n: number): ChannelSel {
  if (!sel || n <= 1) return defaultSel(n)
  const view = [...new Set(sel.view.filter((c) => Number.isInteger(c) && c >= 0 && c < n))].slice(0, MAX_VIEW_CHANNELS)
  return { metric: Number.isInteger(sel.metric) && sel.metric >= 0 && sel.metric < n ? sel.metric : 0, view: view.length ? view : defaultSel(n).view }
}

/** Show or hide channel `i` in the charts: at least one stays, at most two are shown (a third replaces the older of the two). */
export function toggleViewChannel(sel: ChannelSel, i: number): ChannelSel {
  if (sel.view.includes(i)) return sel.view.length > 1 ? { ...sel, view: sel.view.filter((c) => c !== i) } : sel
  return { ...sel, view: sel.view.length >= MAX_VIEW_CHANNELS ? [sel.view[sel.view.length - 1], i] : [...sel.view, i] }
}

export const sameSel = (a: ChannelSel, b: ChannelSel): boolean => a.metric === b.metric && a.view.length === b.view.length && a.view.every((c, i) => c === b.view[i])

/** The name of a channel in a legend: "Left (L)", "Right (R)" or "Channel 3". `t` is the translator of the interface. */
export function channelLabel(name: string, t: (key: string, params?: Record<string, string | number>) => string): string {
  return name === 'L' ? t('plot.trace.left') : name === 'R' ? t('plot.trace.right') : t('plot.trace.channel', { n: name })
}

/** Text for a chip or a table: "L", "R", "3" for a channel of a file with `n` channels, "" for a mono file. */
export const channelTag = (i: number, n: number): string => (n > 1 ? channelName(i, n) : '')
