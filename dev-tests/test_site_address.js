// The new address (#385): utils/siteAddress.ts says where the "site moved" notice and the canonical link apply, plus the PT/EN texts.
const fs = require('fs')
const path = require('path')
const { loadTs, check, done } = require('./ts_load')
const S = loadTs('utils/siteAddress.ts')

check('old address', S.isOldAddress('pysqa-web.onrender.com') && S.isOldAddress('PySQA-web.onrender.com.'))
for (const h of ['pysqa.com', 'www.pysqa.com', 'localhost', '127.0.0.1', '', '192.168.0.10', 'pysqa.example.org',
  'my-pysqa-web.onrender.com', 'pysqa-web-pr-1.onrender.com', 'pysqa-web.onrender.com.example.org']) {
  check(`no notice on "${h}"`, !S.isOldAddress(h))
}

check('the link keeps the page', S.newAddressOf('/docs/sobre?x=1#versao') === 'https://pysqa.com/docs/sobre?x=1#versao')
for (const h of ['pysqa.com', 'www.pysqa.com', 'pysqa-web.onrender.com']) {
  check(`canonical on ${h}`, S.canonicalFor(h, '/') === 'https://pysqa.com/' && S.canonicalFor(h, '/batch/') === 'https://pysqa.com/batch', S.canonicalFor(h, '/batch/'))
}
check('no canonical elsewhere', S.canonicalFor('localhost', '/') === null && S.canonicalFor('pysqa.example.org', '/batch') === null)

const src = (f) => fs.readFileSync(path.join(__dirname, '../frontend/src', f), 'utf8')
const keys = (lang) => [...src(`i18n/locales/${lang}/address.ts`).matchAll(/^\s*'(move\.[^']+)':/gm)].map((m) => m[1])
const notice = src('components/MovedNotice.tsx')
const used = [...notice.matchAll(/t\('(move\.[^']+)'/g)].map((m) => m[1])
  .concat(notice.match(/const ITEMS = \[(.*?)\]/)[1].match(/\w+/g).map((k) => `move.${k}`))
for (const lang of ['pt', 'en']) {
  const missing = used.filter((k) => !keys(lang).includes(k))
  check(`${lang}: notice texts exist`, missing.length === 0, missing)
}
check('the notice goes through <Notice> and Layout', /<Notice /.test(notice) && /<MovedNotice \/>/.test(src('components/Layout.tsx')))
done()
