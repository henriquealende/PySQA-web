/**
 * Optional accounts (#381): the pure rules. The API is `backend/accounts/contract.py`; here its answers are checked before
 * anything is shown (an answer that is not exactly right means "no accounts"), the sign-in address is built, the
 * `?login_error=` of the way back is read and removed, and the data of the stores that crosses the round trip to the
 * provider is picked. Tested by `dev-tests/test_account.js`.
 */
export type ProviderId = 'google' | 'microsoft'
export interface Providers { providers: ProviderId[]; policyVersion: string }

export interface Identity { provider: ProviderId; email: string | null }
export interface Me {
  display_name: string
  company: string
  sector: string
  intended_use: string
  identities: Identity[]
  consent: { policy_version: string; accepted_at: string } | null
  policy_version: string
  /** When the account was made: tells two accounts apart in this browser without keeping anything personal (#384). */
  created_at: string
}

export const PROFILE_MAX = { display_name: 120, company: 120, sector: 120, intended_use: 500 } as const
export type ProfileField = keyof typeof PROFILE_MAX

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const isProvider = (v: unknown): v is ProviderId => v === 'google' || v === 'microsoft'

/** GET /api/auth/providers. Null = accounts are off: not enabled, no provider, no policy version or anything else. */
export function parseProviders(body: unknown): Providers | null {
  if (!isObj(body) || body.enabled !== true || !Array.isArray(body.providers) || !str(body.policy_version)) return null
  const providers = [...new Set(body.providers.map((p: unknown) => (isObj(p) ? p.id : null)).filter(isProvider))]
  return providers.length ? { providers, policyVersion: body.policy_version } : null
}

/** GET /api/me (also the answer of PATCH and of the consent). Null when it is not one. */
export function parseMe(body: unknown): Me | null {
  if (!isObj(body) || typeof body.display_name !== 'string' || !str(body.policy_version) || !Array.isArray(body.identities)) return null
  const c = body.consent
  return {
    display_name: body.display_name, company: str(body.company), sector: str(body.sector), intended_use: str(body.intended_use),
    identities: body.identities.filter((i: unknown) => isObj(i) && isProvider(i.provider))
      .map((i: any) => ({ provider: i.provider, email: str(i.email) || null })),
    consent: isObj(c) && str(c.policy_version) ? { policy_version: c.policy_version, accepted_at: str(c.accepted_at) } : null,
    policy_version: body.policy_version,
    created_at: str(body.created_at),
  }
}

/** The person has to accept the current privacy policy (again). */
export const needsConsent = (me: Me | null): boolean => !!me && me.consent?.policy_version !== me.policy_version

/**
 * The way back the server accepts: a path of this site (one leading "/", no "//", no "\"), printable ASCII, at most 512
 * characters. The query is dropped when it does not pass, and anything else becomes "/". Give it `window.location`'s parts,
 * which the browser has already percent-encoded.
 */
export const RETURN_TO_MAX = 512
export function safeReturnTo(pathname: string, search = ''): string {
  const ok = (s: string) => /^\/[\x21-\x7e]*$/.test(s) && s.length <= RETURN_TO_MAX && !s.includes('//') && !s.includes('\\')
  const full = pathname + stripLoginError(search).search
  return ok(full) ? full : ok(pathname) ? pathname : '/'
}

export function loginUrl(provider: ProviderId, returnTo: string, policyVersion: string, language: 'pt' | 'en'): string {
  const q = new URLSearchParams({ return_to: returnTo, policy_version: policyVersion, language })
  return `/api/auth/${provider}/login?${q.toString()}`
}

export const LOGIN_ERRORS = ['login_failed', 'login_cancelled', 'provider_unknown', 'bad_return_to', 'policy_required', 'rate_limited', 'accounts_unavailable'] as const
export type LoginError = (typeof LOGIN_ERRORS)[number]

/** Takes `login_error` out of a query string; an unknown code counts as a failed sign-in. */
export function stripLoginError(search: string): { code: LoginError | null; search: string } {
  const q = new URLSearchParams(search)
  const raw = q.get('login_error')
  if (raw === null) return { code: null, search }
  q.delete('login_error')
  const rest = q.toString()
  return { code: (LOGIN_ERRORS as readonly string[]).includes(raw) ? (raw as LoginError) : 'login_failed', search: rest ? `?${rest}` : '' }
}

/** The data of a store (no actions, without the excluded fields): what can be written to IndexedDB and put back. */
export function pickData(state: object, exclude: readonly string[] = []): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([k, v]) => typeof v !== 'function' && !exclude.includes(k)))
}

/** A sign-in that was started longer ago than this is not resumed. */
export const RESUME_MAX_MS = 60 * 60 * 1000
export function resumeIsFresh(flag: string | null, now: number): boolean {
  if (!flag) return false
  const at = Number(flag)
  return Number.isFinite(at) && now - at >= 0 && now - at < RESUME_MAX_MS
}

/**
 * A kept screen nobody will come back for (the tab was closed at the provider): as old as a sign-in that is no longer resumed,
 * or without a readable time. A younger one may be another tab's, still at the provider.
 */
export function resumeIsStale(at: unknown, now: number): boolean {
  return typeof at !== 'number' || !Number.isFinite(at) || now - at >= RESUME_MAX_MS
}

/** The word typed to delete the account, in the interface language (case and outer spaces ignored). */
export const confirmsDelete = (typed: string, word: string): boolean => typed.trim().toLocaleUpperCase() === word.toLocaleUpperCase()
