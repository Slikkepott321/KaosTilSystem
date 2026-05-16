import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ErrorBoundary'
import { resetAppShellCaches } from './lib/recovery'

async function prepareAppShell() {
  if (import.meta.env.DEV) {
    await resetAppShellCaches().catch((error) =>
      console.warn('[KaosTilSystem] Kunne ikke nullstille dev-cache', error),
    )
    return
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      console.info('[KaosTilSystem] Service worker registrert')
      registration?.update().catch((error) =>
        console.warn('[KaosTilSystem] Service worker update feilet', error),
      )
    },
    onRegisterError(error) {
      console.warn('[KaosTilSystem] Service worker kunne ikke registreres', error)
    },
  })
}

window.addEventListener('error', (event) => {
  console.error('[KaosTilSystem] Global feil', event.error ?? event.message)
})

window.addEventListener('unhandledrejection', (event) => {
  console.error('[KaosTilSystem] Uhåndtert promise-feil', event.reason)
})

prepareAppShell()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
