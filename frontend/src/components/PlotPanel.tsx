import { useStore } from '../store/useStore'
import SectionBar from './SectionBar'
import { useT } from '../i18n'
import NormalView from './plot/NormalView'
import MetricView from './plot/MetricView'
import SpectrogramView from './plot/SpectrogramView'
import OctaveView from './plot/OctaveView'
import Card from './ui/Card'
import EnvelopeView from './plot/EnvelopeView'
import OrderView from './plot/OrderView'

const VIEW_TITLE: Partial<Record<string, string>> = { spectrogram: 'pp.page.viewSpectrogram', octave: 'pp.page.viewOctave', envelope: 'pp.page.viewEnvelope', orders: 'pp.page.viewOrders' }

/** The dispatcher: picks the view for the current mode. Each view lives in `plot/`; shared colours, layout and helpers are in `plot/common.ts`. */
export default function PlotPanel() {
  const { sessionId, selectedId, viewMode, metricKey, files, sections } = useStore()
  const t = useT()

  if (!selectedId) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted text-xs">
        {t('plot.empty')}
      </div>
    )
  }

  const section = sections[selectedId] ?? null
  const duration = files.find(f => f.audio_id === selectedId)?.duration_s ?? 0

  let view: React.ReactNode = null
  if (viewMode === 'normal' && metricKey !== 'none') {
    view = <MetricView sessionId={sessionId} audioId={selectedId} metricKey={metricKey} section={section} />
  } else if (viewMode === 'normal') {
    view = <NormalView sessionId={sessionId} audioId={selectedId} section={section} />
  } else if (viewMode === 'spectrogram') {
    view = <SpectrogramView sessionId={sessionId} audioId={selectedId} section={section} />
  } else if (viewMode === 'octave') {
    view = <OctaveView sessionId={sessionId} audioId={selectedId} section={section} />
  } else if (viewMode === 'envelope') {
    view = <EnvelopeView sessionId={sessionId} audioId={selectedId} section={section} />
  } else if (viewMode === 'orders') {
    view = <OrderView sessionId={sessionId} audioId={selectedId} section={section} />
  }

  // Views with one chart sit in a card titled with the view (issue #84); Time & frequency makes its own two cards, a metric has its result card
  const cardTitle = metricKey === 'none' || viewMode !== 'normal' ? VIEW_TITLE[viewMode] : undefined
  return (
    // a phone: the view takes the height its charts ask for (the page scrolls); from sm up it fills the panel
    <div className="flex flex-col sm:h-full gap-1">
      <SectionBar key={selectedId} audioId={selectedId} duration={duration} />
      <div className="relative sm:flex-1 sm:min-h-0">
        {cardTitle ? (
          <Card title={t(cardTitle)} testId="card-view" className="sm:absolute sm:inset-0" bodyClassName="relative sm:flex-1 sm:min-h-0">
            {/* a view in the card (one chart, or Envelope's two) keeps at least 600 px and the card scrolls below that (#106) */}
            <div className="relative sm:absolute sm:inset-0 view-scroll" style={{ ['--view-min' as string]: '600px' }} data-report-root="post">{view}</div>
          </Card>
        ) : (
          // Time & frequency and the metric view (result card and two charts) keep at least 680 px together and the panel scrolls below that (#106)
          <div className="relative sm:absolute sm:inset-0 view-scroll" data-report-root="post">{view}</div>
        )}
      </div>
    </div>
  )
}
