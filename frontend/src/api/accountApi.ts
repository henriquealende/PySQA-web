/**
 * The account endpoints (backend/accounts/contract.py). The two reads made when the app starts are silent: whatever goes wrong
 * means "no accounts" or "signed out", with nothing on screen and nothing in the event log. The actions the person asks for
 * throw with the server's sentence, like the rest of the app.
 */
import { errorText } from './errors'
import { parseMe, parseProviders, type Me, type Providers } from '../utils/account'

async function quietJson(url: string): Promise<{ status: number; body: unknown }> {
  try {
    const res = await fetch(url, { cache: 'no-store' })
    const json = res.headers.get('content-type')?.includes('json')
    return { status: res.status, body: json ? await res.json() : null }
  } catch { return { status: 0, body: null } }
}

export async function fetchProviders(): Promise<Providers | null> {
  const r = await quietJson('/api/auth/providers')
  return r.status === 200 ? parseProviders(r.body) : null
}

/** 'off' when the server says accounts are unavailable; null when signed out. */
export async function fetchMe(): Promise<Me | null | 'off'> {
  const r = await quietJson('/api/me')
  if (r.status === 503) return 'off'
  return r.status === 200 ? parseMe(r.body) : null
}

export class SignedOutError extends Error {}

async function call(url: string, method: string, body?: unknown): Promise<Response> {
  const res = await fetch(url, {
    method, cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (res.status === 401) throw new SignedOutError(await errorText(res))
  if (!res.ok) throw new Error(await errorText(res))
  return res
}

async function meFrom(res: Response): Promise<Me> {
  const me = parseMe(await res.json())
  if (!me) throw new Error(await errorText(new Response('', { status: 502 })))
  return me
}

/**
 * False: the accounts were unavailable (503). The server still removed the cookie, so this browser is signed out, but the
 * session could not be erased there.
 */
export async function signOut(): Promise<boolean> {
  const res = await fetch('/api/auth/logout', { method: 'POST', cache: 'no-store' })
  if (res.status === 503) return false
  if (res.status === 401) return true
  if (!res.ok) throw new Error(await errorText(res))
  return true
}
export const saveProfile = async (patch: Record<string, string>): Promise<Me> => meFrom(await call('/api/me', 'PATCH', patch))
export const acceptPolicy = async (version: string): Promise<Me> => meFrom(await call('/api/me/consent', 'PUT', { policy_version: version }))
export const exportAccount = async (): Promise<Blob> => (await call('/api/me/export', 'GET')).blob()
export const deleteAccount = async (): Promise<void> => { await call('/api/me', 'DELETE') }
