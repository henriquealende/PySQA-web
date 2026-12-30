/**
 * `/api/me/items` (#384). Every call may fail (accounts or database down, session ended): it throws with the server's
 * sentence, `SignedOutError` on 401, and nothing of the browser depends on it. A server that does not answer is given up.
 */
import { SignedOutError } from './accountApi'
import { errorText } from './errors'
import { parseItem, parseItemList, type Item, type ItemKind, type ItemSummary } from '../utils/accountItems'

const TIMEOUT_MS = 20_000

export class ItemError extends Error {
  constructor(message: string, public code: string) { super(message) }
}

async function call(path: string, method = 'GET', body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`/api/me/items${path}`, {
      method, cache: 'no-store', signal: AbortSignal.timeout?.(TIMEOUT_MS),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (e) {
    throw (e as Error).name === 'TimeoutError' ? new TypeError('timeout') : e
  }
  if (res.ok) return res
  const answer = await res.clone().json().catch(() => null)
  const code = String(answer?.code ?? '')
  // a name already taken or a change made elsewhere is a question to the person, not a failure to log
  if (code === 'item_exists' || code === 'item_conflict') throw new ItemError(String(answer.detail ?? ''), code)
  const text = await errorText(res)
  if (res.status === 401) throw new SignedOutError(text)
  throw new ItemError(text, code)
}

async function read<T>(res: Response, parse: (body: unknown) => T | null): Promise<T> {
  const got = parse(await res.json().catch(() => null))
  if (got === null) throw new Error(await errorText(new Response('', { status: 502 })))
  return got
}

export const listItems = async (kind?: ItemKind): Promise<ItemSummary[]> => read(await call(kind ? `?kind=${kind}` : ''), parseItemList)
export const getItem = async (id: string): Promise<Item> => read(await call(`/${id}`), parseItem)
export const createItem = async (kind: ItemKind, name: string, payload: unknown): Promise<Item> => read(await call('', 'POST', { kind, name, payload }), parseItem)
export const updateItem = async (id: string, revision: number, change: { name?: string; payload?: unknown }): Promise<Item> =>
  read(await call(`/${id}`, 'PATCH', { revision, ...change }), parseItem)
export const deleteItem = async (id: string): Promise<void> => { await call(`/${id}`, 'DELETE') }
