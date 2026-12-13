import { t } from '../i18n'
import { logEvent } from '../store/useEventLog'

export class SessionExpiredError extends Error {
  constructor() { super(t('cal.api.sessionExpired')) }
}

// FastAPI answers errors as {"detail": "..."}; show the sentence, not the JSON.
// Every server error passes here, so it is also written to the event log (issue #82) with the status and the address.
export async function errorText(res: Response): Promise<string> {
  const msg = detailOf(await res.text()) || t('cal.api.requestFailed', { status: res.status })
  logEvent('error', `HTTP ${res.status} ${pathOf(res.url)}: ${msg}`)
  return msg
}

function detailOf(text: string): string {
  try {
    const body = JSON.parse(text)
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) return body.detail.map((d: any) => d?.msg ?? String(d)).join('; ')
  } catch { /* not JSON */ }
  return text.length > 500 ? text.slice(0, 500) + '…' : text
}

const pathOf = (url: string) => { try { return new URL(url).pathname } catch { return url || '?' } }
