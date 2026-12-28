import { lazy, Suspense } from 'react'
import { ErrorBoundary } from './frame/ErrorBoundary'
import { useStudio } from './studio/studioStore'
import { Shell } from './ui2/Shell'

// D155: `?view=loupe` is the detached loupe / player window — the same bundle, no shell (lazy: the main window never loads it)
const DetachedLoupe = lazy(() => import('./frame/DetachedLoupe'))
// proto05 (D288): the new version, beside today's until it can do the work alone; its button is in the top bar
const StudioShell = lazy(() => import('./studio/StudioShell').then((m) => ({ default: m.StudioShell })))
const view = new URLSearchParams(location.search).get('view')

/** B2 (D159): the new shell (D157) is the only one; the old frame and its Catalogue are gone. */
export default function App() {
  const next = useStudio((s) => s.on)
  return <ErrorBoundary label="loom2">{view === 'loupe' ? <Suspense fallback={null}><DetachedLoupe /></Suspense> : next ? <Suspense fallback={null}><StudioShell /></Suspense> : <Shell />}</ErrorBoundary>
}
