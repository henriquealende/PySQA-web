import { apiFetch, checkResponse } from './http'
import type { FlowAnswer } from '../utils/batchFlow'

/** One file through a chain of blocks and one analysis (POST /api/flow/run, #175). Nothing is added to the session. */
export async function runFlowJob(sessionId: string, audioId: string, body: Record<string, unknown>, opts: { signal?: AbortSignal; job?: string } = {}): Promise<FlowAnswer> {
  const res = await apiFetch(sessionId, '/api/flow/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: opts.signal,
    body: JSON.stringify({ ...body, session_id: sessionId, audio_id: audioId, ...(opts.job ? { job: opts.job } : {}) }),
  })
  await checkResponse(res)
  return res.json()
}
