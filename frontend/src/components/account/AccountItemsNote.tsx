/** The passage about models and flows in the account, in the Batch documentation (#384): only where accounts exist. */
import { Callout } from '../../pages/Docs/ui'
import { useAccount } from '../../store/useAccount'
import { useT } from '../../i18n'

export default function AccountItemsNote() {
  const t = useT()
  if (useAccount((s) => s.status) !== 'on') return null
  return (
    <div data-testid="account-items-note">
      <Callout kind="info" title={t('acc.items.docTitle')}>{t('acc.items.docBody')}</Callout>
    </div>
  )
}
