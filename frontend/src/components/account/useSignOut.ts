import { useAccount } from '../../store/useAccount'
import { signOut } from '../../api/accountApi'
import { messageOf } from '../../api/errors'
import { toast } from '../../store/useToast'
import { useT } from '../../i18n'

export function useSignOut() {
  const t = useT()
  return async () => {
    let done: boolean
    try { done = await signOut() } catch (e) { toast.error(messageOf(e)); return }
    useAccount.getState().setMe(null)
    toast.info(t(done ? 'acc.signedOut' : 'acc.signedOutOffline'))
  }
}
