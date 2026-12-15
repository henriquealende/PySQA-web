/**
 * Opens the tutorial cards of a tool the first time its page is visited (#112), and draws them. Rendered once in
 * Layout. It waits until the page is calm: no dialog open and nothing the user must wait for (upload, project...),
 * so the cards never cover a question or a running task. Help buttons open a tour again with `useTours.start`.
 */
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { useTours } from '../store/useTours'
import { useBusy } from '../store/useBusy'
import { useTrails } from '../store/useTrails'
import { tourForPath } from '../utils/tours'
import TourCards from './TourCards'

const FIRST_DELAY_MS = 700        // let the page appear first
const RETRY_MS = 1000
const GIVE_UP_MS = 60_000         // a page that stays busy this long gets its cards on the next visit

function calm(): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false
  if (useBusy.getState().tasks.some((x) => x.blocking)) return false
  return !document.hidden
}

export default function TourHost() {
  const { pathname } = useLocation()
  const tour = tourForPath(pathname)
  const id = tour?.id

  useEffect(() => {
    if (!id || !useTours.getState().wants(id)) return
    if (useTrails.getState().active) return            // a learning path is guiding the student already (#118)
    const started = Date.now()
    let timer = window.setTimeout(function attempt() {
      if (!useTours.getState().wants(id)) return
      if (calm()) { useTours.getState().start(id); return }
      if (Date.now() - started < GIVE_UP_MS) timer = window.setTimeout(attempt, RETRY_MS)
    }, FIRST_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [id])

  return <TourCards />
}
