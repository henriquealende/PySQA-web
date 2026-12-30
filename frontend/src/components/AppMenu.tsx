/**
 * The one menu of the header (#391): with a signed-in account its button is the avatar, otherwise the gear (with "Entrar"
 * beside it when the site has accounts). It holds My account, the settings, the keyboard shortcuts (Post-Processing), the
 * tutorial of the page, the event log and sign out. The phone menu shows the same entries (`PhoneMenu`).
 * The badge of the event log (errors and warnings not seen) is on the button too, so it stays on screen.
 */
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ChevronLeft, GraduationCap, Keyboard, LogIn, LogOut, ScrollText, Settings, UserRound } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useAccount } from '../store/useAccount'
import { useEventLog } from '../store/useEventLog'
import { useTours } from '../store/useTours'
import { tourForPath } from '../utils/tours'
import { unseen } from '../utils/eventLog'
import { useSignOut } from './account/useSignOut'
import SettingsPanel from './SettingsPanel'
import ShortcutsHelp from './ShortcutsHelp'

const item = 'flex items-center gap-2.5 h-10 shrink-0 px-3 rounded-lg text-sm text-left text-fg-soft hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'

export const useUnseenEvents = (): number => useEventLog((s) => unseen(s.events, s.seenAt))

export function EventBadge({ n, className }: { n: number; className?: string }) {
  if (!n) return null
  return (
    <span aria-hidden="true" data-testid="log-badge"
      className={clsx('min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-[11px] leading-4 font-semibold text-dark text-center', className)}>{n > 99 ? '99+' : n}</span>
  )
}

/** The entries, the same on both menus. `done` closes the menu; a window opened from here gives the focus back to its button. */
function Entries({ done, onSettings, onShortcuts, divider }: { done: () => void; onSettings: () => void; onShortcuts?: () => void; divider?: boolean }) {
  const t = useT()
  const { pathname } = useLocation()
  const tour = tourForPath(pathname)
  const n = useUnseenEvents()
  const { status, me } = useAccount()
  const signOut = useSignOut()
  const signedIn = status === 'on' && !!me
  const logName = n ? t('log.buttonN', { n }) : t('log.button')
  return (
    <>
      {signedIn && (
        <>
          {me.display_name && <span className="col-span-2 px-3 py-1 text-xs text-muted truncate">{me.display_name}</span>}
          <Link to="/account" onClick={done} className={item} data-testid="menu-my-account"><UserRound size={16} aria-hidden="true" />{t('nav.account')}</Link>
        </>
      )}
      <button type="button" onClick={onSettings} className={item} data-testid="hdr-settings"><Settings size={16} aria-hidden="true" />{t('set.title')}</button>
      {onShortcuts && (
        <button type="button" onClick={onShortcuts} className={item} data-testid="menu-shortcuts"><Keyboard size={16} aria-hidden="true" />{t('hdr.shortcuts')}</button>
      )}
      {tour && (
        <button type="button" onClick={() => { done(); useTours.getState().start(tour.id) }} className={item} data-testid="tour-open">
          <GraduationCap size={16} aria-hidden="true" />{t('tour.open')}
        </button>
      )}
      <button type="button" onClick={() => { done(); useEventLog.getState().setOpen(true) }} className={item} data-testid="log-button" aria-label={logName}>
        <ScrollText size={16} aria-hidden="true" />{t('log.button')}<EventBadge n={n} className="ml-auto" />
      </button>
      {signedIn && (
        <button type="button" onClick={() => { done(); void signOut() }} className={clsx(item, divider && 'border-t border-border rounded-t-none')} data-testid="menu-sign-out">
          <LogOut size={16} aria-hidden="true" />{t('acc.signOut')}
        </button>
      )}
    </>
  )
}

function Back({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" onClick={onClick} aria-label={t('menu.back')} title={t('menu.back')} data-testid="menu-back"
      className="flex items-center gap-1 self-start shrink-0 -ml-1 h-8 pr-2 rounded-lg text-sm font-semibold text-fg hover:bg-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
      <ChevronLeft size={16} aria-hidden="true" />{t('set.title')}
    </button>
  )
}

