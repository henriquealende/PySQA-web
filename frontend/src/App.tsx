import { Suspense, lazy, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router'
import Layout from './components/Layout'
import { rehydrateSession } from './api/http'
import PostProcessingPage from './pages/PostProcessing/PostProcessingPage'
import SystemAnalysisPage from './pages/SystemAnalysis/SystemAnalysisPage'
import { usePrefs } from './store/usePrefs'
import { initAccount } from './store/useAccount'

const DocsPage = lazy(() => import('./pages/Docs/DocsPage'))
const BatchPage = lazy(() => import('./pages/Batch/BatchPage'))
const AuralizationPage = lazy(() => import('./pages/Auralization/AuralizationPage'))
const RoadmapPage = lazy(() => import('./pages/Roadmap/RoadmapPage'))
const JuryPage = lazy(() => import('./pages/Jury/JuryPage'))
const HomePage = lazy(() => import('./pages/Home/HomePage'))
const AccountPage = lazy(() => import('./pages/Account/AccountPage'))

/**
 * `/`: the home page. When the user chose "open in Post-Processing" in Settings, only the first page of a visit
 * (history index 0) is sent there, so the Home links keep working.
 */
function Start() {
  const startPage = usePrefs((s) => s.startPage)
  const firstPage = ((window.history.state as { idx?: number } | null)?.idx ?? 0) === 0
  if (startPage === 'post-processing' && firstPage) return <Navigate to="/post-processing" replace />
  return <Suspense fallback={null}><HomePage /></Suspense>
}

export default function App() {
  // After a reload (or a server restart) bring the file list back
  useEffect(() => { void rehydrateSession() }, [])
  // Optional accounts (#381): asks once, holds nothing back, and shows nothing when the server has none
  useEffect(() => { void initAccount() }, [])

  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Start />} />
        <Route path="post-processing" element={<PostProcessingPage />} />
        <Route path="batch" element={<Suspense fallback={null}><BatchPage /></Suspense>} />
        <Route path="data-acquisition" element={null} />
        <Route path="system-analysis"  element={<SystemAnalysisPage />} />
        <Route path="audio-preparation" element={<Suspense fallback={null}><AuralizationPage /></Suspense>} />
        <Route path="listening-test" element={<Suspense fallback={null}><JuryPage /></Suspense>} />
        <Route path="account" element={<Suspense fallback={null}><AccountPage /></Suspense>} />
        <Route path="roadmap" element={<Suspense fallback={null}><RoadmapPage /></Suspense>} />
        <Route path="docs" element={<Navigate to="/docs/sobre" replace />} />
        <Route path="docs/:page" element={<Suspense fallback={null}><DocsPage /></Suspense>} />
      </Route>
      {/* Sign-in is optional and has no page of its own: old /login bookmarks and unknown addresses go to the app */}
      <Route path="*" element={<Navigate to="/post-processing" replace />} />
    </Routes>
  )
}
