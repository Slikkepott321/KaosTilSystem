import { Component, type ErrorInfo, type ReactNode } from 'react'
import { resetAppShellCaches, safeModeUrl } from './lib/recovery'

interface Props {
  children: ReactNode
}

interface State {
  error?: Error
  details?: string
  isResetting: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { isResetting: false }

  static getDerivedStateFromError(error: Error) {
    return { error, isResetting: false }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[KaosTilSystem] Appen krasjet under rendering', error, info.componentStack)
    this.setState({ details: info.componentStack ?? undefined })
  }

  resetShell = async () => {
    this.setState({ isResetting: true })
    try {
      await resetAppShellCaches()
    } finally {
      window.location.assign(safeModeUrl())
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <main className="min-h-svh bg-[var(--color-bg)] px-5 py-8 text-[var(--color-text)]">
        <section className="mx-auto max-w-xl rounded-lg bg-white p-5 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">
            Recovery mode
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-[var(--color-primary)]">
            KaosTilSystem klarte ikke å starte riktig
          </h1>
          <p className="mt-3 text-sm leading-6 text-[var(--color-muted)]">
            Dette skyldes ofte gammel PWA-cache, uferdig service worker-oppdatering eller en lokal IndexedDB-migrering som krasjet. Du kan trygt nullstille app-skallet uten å slette arkivet ditt.
          </p>
          <div className="mt-4 rounded-lg bg-[var(--color-bg)] p-3 text-sm text-[var(--color-muted)]">
            {this.state.error.message || 'Ukjent oppstartsfeil'}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              onClick={this.resetShell}
              disabled={this.state.isResetting}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {this.state.isResetting ? 'Nullstiller...' : 'Reset app-cache'}
            </button>
            <button
              onClick={() => window.location.assign('/app?safe=1')}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-black/10 bg-white px-4 py-2 text-sm font-semibold text-[var(--color-primary)]"
            >
              Åpne i safe mode
            </button>
          </div>
          {this.state.details && (
            <details className="mt-4 text-xs text-[var(--color-muted)]">
              <summary>Tekniske detaljer</summary>
              <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded bg-[var(--color-bg)] p-3">
                {this.state.details}
              </pre>
            </details>
          )}
        </section>
      </main>
    )
  }
}
