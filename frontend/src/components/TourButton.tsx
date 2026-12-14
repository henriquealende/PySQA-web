/**
 * The "?" of the header (and of the phone's top bar): opens the tutorial cards of the page again (#112). Only on a
 * page that has a tour (utils/tours.ts).
 */
import { useLocation } from 'react-router'
import { GraduationCap } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useTours } from '../store/useTours'
import { tourForPath } from '../utils/tours'

export function TourButton({ size = 'w-8 h-8' }: { size?: string }) {
  const t = useT()
  const { pathname } = useLocation()
  const tour = tourForPath(pathname)
  const start = useTours((s) => s.start)
  if (!tour) return null
  return (
    <button type="button" onClick={() => start(tour.id)} title={t('tour.open')} aria-label={t('tour.open')} data-testid="tour-open"
      className={clsx('icon-btn icon-btn-ghost', size)}>
      <GraduationCap size={17} aria-hidden="true" />
    </button>
  )
}