export function HeaderMenu({ wide, setWide }: { wide: boolean; setWide: (w: boolean) => void }) {
  const t = useT()
  const { pathname } = useLocation()
  const { status, me, openSignIn } = useAccount()
  const [view, setView] = useState<'closed' | 'main' | 'settings'>('closed')
  const [help, setHelp] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const n = useUnseenEvents()
  const open = view !== 'closed'
  const signedIn = status === 'on' && !!me
  // closing from inside the menu puts the focus back on its button, so a window opened next returns there
  const done = () => { setView('closed'); btn.current?.focus() }

  useEffect(() => { if (view !== 'closed') panel.current?.querySelector<HTMLElement>('a, button')?.focus() }, [view])
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setView('closed') }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setView('closed'); btn.current?.focus() } }
    document.addEventListener('mousedown', out)
    document.addEventListener('focusin', out)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('focusin', out); document.removeEventListener('keydown', key) }
  }, [open])

  const name = [t(signedIn ? 'acc.menu' : 'menu.open'), n ? t('log.buttonN', { n }) : ''].filter(Boolean).join(' · ')
  return (
    <>
      <div ref={box} className="relative">
        <button ref={btn} type="button" onClick={() => setView(open ? 'closed' : 'main')} aria-expanded={open} aria-haspopup="dialog"
          title={name} aria-label={name} data-testid="hdr-menu"
          className={clsx('relative icon-btn w-8 h-8', signedIn ? 'ml-1 bg-teal/15 border border-teal/50 text-teal text-xs font-semibold' : ['icon-btn-ghost', open && 'text-teal bg-panel'])}>
          {signedIn
            ? me.display_name.trim().charAt(0).toUpperCase() || <UserRound size={15} aria-hidden="true" />
            : <Settings size={17} aria-hidden="true" className={clsx('transition-transform duration-300', open && 'rotate-45')} />}
          <EventBadge n={n} className="absolute -top-1 -right-1" />
        </button>
        {open && (
          <div ref={panel} role="dialog" aria-label={t(view === 'settings' ? 'set.title' : 'menu.title')} data-testid="app-menu"
            className={clsx('absolute right-0 top-full mt-2 z-50 max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-xl border border-border bg-surface shadow-2xl animate-in slide-in-from-bottom-2 flex flex-col [&>*]:shrink-0',
              view === 'settings' ? 'w-80 p-4 gap-4' : 'w-64 p-2 gap-0.5')}>
            {view === 'settings'
              ? <><Back onClick={() => setView('main')} /><SettingsPanel menu={{ wide, setWide }} /></>
              : <Entries divider done={done} onSettings={() => setView('settings')}
                  onShortcuts={pathname.startsWith('/post-processing') ? () => { done(); setHelp(true) } : undefined} />}
          </div>
        )}
      </div>
      {status === 'on' && !me && (
        <button type="button" onClick={() => openSignIn()} title={t('acc.signIn')} aria-label={t('acc.signIn')} data-testid="hdr-sign-in" className="btn btn-secondary btn-sm ml-1">
          <LogIn size={14} aria-hidden="true" /><span className="hidden md:inline">{t('acc.signIn')}</span>
        </button>
      )}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </>
  )
}

/** The end of the phone menu: sign in, then the same entries; Settings take the place of the menu until "back". */
export function PhoneMenu({ settings, setSettings, close }: { settings: boolean; setSettings: (v: boolean) => void; close: () => void }) {
  const t = useT()
  const { status, me, openSignIn } = useAccount()
  if (settings) {
    return (
      <div className="flex flex-col gap-4 py-1" onClick={(e) => e.stopPropagation()} data-testid="menu-settings">
        <Back onClick={() => setSettings(false)} />
        <SettingsPanel />
      </div>
    )
  }
  return (
    // a tap on an entry closes the menu (the handler around it); Settings keep it open
    <div className="grid grid-cols-2 gap-0.5 mt-1.5 pt-1.5 border-t border-border" data-testid="menu-general"
      onClick={(e) => { if ((e.target as Element).closest('[data-testid=hdr-settings]')) e.stopPropagation() }}>
      {status === 'on' && !me && (
        <button type="button" onClick={() => openSignIn()} className={item} data-testid="menu-sign-in"><LogIn size={16} aria-hidden="true" />{t('acc.signIn')}</button>
      )}
      <Entries done={close} onSettings={() => setSettings(true)} />
    </div>
  )
}
