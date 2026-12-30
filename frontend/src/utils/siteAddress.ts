// The site's address (#385). The canonical one is https://pysqa.com; the old Render address stays up with the same app and no redirect,
// because recordings, listening tests and preferences live in the browser and are bound to the address. Pure: dev-tests/test_site_address.js.

export const SITE_URL = 'https://pysqa.com'
export const OLD_HOST = 'pysqa-web.onrender.com'
const PUBLIC_HOSTS = ['pysqa.com', 'www.pysqa.com', OLD_HOST]

const host = (h: string) => h.toLowerCase().replace(/\.$/, '')

/** True only on the old address: never on pysqa.com, on a developer's machine or on a self-hosted copy. */
export const isOldAddress = (hostname: string) => host(hostname) === OLD_HOST

/** The same page at the new address. */
export const newAddressOf = (path: string) => SITE_URL + (path.startsWith('/') ? path : `/${path}`)

/**
 * The canonical URL of a route on the public addresses; null elsewhere (a self-hosted copy does not claim to be pysqa.com).
 * One per route: a fixed tag in index.html would declare every page of the app a copy of the home page.
 */
export function canonicalFor(hostname: string, pathname: string): string | null {
  if (!PUBLIC_HOSTS.includes(host(hostname))) return null
  return newAddressOf(pathname.replace(/\/+$/, '') || '/')
}
