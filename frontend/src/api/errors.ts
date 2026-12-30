import { t } from '../i18n'
import { logEvent } from '../store/useEventLog'
import { toast } from '../store/useToast'
import { isAccountRequired } from '../utils/accountGate'
import { AUDIO_EXTENSIONS, formatsLabel } from '../utils/audioFormats'
import { headlineKey, kindOf, looksLikeHtml, nextStepKey, withNextStep } from '../utils/errorHelp'

export class SessionExpiredError extends Error {
  constructor() { super(t('cal.api.sessionExpired')) }
}

/** The tool asked for a free account (#383): not a failure, so it is neither logged nor shown as an error. */
export class AccountRequiredError extends Error {}

/** The error of a refused request: the account refusal apart, anything else through `errorText`. */
export async function serverError(res: Response): Promise<Error> {
  if (res.status === 401) {
    const text = await res.clone().text()
    if (isAccountRequired(res.status, text)) return new AccountRequiredError(detailOf(text))
  }
  return new Error(await errorText(res))
}

// FastAPI answers errors as {"detail": "..."}; show the sentence, not the JSON, and add the next step when the server
// could not give one (#117: a crash, a proxy page, invalid values).
// Every server error passes here, so it is also written to the event log (issue #82) with the status and the address.
export async function errorText(res: Response): Promise<string> {
  const detail = detailOf(await res.text())
  const kind = kindOf({ status: res.status, hasDetail: !!detail })
  const head = headlineKey(kind)
  const base = detail && !head ? detail : head ? t(head, { status: res.status }) : t('cal.api.requestFailed', { status: res.status })
  const step = nextStepKey(kind)
  const msg = withNextStep(base, step ? t(step) : null)
  logEvent('error', `HTTP ${res.status} ${pathOf(res.url)}: ${detail || base}`)
  return msg
}

/**
 * The text to show for any error caught in the browser (#117). A fetch that got no answer is a TypeError with the
 * browser's own words ("Failed to fetch", "Load failed"): it becomes a sentence that says what to do. A full browser
 * storage becomes the same. Anything else keeps its message (server errors already went through `errorText`).
 */
export function messageOf(e: unknown): string {
  const name = (e as { name?: string } | null)?.name
  const kind = kindOf({ name, online: typeof navigator === 'undefined' ? undefined : navigator.onLine })
  const head = headlineKey(kind)
  if (head) {
    const step = nextStepKey(kind)
    return withNextStep(t(head), step ? t(step) : null)
  }
  if (e instanceof Error) return e.message || t('err.unknown')
  return typeof e === 'string' && e ? e : t('err.unknown')
}

/** Says which files were left out and what is accepted (a drop of an MP3 used to do nothing at all). */
export function reportRejectedFiles(rejected: { name: string }[], exts: readonly string[] = AUDIO_EXTENSIONS): void {
  if (!rejected.length) return
  const audio = exts.every((x) => (AUDIO_EXTENSIONS as readonly string[]).includes(x))
  const names = rejected.slice(0, 3).map((f) => f.name).join(', ') + (rejected.length > 3 ? ` (+${rejected.length - 3})` : '')
  const text = t(audio ? 'err.rejectedAudio' : 'err.rejectedFiles', { names, formats: formatsLabel(exts) })
  logEvent('warn', text)
  toast.error(text)
}

function detailOf(text: string): string {
  try {
    const body = JSON.parse(text)
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) return body.detail.map((d: any) => d?.msg ?? String(d)).join('; ')
  } catch { /* not JSON */ }
  if (looksLikeHtml(text)) return ''                          // a proxy's error page: say what it means instead
  const plain = text.trim()
  return plain.length > 500 ? plain.slice(0, 500) + '…' : plain
}

const pathOf = (url: string) => { try { return new URL(url).pathname } catch { return url || '?' } }
