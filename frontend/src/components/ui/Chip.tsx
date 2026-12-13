import type { ReactNode } from 'react'
import clsx from 'clsx'

export type ChipTone = 'neutral' | 'ok' | 'fail' | 'warn' | 'accent'

const TONE: Record<ChipTone, string> = {
  neutral: 'border-border text-slate-300',
  ok: 'border-teal/50 text-teal bg-teal/10',
  fail: 'border-red-400/50 text-red-300 bg-red-500/10',
  warn: 'border-amber-400/50 text-amber-300 bg-amber-400/10',
  accent: 'border-orange/50 text-orange bg-orange/10',
}

/** A state or a value in a pill (issue #84): green = ok, red = fail, amber = attention, the same in every page. */
export default function Chip({ tone = 'neutral', children, title, className, testId }: {
  tone?: ChipTone; children: ReactNode; title?: string; className?: string; testId?: string
}) {
  return (
    <span title={title} data-testid={testId}
      className={clsx('inline-flex items-center gap-1 h-6 px-2.5 rounded-full border text-[11px] whitespace-nowrap tabular-nums', TONE[tone], className)}>
      {children}
    </span>
  )
}
