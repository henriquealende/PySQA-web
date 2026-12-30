/** A tool asked for a free account (#383): which tool, sign in or use an example. Closing it leaves the screen as it was. */
import { useNavigate } from 'react-router'
import { FolderOpen, LogIn } from 'lucide-react'
import Modal from './Modal'
import BrandPanel from './BrandPanel'
import { signInFor } from '../../api/accountGate'
import { useGate } from '../../store/useGate'
import { EXAMPLES_OF } from '../../utils/accountGate'
import { useT } from '../../i18n'

export default function GateDialog() {
  const t = useT()
  const navigate = useNavigate()
  const { ask, closeAsk } = useGate()
  if (!ask) return null
  const { tool, resume } = ask
  return (
    <Modal title={t('gate.title')} onClose={closeAsk} testId="gate-dialog" side={<BrandPanel leaving={false} />}>
      <p className="home-rise text-sm leading-relaxed text-fg" style={{ animationDelay: '80ms' }}>{t(`gate.reason.${tool}`)}</p>
      <p className="home-rise text-xs sm:text-[13px] leading-relaxed text-fg-soft" style={{ animationDelay: '160ms' }}>{t(`gate.example.${tool}`)}</p>
      <div className="home-rise flex flex-col gap-2" style={{ animationDelay: '240ms' }}>
        <button type="button" className="btn btn-primary justify-center h-10" onClick={() => void signInFor(tool, resume)} data-testid="gate-sign-in">
          <LogIn size={15} aria-hidden="true" />{t('acc.signIn')}
        </button>
        <button type="button" className="btn btn-secondary justify-center h-10" onClick={() => { closeAsk(); navigate(EXAMPLES_OF[tool]) }} data-testid="gate-example">
          <FolderOpen size={15} aria-hidden="true" />{t('gate.useExample')}
        </button>
      </div>
      <p className="home-rise text-[11px] leading-snug text-muted" style={{ animationDelay: '320ms' }}>{t('gate.kept')}</p>
    </Modal>
  )
}
