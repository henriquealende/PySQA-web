/** Stands where a result would be, once the question was closed: what is missing and the two ways on (#383). */
import { useNavigate } from 'react-router'
import { signInFor } from '../../api/accountGate'
import { useAccount } from '../../store/useAccount'
import type { Resume } from '../../store/useGate'
import { EXAMPLES_OF, type GatedTool } from '../../utils/accountGate'
import { useT } from '../../i18n'

export default function AccountNeeded({ tool, resume }: { tool: GatedTool; resume: Resume }) {
  const t = useT()
  const navigate = useNavigate()
  const on = useAccount((s) => s.status === 'on')
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-4 py-4 text-center" data-testid="account-needed">
      <p className="text-sm text-fg-soft max-w-[46ch]">{t(`gate.reason.${tool}`)}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {on && <button type="button" className="btn btn-primary btn-sm" onClick={() => void signInFor(tool, resume)}>{t('acc.signIn')}</button>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(EXAMPLES_OF[tool])}>{t('gate.useExample')}</button>
      </div>
    </div>
  )
}
