/** What happens when a tool answers `account_required` (#383), and how it goes on after the sign-in. */
import { fetchMe } from './accountApi'
import { onResume, requireAccount, useAccount } from '../store/useAccount'
import { useGate, type Resume } from '../store/useGate'
import { useStore } from '../store/useStore'
import { toast } from '../store/useToast'
import { t } from '../i18n'
import { screenNeedsAccount, shouldAsk, type GatedTool } from '../utils/accountGate'

const asked = new Set<string>()
let checking = false

/** The tab may believe in a session that has ended: ask the server again. False when the person turns out to be signed in. */
async function signedOut(): Promise<boolean> {
  const acc = useAccount.getState()
  if (!acc.me) return true
  const me = await fetchMe()
  if (me === 'off') return false
  acc.setMe(me)
  return !me
}

/** `auto`: the key of a calculation that started by itself, which asks only once (its panel keeps the way in). */
export async function askForAccount(tool: GatedTool, opts: { resume?: Omit<Resume, 'tool'>; auto?: string } = {}): Promise<void> {
  const { status, dialog } = useAccount.getState()
  if (status !== 'on' || dialog || checking || useGate.getState().ask || !shouldAsk(asked, opts.auto)) return
  if (opts.auto) asked.add(opts.auto)
  checking = true
  try {
    if (await signedOut()) useGate.setState({ ask: { tool, ...(opts.resume ? { resume: { tool, ...opts.resume } } : {}) } })
    else if (!opts.auto) toast.info(t('gate.retry'))
  } finally { checking = false }
}

/**
 * For a tool that runs only in the browser (#404): true = go ahead, otherwise the question is on screen. Call it before
 * anything is typed. Nothing is asked of the server but who is signed in.
 */
export async function allowedOrAsk(tool: GatedTool, resume: Omit<Resume, 'tool'>): Promise<boolean> {
  const { status, me, dialog } = useAccount.getState()
  if (!screenNeedsAccount(status, !!me)) return true
  if (dialog || checking || useGate.getState().ask) return false
  checking = true
  try {
    if (!(await signedOut())) return true
    useGate.setState({ ask: { tool, resume: { tool, ...resume } } })
    return false
  } finally { checking = false }
}

/** "Sign in" of the question, or of the notice about locked files. */
export async function signInFor(tool: GatedTool | 'files', resume?: Resume): Promise<void> {
  useGate.getState().closeAsk()
  if (!(await signedOut())) return
  requireAccount({ reason: t(`gate.reason.${tool}`), ...(resume ? { intent: { kind: 'gate', data: resume } } : {}) })
}

onResume('gate', (data) => {
  const resume = data as Resume
  // a step to be made again needs no page of its own
  if (resume.do === 'redo') void import('./undoActions').then((m) => m.redo(useStore.getState().sessionId))
  else useGate.setState({ pending: resume })
})
