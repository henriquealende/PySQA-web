// Opening the microphone on an iPhone (issue #104): utils/micAccess.ts decides what WebKit needs.
const { loadTs, check, done } = require('./ts_load')
const M = loadTs('utils/micAccess.ts')

const chromeIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1'
const safariIpad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'
const chromeWin = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'

check('Chrome on an iPhone is WebKit', M.isAppleMobile({ userAgent: chromeIphone }))
check('an iPad that says Macintosh, with touch', M.isAppleMobile({ userAgent: safariIpad, platform: 'MacIntel', maxTouchPoints: 5 }))
check('a Mac without touch is not', !M.isAppleMobile({ userAgent: safariIpad, platform: 'MacIntel', maxTouchPoints: 0 }))
check('Windows and Android are not', !M.isAppleMobile({ userAgent: chromeWin, platform: 'Win32' }) && !M.isAppleMobile({ userAgent: androidChrome, platform: 'Linux armv8l', maxTouchPoints: 5 }))

check('iPhone: the hardware rate (no option)', M.contextOptions(true, 48000) === undefined)
check('elsewhere: the chosen rate', JSON.stringify(M.contextOptions(false, 44100)) === '{"sampleRate":44100}')

check('blocked on an iPhone points to Settings', M.micErrorKey('NotAllowedError', true) === 'rec.mic.blockedIos')
check('blocked elsewhere: the site settings', M.micErrorKey('NotAllowedError', false) === 'rec.toast.micBlocked')
check('no device', M.micErrorKey('NotFoundError', false) === 'rec.mic.notFound')
check('in use', M.micErrorKey('NotReadableError', true) === 'rec.mic.busy')
check('anything else keeps the message', M.micErrorKey('TypeError', true) === 'rec.toast.openFail' && M.micErrorKey(undefined, false) === 'rec.toast.openFail')

check('no mediaDevices: cannot ask', !M.canAskMic(undefined, true))
check('not a secure page: cannot ask', !M.canAskMic({ getUserMedia() {} }, false))
check('secure page with getUserMedia', M.canAskMic({ getUserMedia() {} }, true))

// every key used exists in both languages
const fs = require('fs'), path = require('path')
for (const lang of ['pt', 'en']) {
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'frontend', 'src', 'i18n', 'locales', lang, 'recording.ts'), 'utf8')
  const keys = ['rec.mic.blockedIos', 'rec.toast.micBlocked', 'rec.mic.notFound', 'rec.mic.busy', 'rec.toast.openFail', 'rec.mic.noApi', 'rec.mic.noApiIos', 'rec.mic.suspended', 'rec.mic.nothing', 'rec.mic.rate']
  const missing = keys.filter((k) => !src.includes(`'${k}'`))
  check(`texts in ${lang}`, missing.length === 0, missing.join(', '))
}
done()
