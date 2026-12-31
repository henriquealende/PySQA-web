/** The line about the free account in the documentation of a tool that needs one (#383): only where accounts exist. */
import { Callout } from '../../pages/Docs/ui'
import { useAccount } from '../../store/useAccount'
import { useT } from '../../i18n'

export default function AccountNote({ body = 'gate.doc.body' }: { body?: 'gate.doc.body' | 'gate.doc.jury' }) {
  const t = useT()
  if (useAccount((s) => s.status) !== 'on') return null
  return (
    <div data-testid="account-note">
      <Callout kind="info" title={t('gate.doc.title')}>{t(body)}</Callout>
    </div>
  )
}
