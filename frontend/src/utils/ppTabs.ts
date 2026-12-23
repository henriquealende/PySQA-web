import type { MetricKey, ViewMode } from '../types'

/** The View and Metrics tabs of Post-Processing (#336) as pure transitions of the store. */
export interface TabState {
  viewMode: ViewMode
  metricKey: MetricKey
  metricsOpen: boolean       // the Metrics tab is open (with metricKey 'none': a metric is being chosen)
  lastMetric: MetricKey      // what the Metrics tab comes back to
  lastView: ViewMode         // what the View tab comes back to
}

export const TAB_START: TabState = { viewMode: 'normal', metricKey: 'none', metricsOpen: false, lastMetric: 'none', lastView: 'normal' }

/** A metric replaces the Time & frequency view, so the Metrics tab is on screen only with that view. */
export const onMetricsTab = (s: Pick<TabState, 'viewMode' | 'metricKey' | 'metricsOpen'>): boolean =>
  s.viewMode === 'normal' && (s.metricsOpen || s.metricKey !== 'none')

export const showView = (viewMode: ViewMode): Partial<TabState> => ({ viewMode, lastView: viewMode, metricsOpen: false })

export function showMetric(s: TabState, metricKey: MetricKey): Partial<TabState> {
  if (metricKey !== 'none') return { metricKey, lastMetric: metricKey, metricsOpen: true, lastView: onMetricsTab(s) ? s.lastView : s.viewMode }
  return s.metricsOpen ? { metricKey, lastMetric: 'none' } : { metricKey }      // given up inside the tab: it is not calculated again on coming back
}

export const openViews = (s: TabState): Partial<TabState> => (onMetricsTab(s) ? { viewMode: s.lastView, metricKey: 'none', metricsOpen: false } : {})

export const openMetrics = (s: TabState): Partial<TabState> =>
  (onMetricsTab(s) ? { metricsOpen: true } : { viewMode: 'normal', lastView: s.viewMode, metricKey: s.lastMetric, metricsOpen: true })
