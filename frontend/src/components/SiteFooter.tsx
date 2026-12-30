import { Link } from 'react-router'
import { librariesText, useVersionInfo } from '../api/provenance'
import { useT } from '../i18n'
import { PRIVACY_PATH } from '../utils/privacy'

const REPO = 'https://github.com/henriquealende/PySQA-web'

/** Licence, source code and version, on every page. A phone keeps it on one line: the links and the version stay. */
export default function SiteFooter({ className = 'flex' }: { className?: string }) {
  const t = useT()
  const ver = useVersionInfo()
  return (
    <footer className={`${className} shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-0.5 px-4 py-1 bg-surface border-t border-border text-xs text-muted`}>
      <span className="hidden sm:inline">{t('footer.free')}</span>
      <a href={`${REPO}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className="hover:text-teal underline">{t('footer.license')}</a>
      <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-teal underline">{t('footer.source')}</a>
      <Link to={PRIVACY_PATH} className="hover:text-teal underline">{t('footer.privacy')}</Link>
      {ver && <Link to="/docs/sobre#versao" className="hover:text-teal" title={librariesText(ver)} data-testid="app-version">v{ver.version}</Link>}
    </footer>
  )
}
