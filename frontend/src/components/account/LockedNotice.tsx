/** Files that were not rebuilt because their tool needs an account (#383): their records stay in this browser. */
import Notice from '../Notice'
import { signInFor } from '../../api/accountGate'
import { useAccount } from '../../store/useAccount'
import { useGate } from '../../store/useGate'
import { useT } from '../../i18n'

export default function LockedNotice() {
  const t = useT()
  const names = useGate((s) => s.locked)
  const { status, me } = useAccount()
  if (!names.length || status !== 'on') return null
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` (+${names.length - 3})` : '')
  return (
    <div className="px-3 pt-2 shrink-0">
      <Notice id="account.locked" signature={`${names.join()}${me ? '.in' : ''}`} testId="locked-files"
        actions={<button type="button" className="underline whitespace-nowrap" onClick={() => void signInFor('files')}>{t('acc.signIn')}</button>}>
        {t('gate.locked', { names: shown })}
      </Notice>
    </div>
  )
}
