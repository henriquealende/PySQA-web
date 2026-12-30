/** Runs one request on the saved items: the wait, the error with its next step, and signing out when the session is gone. */
import { useState } from 'react'
import { SignedOutError } from '../../api/accountApi'
import { messageOf } from '../../api/errors'
import { toast } from '../../store/useToast'
import { useBusyWhile } from '../../store/useBusy'
import { useAccount } from '../../store/useAccount'
import { useT } from '../../i18n'

export function useItemAction() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.account'))
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try { await work() } catch (e) {
      if (e instanceof SignedOutError) useAccount.getState().setMe(null)
      const text = messageOf(e)
      toast.error(text.startsWith('flow.err.') ? t(text) : text)
    } finally { setBusy(false) }
  }
  return { busy, run }
}
