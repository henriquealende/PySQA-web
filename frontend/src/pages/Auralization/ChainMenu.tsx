import { useRef, useState } from 'react'
import { FolderOpen, Save } from 'lucide-react'
import { useT } from '../../i18n'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { useBusyWhile } from '../../store/useBusy'
import { messageOf } from '../../api/errors'
import { chainFile, chainFileName, parseChainFile } from '../../utils/auralChain'
import { applyChain, currentChain } from './chainIO'

/** Save the chain to a JSON file and open one again (#31). `synthName` names a synthetic room that has to be made again. */
export default function ChainMenu({ fs, synthName }: { fs: number; synthName: string }) {
  const t = useT()
  const sessionId = useStore((s) => s.sessionId)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.chain'))

  const save = () => {
    const now = new Date()
    const blob = new Blob([JSON.stringify(chainFile(currentChain(), now), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = chainFileName(now)
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const open = async (file: File | undefined) => {
    if (input.current) input.current.value = ''
    if (!file) return
    const parsed = parseChainFile(await file.text())
    if (!parsed.ok) {
      toast.error(t(parsed.error === 'json' ? 'aur.chain.errJson' : parsed.error === 'newer' ? 'aur.chain.errNewer' : 'aur.chain.errFormat'))
      return
    }
    setBusy(true)
    try {
      const missing = await applyChain(parsed.chain, sessionId, fs, synthName)
      if (missing.length) toast.info(t('aur.chain.missing', { list: missing.join(', ') }))
      else toast.success(t('aur.chain.opened'))
    } catch (e) { toast.error(messageOf(e)) } finally { setBusy(false) }
  }

  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={save} className="btn btn-ghost btn-sm border border-border" title={t('aur.chain.saveTip')} data-testid="aur-chain-save">
        <Save size={13} aria-hidden="true" />{t('aur.chain.save')}
      </button>
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="btn btn-ghost btn-sm border border-border" title={t('aur.chain.openTip')} data-testid="aur-chain-open">
        <FolderOpen size={13} aria-hidden="true" />{t('aur.chain.open')}
      </button>
      <input ref={input} type="file" accept=".json,application/json" className="hidden" data-testid="aur-chain-input"
        aria-label={t('aur.chain.openTip')} onChange={(e) => void open(e.target.files?.[0])} />
    </div>
  )
}
