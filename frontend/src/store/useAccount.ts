/**
 * The optional account of this tab (#381). `status`: 'loading' until the server answered, 'off' = no account UI anywhere
 * (the site without accounts), 'on' = accounts exist; `me` is then the signed-in person or null.
 */
import { create } from 'zustand'
import * as api from '../api/accountApi'
import { finishResume, restoreResume, resumePending, type Intent } from '../api/resume'
import { rehydrateSession } from '../api/http'
import { stripLoginError, type LoginError, type Me, type Providers } from '../utils/account'

interface AccountState {
  status: 'loading' | 'off' | 'on'
  providers: Providers | null
  me: Me | null
  dialog: { reason?: string; intent?: Intent } | null      // the sign-in dialog, when open
  loginError: LoginError | null
  consentLater: boolean                                     // the renewed acceptance was closed for this visit
  openSignIn: (opts?: { reason?: string; intent?: Intent }) => void
  closeSignIn: () => void
  clearLoginError: () => void
  setMe: (me: Me | null) => void
  setConsentLater: () => void
}

export const useAccount = create<AccountState>((set) => ({
  status: 'loading', providers: null, me: null, dialog: null, loginError: null, consentLater: false,
  openSignIn: (opts = {}) => set({ dialog: opts, loginError: null }),
  closeSignIn: () => set({ dialog: null }),
  clearLoginError: () => set({ loginError: null }),
  setMe: (me) => set({ me }),
  setConsentLater: () => set({ consentLater: true }),
}))

let returnedError: LoginError | null = null
let returned = false

/** Before the first draw: takes `?login_error=` out of the address and puts the screen of a sign-in back. */
export async function prepareAccount(): Promise<void> {
  const { code, search } = stripLoginError(window.location.search)
  returnedError = code
  if (code) window.history.replaceState(window.history.state, '', window.location.pathname + search + window.location.hash)
  returned = resumePending()
  // never hold the page back for long because of a browser database that does not answer
  if (returned) await Promise.race([restoreResume(), new Promise<void>((r) => window.setTimeout(r, 4000))])
}

const handlers = new Map<string, (data: unknown) => void>()
/** What to do when the person comes back signed in from a sign-in asked with this intent (#383). */
export function onResume(kind: string, run: (data: unknown) => void): void { handlers.set(kind, run) }

let started = false

/** Once per page load, without holding anything back. */
export async function initAccount(): Promise<void> {
  if (started) return
  started = true
  const providers = await api.fetchProviders()
  const me = providers ? await api.fetchMe() : 'off'
  const on = !!providers && me !== 'off'
  // a sign-in that came back with an error is answered even if accounts went off meanwhile: the person asked
  useAccount.setState({ status: on ? 'on' : 'off', providers: on ? providers : null, me: me === 'off' ? null : me, loginError: on || returned ? returnedError : null })
  if (!returned) return
  await rehydrateSession()
  const intent = await finishResume()
  if (intent && me && me !== 'off') handlers.get(intent.kind)?.(intent.data)
}

/**
 * For the tools that need an account (#383): true = go ahead (signed in, or a site without accounts). Otherwise the sign-in
 * dialog opens with `reason`, and `intent` is handed to its `onResume` handler once the person is back and signed in.
 */
export function requireAccount(opts: { reason?: string; intent?: Intent } = {}): boolean {
  const s = useAccount.getState()
  if (s.status !== 'on' || s.me) return true
  s.openSignIn(opts)
  return false
}
