import { useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number; min: number; max: number; onChange: (v: number) => void
}

/**
 * A number the person can type (#350). While typing, the field keeps the text as it is and hands over only values inside the limits;
 * the limits are applied on leaving it. Clamping at every key turned "-45" into 45 and "105" into 160.
 */
export default function NumField({ value, min, max, onChange, onBlur, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input {...rest} type="number" min={min} max={max} value={draft ?? value}
      onChange={(e) => {
        const text = e.target.value, v = Number(text)
        setDraft(text)
        if (text !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v)
      }}
      onBlur={(e) => {
        const text = e.target.value, v = Number(text)
        if (draft !== null && text !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)))
        setDraft(null)
        onBlur?.(e)
      }} />
  )
}
