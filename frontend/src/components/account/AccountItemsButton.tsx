/** The button that opens the saved models or flows. Nothing at all without accounts or signed out. */
import { Cloud } from 'lucide-react'
import { useAccount } from '../../store/useAccount'

export function useSignedIn(): boolean {
  return useAccount((s) => s.status === 'on' && !!s.me)
}

export default function AccountItemsButton({ label, title, onClick, className = 'btn btn-secondary', testId }: {
  label: string; title: string; onClick: () => void; className?: string; testId: string
}) {
  if (!useSignedIn()) return null
  return (
    <button type="button" className={className} onClick={onClick} title={title} aria-label={title} data-testid={testId}>
      <Cloud size={13} aria-hidden="true" /> <span>{label}</span>
    </button>
  )
}
