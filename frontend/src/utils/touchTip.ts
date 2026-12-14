/**
 * Tips on a touch screen (#114): a finger has no hover, so the `title` of a button (its tip on a computer) appears
 * when the finger rests on it. Pure part: where the bubble goes and which element's tip it is. Drawn by
 * `components/TouchTips.tsx`; tested by `dev-tests/test_touch_tips.js`.
 */

export const HOLD_MS = 450          // a rest, not a tap
export const MOVE_PX = 10           // further than this is a scroll, not a rest
export const SHOW_MS = 2600         // how long the bubble stays after the finger lifts
const GAP = 8, MARGIN = 6

export interface Box { left: number; top: number; width: number; height: number }

/** Where the bubble goes: above the element when it fits (the finger covers what is below), else below; kept inside the window. */
export function placeTip(target: Box, bubble: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number; above: boolean } {
  const above = target.top - GAP - bubble.height >= MARGIN
  const top = above ? target.top - GAP - bubble.height : Math.min(target.top + target.height + GAP, view.height - bubble.height - MARGIN)
  const centre = target.left + target.width / 2
  const left = Math.max(MARGIN, Math.min(centre - bubble.width / 2, view.width - bubble.width - MARGIN))
  return { left: Math.round(left), top: Math.round(Math.max(MARGIN, top)), above }
}

/** The text of a tip: the title, or else the accessible name of an icon-only control; never an empty or a one-letter one. */
export function tipText(title: string | null, ariaLabel: string | null, visibleText: string): string | null {
  const t = (title ?? '').trim() || (visibleText.trim() ? '' : (ariaLabel ?? '').trim())
  return t.length > 1 ? t : null
}
