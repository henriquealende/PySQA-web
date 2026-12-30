import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import './fonts.css'
import './index.css'
import { useLang } from './i18n'
import { prepareAccount } from './store/useAccount'
import { pruneResume } from './api/resume'

// Every request to the API says which language the messages should come in
const nativeFetch = window.fetch.bind(window)
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!url.includes('/api/')) return nativeFetch(input, init)
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  headers.set('X-Lang', useLang.getState().lang)
  return nativeFetch(input, { ...init, headers })
}

// On the way back from a sign-in the screen is put back first (#381); any other visit draws at once
void prepareAccount().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </React.StrictMode>
  )
  void pruneResume()      // screens kept for a sign-in that never came back
})
