import { useLocation } from 'react-router'
import Notice from './Notice'
import InfoTip from './ui/InfoTip'
import { useT } from '../i18n'
import { isOldAddress, newAddressOf } from '../utils/siteAddress'

const ITEMS = ['project', 'daq', 'jury', 'aural', 'redo'] as const

/** On the old address only (#385): the site moved, and what this browser keeps has to be taken along by hand. */
export default function MovedNotice() {
  const t = useT()
  const { pathname, search, hash } = useLocation()
  if (!isOldAddress(window.location.hostname)) return null
  return (
    <Notice id="site.moved" testId="moved-notice" className="mx-2 mt-2 shrink-0">
      {t('move.text')}{' '}
      <a href={newAddressOf(pathname + search + hash)} className="underline font-semibold whitespace-nowrap">{t('move.open')}</a>
      <span className="ml-3 inline-flex items-center gap-1 whitespace-nowrap">
        {t('move.how')}
        <InfoTip label={t('move.how')} testId="moved-how">
          <span className="block mb-1">{t('move.intro')}</span>
          <ul className="list-disc pl-4 space-y-1">
            {ITEMS.map((k) => <li key={k}>{t(`move.${k}`)}</li>)}
          </ul>
        </InfoTip>
      </span>
    </Notice>
  )
}
