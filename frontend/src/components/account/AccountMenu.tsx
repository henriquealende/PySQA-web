/** The account in the header (tablet and desktop) and in the phone menu. Draws nothing when accounts are off. */
import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router'
import { LogIn, LogOut, UserRound } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import { useAccount } from '../../store/useAccount'
import { useSignOut } from './useSignOut'

const item = 'flex items-center gap-2.5 h-9 px-3 rounded-lg text-sm text-fg-soft hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'

export function HeaderAccount() {
  const t = useT()
  const { status, me, openSignIn } = useAccount()
  const signOut = useSignOut()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])

  if (status !== 'on') return null
  if (!me) {
    return (
      <button type="button" onClick={() => openSignIn()} title={t('acc.signIn')} aria-label={t('acc.signIn')} data-testid="hdr-sign-in"
        className="btn btn-secondary btn-sm ml-1">
        <LogIn size={14} aria-hidden="true" /><span className="hidden md:inline">{t('acc.signIn')}</span>
      </button>
    )
  }
  const initial = me.display_name.trim().charAt(0).toUpperCase()
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" data-testid="hdr-account"
        title={t('acc.menu')} aria-label={t('acc.menu')} className="icon-btn w-8 h-8 ml-1 bg-teal/15 border border-teal/50 text-teal text-xs font-semibold">
        {initial || <UserRound size={15} aria-hidden="true" />}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-56 z-50 rounded-xl border border-border bg-surface shadow-2xl p-2 flex flex-col gap-1">
          {me.display_name && <span className="px-3 py-1 text-xs text-muted truncate">{me.display_name}</span>}
          <NavLink to="/account" onClick={() => setOpen(false)} className={item}><UserRound size={15} aria-hidden="true" />{t('nav.account')}</NavLink>
          <button type="button" onClick={() => { setOpen(false); void signOut() }} className={item}><LogOut size={15} aria-hidden="true" />{t('acc.signOut')}</button>
        </div>
      )}
    </div>
  )
}

export function PhoneAccount() {
  const t = useT()
  const { status, me, openSignIn } = useAccount()
  const signOut = useSignOut()
  if (status !== 'on') return null
  const row = clsx(item, 'h-11 gap-3 font-medium')
  return (
    <div className="flex flex-col gap-1.5 pt-1.5 border-t border-border" data-testid="menu-account">
      {me ? (
        <>
          <NavLink to="/account" className={row}><UserRound size={19} aria-hidden="true" />{t('nav.account')}</NavLink>
          <button type="button" onClick={() => void signOut()} className={row}><LogOut size={19} aria-hidden="true" />{t('acc.signOut')}</button>
        </>
      ) : (
        <button type="button" onClick={() => openSignIn()} className={row} data-testid="menu-sign-in"><LogIn size={19} aria-hidden="true" />{t('acc.signIn')}</button>
      )}
    </div>
  )
}
