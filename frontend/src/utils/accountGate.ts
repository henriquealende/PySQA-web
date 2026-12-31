/**
 * Tools that compute on the person's own file only with a free account (#383). The server decides
 * (`backend/accounts/gating.py`); the browser only reads its refusal and offers the next step. Pure part, tested by
 * `dev-tests/test_account_gate.js`.
 */
export type GatedTool = 'batch' | 'flow' | 'modal' | 'vk'

/** The refusal is told apart by its `code`, never by the sentence or by the status alone (`auth_required` is another 401). */
export function isAccountRequired(status: number, text: string): boolean {
  if (status !== 401) return false
  try { return (JSON.parse(text) as { code?: unknown } | null)?.code === 'account_required' } catch { return false }
}

/** Where the examples that fit each tool are: opened from there, nothing on screen is replaced without the person's click. */
export const EXAMPLES_OF: Record<GatedTool, string> = {
  batch: '/docs/exemplos#banco',
  flow: '/docs/exemplos#banco',
  modal: '/docs/exemplos#medicoes',
  vk: '/docs/exemplos#ex-runup',
}

/** A calculation that starts by itself asks once per key in a page load; one the person started always asks. */
export function shouldAsk(asked: ReadonlySet<string>, auto?: string): boolean {
  return !auto || !asked.has(auto)
}
