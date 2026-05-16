import {
  Archive,
  BookOpen,
  Camera,
  Check,
  Copy,
  Download,
  EyeOff,
  File as FileIcon,
  FileQuestion,
  FileText,
  Home,
  ImagePlus,
  Import,
  Link2,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  Quote as QuoteIcon,
  RefreshCcw,
  Save,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react'
import MiniSearch from 'minisearch'
import { forwardRef, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, createId, ensureCollection, ensureSettings, ensureSubject, findOrCreateBook } from './lib/db'
import {
  exportAllText,
  exportArchiveJson,
  exportMarkdown,
  exportQuotesJson,
  exportQuotesMarkdown,
  exportQuotesText,
  importArchiveJson,
  quotesToMarkdown,
} from './lib/files'
import { createAnalyzedPageFromFile, findRelatedPages, getArchiveFileType } from './lib/importers'
import {
  collectionForImportKind,
  DEFAULT_SUBJECTS,
  fileTypeLabel,
  suggestSubjectFromText,
  suggestTagsFromText,
  suggestTitleFromText,
} from './lib/importPlanning'
import { createOcrWorker, type OcrProgress, type TesseractWorkerInstance } from './lib/ocr'
import { askArchive } from './lib/archiveSearch'
import { ASK_ARCHIVE_TEST_CASES } from './lib/askTestCases'
import { upsertQuotesForPage } from './lib/quoteExtraction'
import { analyzePageText, suggestFlashcards } from './lib/textAnalysis'
import { formatBytes, getStorageHealth, requestPersistentStorage, type StorageHealth } from './lib/storage'
import { getStartupHealth, isSafeMode, resetAppShellCaches, type StartupHealth } from './lib/recovery'
import type {
  AskAnswer,
  Book,
  BookImportBatch,
  Flashcard,
  ImportKind,
  Page,
  Presentation,
  QuoteItem,
  Settings,
} from './types'

type RouteName =
  | 'landing'
  | 'dashboard'
  | 'scan'
  | 'library'
  | 'detail'
  | 'bookDetail'
  | 'presentationDetail'
  | 'ask'
  | 'quotes'
  | 'flashcards'
  | 'settings'

interface Route {
  name: RouteName
  id?: string
  search: URLSearchParams
}

const navItems = [
  { label: 'Hjem', path: '/app', icon: Home, name: 'dashboard' },
  { label: 'Skann', path: '/app/scan', icon: Camera, name: 'scan' },
  { label: 'Bibliotek', path: '/app/library', icon: Archive, name: 'library' },
  { label: 'Sitater', path: '/app/quotes', icon: QuoteIcon, name: 'quotes' },
  { label: 'Spør', path: '/app/ask', icon: MessageSquareText, name: 'ask' },
  { label: 'Innstillinger', path: '/app/settings', icon: SettingsIcon, name: 'settings' },
] as const

const tagStringToArray = (tags: string) =>
  tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)

const formatDate = (iso?: string) =>
  iso
    ? new Intl.DateTimeFormat('nb-NO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(iso))
    : ''

const isString = (value: string | undefined): value is string => Boolean(value)

function parseRoute(): Route {
  const path = window.location.pathname.replace(/\/$/, '') || '/'
  const search = new URLSearchParams(window.location.search)
  if (path === '/') return { name: 'landing', search }
  if (path === '/app') return { name: 'dashboard', search }
  if (path === '/app/scan') return { name: 'scan', search }
  if (path === '/app/library') return { name: 'library', search }
  if (path.startsWith('/app/books/')) {
    return { name: 'bookDetail', id: decodeURIComponent(path.replace('/app/books/', '')), search }
  }
  if (path.startsWith('/app/presentations/')) {
    return {
      name: 'presentationDetail',
      id: decodeURIComponent(path.replace('/app/presentations/', '')),
      search,
    }
  }
  if (path.startsWith('/app/library/')) {
    return { name: 'detail', id: decodeURIComponent(path.replace('/app/library/', '')), search }
  }
  if (path === '/app/ask') return { name: 'ask', search }
  if (path === '/app/quotes') return { name: 'quotes', search }
  if (path === '/app/flashcards') return { name: 'flashcards', search }
  if (path === '/app/settings') return { name: 'settings', search }
  return { name: 'landing', search }
}

function useRoute() {
  const [route, setRoute] = useState(parseRoute)

  useEffect(() => {
    const update = () => setRoute(parseRoute())
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])

  const navigate = (path: string) => {
    window.history.pushState({}, '', path)
    setRoute(parseRoute())
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return { route, navigate }
}

function useObjectUrl(blob?: Blob) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob])
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [url])

  return url
}

function StartupScreen() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-[var(--color-bg)] px-5">
      <section className="w-full max-w-sm rounded-lg bg-white p-5 text-center shadow-sm">
        <img src="/pwa-192.png" alt="" className="mx-auto size-12 rounded-lg" />
        <h1 className="mt-4 text-xl font-semibold text-[var(--color-primary)]">Starter KaosTilSystem</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
          Sjekker lokal lagring, app-cache og PWA-skall.
        </p>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-[var(--color-bg)]">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[var(--color-accent)]" />
        </div>
      </section>
    </main>
  )
}

function RecoveryBanner({ health }: { health?: StartupHealth }) {
  const [isResetting, setIsResetting] = useState(false)
  const show = isSafeMode() || Boolean(health?.errors.length)
  if (!show) return null

  const reset = async () => {
    setIsResetting(true)
    try {
      await resetAppShellCaches()
    } finally {
      window.location.assign('/app?safe=1')
    }
  }

  return (
    <div className="sticky top-0 z-40 border-b border-amber-200 bg-[#fff7e6] px-4 py-2 text-sm text-amber-950 md:pl-64">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
        <span>
          {isSafeMode()
            ? 'Safe mode er aktiv. App-cache er hoppet over der det er mulig.'
            : 'Startup-sjekk fant et mulig cache- eller lagringsproblem.'}
        </span>
        <button
          onClick={reset}
          disabled={isResetting}
          className="rounded-md bg-white px-3 py-1 font-semibold text-[var(--color-primary)] shadow-sm disabled:opacity-60"
        >
          {isResetting ? 'Nullstiller...' : 'Reset app-cache'}
        </button>
      </div>
    </div>
  )
}

function App() {
  const { route, navigate } = useRoute()
  const pages = useLiveQuery(() => db.pages.orderBy('createdAt').reverse().toArray(), [], [])
  const subjects = useLiveQuery(() => db.subjects.orderBy('name').toArray(), [], [])
  const settings = useLiveQuery(() => db.settings.get('default'), [], undefined)
  const flashcards = useLiveQuery(() => db.flashcards.orderBy('createdAt').reverse().toArray(), [], [])
  const collections = useLiveQuery(() => db.collections.orderBy('name').toArray(), [], [])
  const quotes = useLiveQuery(() => db.quotes.orderBy('createdAt').reverse().toArray(), [], [])
  const books = useLiveQuery(() => db.books.orderBy('title').toArray(), [], [])
  const bookBatches = useLiveQuery(() => db.bookImportBatches.orderBy('createdAt').reverse().toArray(), [], [])
  const presentations = useLiveQuery(() => db.presentations.orderBy('createdAt').reverse().toArray(), [], [])
  const [startupHealth, setStartupHealth] = useState<StartupHealth>()
  const [startupReady, setStartupReady] = useState(false)

  useEffect(() => {
    ensureSettings()
  }, [])

  useEffect(() => {
    let cancelled = false
    async function checkStartup() {
      console.info('[KaosTilSystem] Kjører startup health check')
      const health = await getStartupHealth()
      if (!cancelled) {
        setStartupHealth(health)
        setStartupReady(true)
      }
      if (health.errors.length) console.warn('[KaosTilSystem] Startup health warnings', health.errors)
    }
    checkStartup().catch((error) => {
      console.error('[KaosTilSystem] Startup health check krasjet', error)
      if (!cancelled) setStartupReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const appView = route.name !== 'landing'

  if (!startupReady) return <StartupScreen />

  return (
    <div className="min-h-svh bg-[var(--color-bg)] text-[var(--color-text)]">
      {appView && <RecoveryBanner health={startupHealth} />}
      <div className={appView ? 'min-h-svh pb-24 md:pb-8 md:pl-60' : ''}>
        <div className={appView ? 'mx-auto min-h-svh max-w-5xl' : ''}>
          {route.name === 'landing' && <LandingPage navigate={navigate} />}
          {route.name === 'dashboard' && (
            <Dashboard pages={pages} flashcards={flashcards} navigate={navigate} />
          )}
          {route.name === 'scan' && (
            <ScanPage
              settings={settings}
              subjects={subjects}
              collections={collections}
              books={books}
              navigate={navigate}
            />
          )}
          {route.name === 'library' && (
            <LibraryPage
              pages={pages}
              books={books}
              bookBatches={bookBatches}
              presentations={presentations}
              navigate={navigate}
            />
          )}
          {route.name === 'bookDetail' && route.id && (
            <BookDetail
              id={route.id}
              books={books}
              batches={bookBatches}
              pages={pages}
              quotes={quotes}
              navigate={navigate}
            />
          )}
          {route.name === 'presentationDetail' && route.id && (
            <PresentationDetail
              id={route.id}
              presentations={presentations}
              pages={pages}
              quotes={quotes}
              navigate={navigate}
            />
          )}
          {route.name === 'detail' && route.id && (
            <PageDetail id={route.id} settings={settings} navigate={navigate} />
          )}
          {route.name === 'ask' && (
            <AskPage pages={pages} scopePageId={route.search.get('page') ?? undefined} navigate={navigate} />
          )}
          {route.name === 'quotes' && <QuotesPage quotes={quotes} pages={pages} navigate={navigate} />}
          {route.name === 'flashcards' && (
            <FlashcardsPage pages={pages} flashcards={flashcards} navigate={navigate} />
          )}
          {route.name === 'settings' && <SettingsPage settings={settings} navigate={navigate} />}
        </div>
      </div>

      {appView && <DesktopSidebar active={route.name} navigate={navigate} />}
      {appView && <BottomNav active={route.name} navigate={navigate} />}
    </div>
  )
}

function ShellHeader({
  title,
  eyebrow,
  action,
}: {
  title: string
  eyebrow?: string
  action?: React.ReactNode
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-black/5 bg-[var(--color-bg)]/95 px-4 pb-3 pt-[calc(14px+env(safe-area-inset-top))] backdrop-blur md:static md:px-8 md:pt-8">
      <div className="flex items-end justify-between gap-3">
        <div>
          {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">{eyebrow}</p>}
          <h1 className="text-2xl font-semibold leading-tight text-[var(--color-primary)] md:text-3xl">
            {title}
          </h1>
        </div>
        {action}
      </div>
    </header>
  )
}

function Button({
  children,
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
}) {
  const variants = {
    primary: 'bg-[var(--color-primary)] text-white shadow-sm hover:bg-[#0b2f2f]',
    secondary:
      'border border-black/10 bg-white text-[var(--color-primary)] shadow-sm hover:border-[var(--color-primary)]/30',
    ghost: 'text-[var(--color-primary)] hover:bg-black/5',
    danger: 'border border-red-200 bg-red-50 text-red-800 hover:bg-red-100',
  }
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`min-h-11 w-full rounded-lg border border-black/10 bg-white px-3 text-base outline-none transition placeholder:text-[var(--color-muted)] focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary)]/10 ${props.className ?? ''}`}
    />
  )
}

const TextArea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextArea(props, ref) {
  return (
    <textarea
      ref={ref}
      {...props}
      className={`w-full rounded-lg border border-black/10 bg-white px-3 py-3 text-base outline-none transition placeholder:text-[var(--color-muted)] focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary)]/10 ${props.className ?? ''}`}
    />
  )
  },
)

function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: typeof Archive
  title: string
  body: string
  action?: React.ReactNode
}) {
  return (
    <section className="mx-4 mt-6 rounded-lg border border-dashed border-[var(--color-secondary)] bg-white p-6 text-center md:mx-8">
      <Icon className="mx-auto mb-3 size-9 text-[var(--color-accent)]" />
      <h2 className="text-lg font-semibold text-[var(--color-primary)]">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--color-muted)]">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </section>
  )
}

function LandingPage({ navigate }: { navigate: (path: string) => void }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-5xl flex-col px-5 pb-12 pt-[calc(22px+env(safe-area-inset-top))] md:px-8">
      <nav className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/pwa-192.png" alt="" className="size-10 rounded-lg" />
          <span className="text-lg font-semibold text-[var(--color-primary)]">KaosTilSystem</span>
        </div>
        <Button variant="secondary" onClick={() => navigate('/app')}>
          <Home className="size-4" />
          Åpne app
        </Button>
      </nav>

      <section className="grid flex-1 items-center gap-8 py-10 md:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.1em] text-[var(--color-accent)]">
            Gratis PWA for studenter
          </p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.05] text-[var(--color-primary)] md:text-6xl">
            KaosTilSystem
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-[var(--color-text)]">
            Skann sider fra pensum, kjør OCR lokalt i nettleseren, søk i egne notater og spør arkivet uten betalt AI, innlogging eller backend.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => navigate('/app/scan')} className="text-base">
              <Camera className="size-5" />
              Skann første side
            </Button>
            <Button variant="secondary" onClick={() => navigate('/app/settings')}>
              <Download className="size-5" />
              Installasjonsguide
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-black/10 bg-white p-4 shadow-sm">
          <div className="rounded-lg bg-[var(--color-bg)] p-4">
            <div className="flex items-center gap-3 border-b border-black/10 pb-4">
              <img src="/pwa-192.png" alt="" className="size-12 rounded-lg" />
              <div>
                <p className="font-semibold text-[var(--color-primary)]">Lokalt arkiv</p>
                <p className="text-sm text-[var(--color-muted)]">Ingen API-nøkkel. Ingen sky-database.</p>
              </div>
            </div>
            <div className="mt-4 grid gap-3">
              {[
                ['OCR', 'Tesseract.js kjører på enheten'],
                ['Søk', 'MiniSearch rangerer lagrede sider'],
                ['Backup', 'Eksporter JSON før du rydder nettleserdata'],
              ].map(([title, body]) => (
                <div key={title} className="flex gap-3 rounded-lg bg-white p-3">
                  <Check className="mt-0.5 size-5 text-[var(--color-accent)]" />
                  <div>
                    <p className="font-semibold text-[var(--color-primary)]">{title}</p>
                    <p className="text-sm text-[var(--color-muted)]">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-4">
        {['Åpne URL i Safari', 'Trykk Del', 'Legg til på Hjem-skjerm', 'Åpne som app'].map(
          (step, index) => (
            <div key={step} className="rounded-lg bg-white p-4 shadow-sm">
              <span className="text-sm font-semibold text-[var(--color-accent)]">0{index + 1}</span>
              <p className="mt-2 font-semibold text-[var(--color-primary)]">{step}</p>
            </div>
          ),
        )}
      </section>
    </main>
  )
}

function Dashboard({
  pages,
  flashcards,
  navigate,
}: {
  pages: Page[]
  flashcards: Flashcard[]
  navigate: (path: string) => void
}) {
  const completed = pages.filter((page) => page.ocrStatus === 'done' || page.ocrStatus === 'manual').length
  const words = pages.reduce((sum, page) => sum + (page.wordCount || 0), 0)
  const latest = pages.slice(0, 3)

  return (
    <>
      <ShellHeader
        eyebrow="Lokalt studiearkiv"
        title="Hjem"
        action={
          <Button onClick={() => navigate('/app/scan')}>
            <Camera className="size-4" />
            Skann
          </Button>
        }
      />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Lagrede sider" value={pages.length} />
          <StatCard label="OCR ferdig" value={completed} />
          <StatCard label="Søkbare ord" value={words.toLocaleString('nb-NO')} />
        </section>

        <section className="grid gap-3 md:grid-cols-3">
          <QuickAction
            icon={ImagePlus}
            title="Skann pensum"
            body="Ta bilde eller last opp fra bildebiblioteket."
            onClick={() => navigate('/app/scan')}
          />
          <QuickAction
            icon={MessageSquareText}
            title="Spør arkivet"
            body="Få et kildebasert svar fra lagret OCR-tekst."
            onClick={() => navigate('/app/ask')}
          />
          <QuickAction
            icon={FileQuestion}
            title="Flashcards"
            body={`${flashcards.length} lokale kort klare for repetisjon.`}
            onClick={() => navigate('/app/flashcards')}
          />
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Siste sider</h2>
              <p className="text-sm text-[var(--color-muted)]">Alt ligger i IndexedDB på denne enheten.</p>
            </div>
            <Button variant="ghost" onClick={() => navigate('/app/library')}>
              Se alle
            </Button>
          </div>
          <div className="mt-4 grid gap-3">
            {latest.length ? (
              latest.map((page) => <PageCard key={page.id} page={page} navigate={navigate} compact />)
            ) : (
              <p className="rounded-lg bg-[var(--color-bg)] p-4 text-sm text-[var(--color-muted)]">
                Start med å skanne en side fra pensum.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-[var(--color-secondary)] bg-[#fffaf2] p-4">
          <h2 className="font-semibold text-[var(--color-primary)]">Husk backup</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
            Siden appen er gratis og lokal, kan Safari-nettsteddata slette arkivet. Eksporter JSON jevnlig fra Innstillinger.
          </p>
        </section>
      </main>
    </>
  )
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg bg-white p-4 shadow-sm">
      <p className="text-sm text-[var(--color-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-[var(--color-primary)]">{value}</p>
    </div>
  )
}

function QuickAction({
  icon: Icon,
  title,
  body,
  onClick,
}: {
  icon: typeof Camera
  title: string
  body: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-lg bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <Icon className="size-7 text-[var(--color-accent)]" />
      <h2 className="mt-3 font-semibold text-[var(--color-primary)]">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">{body}</p>
    </button>
  )
}

function ScanPage({
  settings,
  subjects,
  collections,
  books,
  navigate,
}: {
  settings?: Settings
  subjects?: { name: string }[]
  collections?: { name: string }[]
  books?: Book[]
  navigate: (path: string) => void
}) {
  type FileStatus = 'venter' | 'analyserer' | 'ocr' | 'ferdig' | 'feil'
  const [files, setFiles] = useState<File[]>([])
  const firstFile = files[0]
  const preview = useObjectUrl(firstFile?.type.startsWith('image/') ? firstFile : undefined)
  const [importKind, setImportKind] = useState<ImportKind>('book-pages')
  const [existingBookId, setExistingBookId] = useState('')
  const [subject, setSubject] = useState('')
  const [bookTitle, setBookTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [edition, setEdition] = useState('')
  const [year, setYear] = useState('')
  const [chapter, setChapter] = useState('')
  const [collection, setCollection] = useState('')
  const [pageNumber, setPageNumber] = useState('')
  const [startPage, setStartPage] = useState('')
  const [week, setWeek] = useState('')
  const [tags, setTags] = useState('')
  const [note, setNote] = useState('')
  const [fileStates, setFileStates] = useState<Record<string, { status: FileStatus; progress: number; message?: string }>>({})
  const [progress, setProgress] = useState<OcrProgress>({ status: 'venter', progress: 0 })
  const [processingPageId, setProcessingPageId] = useState<string>()
  const [message, setMessage] = useState('')
  const workerRef = useRef<TesseractWorkerInstance | null>(null)
  const cancelImportRef = useRef(false)

  const fileKey = (file: File) => `${file.name}-${file.size}-${file.lastModified}`
  const effectiveTitle =
    importKind === 'book-pages' && existingBookId
      ? books?.find((book) => book.id === existingBookId)?.title ?? bookTitle
      : bookTitle
  const canImport = Boolean(importKind && subject.trim() && effectiveTitle.trim() && files.length)

  const updateFileState = (file: File, patch: Partial<{ status: FileStatus; progress: number; message?: string }>) => {
    const key = fileKey(file)
    setFileStates((current) => {
      const previous = current[key] ?? { status: 'venter' as FileStatus, progress: 0 }
      return {
        ...current,
        [key]: { ...previous, ...patch },
      }
    })
  }

  const addFiles = (incoming: File[]) => {
    if (!incoming.length) return
    setFiles((current) => {
      const seen = new Set(current.map(fileKey))
      const next = [...current]
      for (const file of incoming) {
        if (!seen.has(fileKey(file))) next.push(file)
      }
      return next
    })
    setFileStates((current) => {
      const next = { ...current }
      for (const file of incoming) {
        next[fileKey(file)] ??= { status: 'venter', progress: 0 }
      }
      return next
    })

    const first = incoming[0]
    if (!bookTitle.trim()) setBookTitle(suggestTitleFromText('', first.name, importKind))
    if (!subject.trim()) setSubject(suggestSubjectFromText('', incoming.map((file) => file.name).join(' ')))
    if (!tags.trim()) setTags(suggestTagsFromText('', incoming.map((file) => file.name).join(' ')).join(', '))
    if (!collection.trim()) setCollection(collectionForImportKind(importKind))
  }

  const removeFile = (file: File) => {
    setFiles((current) => current.filter((candidate) => fileKey(candidate) !== fileKey(file)))
    setFileStates((current) => {
      const next = { ...current }
      delete next[fileKey(file)]
      return next
    })
  }

  const recognize = async (image: Blob, language: string) => {
    const worker = await createOcrWorker(language, setProgress)
    workerRef.current = worker
    try {
      return await worker.recognize(image)
    } finally {
      await worker.terminate().catch(() => undefined)
      workerRef.current = null
    }
  }

  const runOcr = async (pageId: string, image: Blob) => {
    const language = settings?.ocrLanguage || 'nor+eng'
    await db.pages.update(pageId, { ocrStatus: 'processing', updatedAt: new Date().toISOString() })
    setProgress({ status: 'starter OCR', progress: 1 })

    try {
      let result
      try {
        result = await recognize(image, language)
      } catch (error) {
        if (language !== 'eng') {
          setProgress({ status: 'språkpakke feilet, prøver engelsk', progress: 5 })
          result = await recognize(image, 'eng')
        } else {
          throw error
        }
	      }

	      const analysis = analyzePageText(result.data.text)
	      const existing = await db.pages.get(pageId)
	      const pagePatch: Partial<Page> = {
	        rawText: result.data.text,
	        cleanedText: analysis.cleanedText,
	        headings: analysis.headings,
	        keyTerms: analysis.keyTerms,
	        summary: analysis.summary,
        wordCount: analysis.wordCount,
        autoTitle: analysis.autoTitle,
        pageNumber: existing?.pageNumber ?? analysis.pageNumber,
	        ocrConfidence: result.data.confidence,
	        ocrStatus: 'done',
	        updatedAt: new Date().toISOString(),
	      }
	      await db.pages.update(pageId, pagePatch)
      await db.bookPages.where('itemId').equals(pageId).modify({
        ocrText: analysis.cleanedText,
        summary: analysis.summary,
      })
      await db.presentationSlides.where('itemId').equals(pageId).modify({
        ocrText: analysis.cleanedText,
        summary: analysis.summary,
      })
	      if (existing) {
	        const allPages = await db.pages.toArray()
	        await upsertQuotesForPage({ ...existing, ...pagePatch } as Page, allPages)
	      }
	      await refreshRelations()
	      setProgress({ status: 'ferdig', progress: 100 })
	      setMessage('Siden er lagret, OCR-kjørt, søkbar og sitater er foreslått.')
    } catch (error) {
      await db.pages.update(pageId, {
        ocrStatus: 'failed',
        updatedAt: new Date().toISOString(),
      })
      setMessage(error instanceof Error ? error.message : 'OCR feilet. Du kan prøve igjen fra siden.')
    }
  }

  const handleSave = async () => {
    if (!importKind) {
      setMessage('Velg importtype først.')
      return
    }
    if (!subject.trim() || !effectiveTitle.trim()) {
      setMessage('Fyll ut både Emne og tittel før du importerer. Det gjør biblioteket ryddig fra start.')
      return
    }
    if (!files.length) {
      setMessage('Velg minst én fil først.')
      return
    }

    const importedIds: string[] = []
    cancelImportRef.current = false
    setMessage(`Importerer ${files.length} ${files.length === 1 ? 'fil' : 'filer'} lokalt...`)
    const subjectRecord = await ensureSubject(subject)
    const subjectName = subjectRecord?.name ?? subject.trim()
    const now = new Date().toISOString()
    let activeBook: Book | undefined
    let activeBatchId: string | undefined
    let activePresentation: Presentation | undefined

    if (importKind === 'book-pages') {
      activeBook = existingBookId ? await db.books.get(existingBookId) : undefined
      if (!activeBook) {
        activeBook = await findOrCreateBook({
          title: bookTitle || effectiveTitle,
          author,
          edition,
          year,
          subjectId: subjectRecord?.id,
          subjectName,
        })
      }
      activeBatchId = createId('batch')
      await db.bookImportBatches.add({
        id: activeBatchId,
        bookId: activeBook.id,
        chapter: chapter.trim(),
        title: chapter.trim() || `Import ${formatDate(now)}`,
        createdAt: now,
        pageCount: files.length,
        note: note.trim(),
      })
    }

    if (importKind === 'presentation') {
      const sourceTypes = [...new Set(files.map((file) => getArchiveFileType(file)))]
      activePresentation = {
        id: createId('presentation'),
        title: effectiveTitle.trim(),
        subjectId: subjectRecord?.id,
        subjectName,
        sourceType: sourceTypes.length === 1 ? sourceTypes[0] : 'mixed',
        createdAt: now,
        updatedAt: now,
        slideCount: files.length,
        summary: '',
        week: week.trim(),
      }
      await db.presentations.add(activePresentation)
    }
    await ensureCollection(collection.trim() || collectionForImportKind(importKind))

    for (const [index, selectedFile] of files.entries()) {
      if (cancelImportRef.current) break
      try {
        if (/\.pptx$/i.test(selectedFile.name)) {
          updateFileState(selectedFile, {
            status: 'feil',
            progress: 100,
            message: 'PPTX støttes ikke lokalt ennå. Eksporter til PDF eller PNG først.',
          })
          continue
        }
        updateFileState(selectedFile, { status: 'analyserer', progress: 15, message: 'Leser fil lokalt' })
        const perFileTitle =
          importKind === 'file' && files.length > 1
            ? suggestTitleFromText('', selectedFile.name, 'file')
            : effectiveTitle.trim()
        const calculatedPageNumber =
          importKind === 'book-pages' && startPage
            ? Number(startPage) + index
            : pageNumber
              ? Number(pageNumber)
              : undefined
        const page = await createAnalyzedPageFromFile(selectedFile, {
          subject: subjectName,
          bookTitle: importKind === 'book-pages' && activeBook ? activeBook.title : perFileTitle,
          chapter,
          collection: collection.trim() || collectionForImportKind(importKind),
          pageNumber: calculatedPageNumber,
          tags: tagStringToArray(tags),
          note,
          importKind,
          bookId: activeBook?.id,
          bookBatchId: activeBatchId,
          presentationId: activePresentation?.id,
          pageOrder: index + 1,
          sourceGroupTitle: activeBook?.title ?? activePresentation?.title,
        })
        await db.pages.add(page)
        importedIds.push(page.id)
        await ensureSubject(page.subject)
        await ensureCollection(page.collection)

        if (importKind === 'book-pages' && activeBook && activeBatchId) {
          await db.bookPages.add({
            id: createId('bookpage'),
            bookId: activeBook.id,
            batchId: activeBatchId,
            imageId: page.id,
            itemId: page.id,
            pageNumber: page.pageNumber,
            pageOrder: index + 1,
            chapter: chapter.trim(),
            ocrText: page.cleanedText,
            summary: page.summary,
            createdAt: page.createdAt,
          })
        }

        if (importKind === 'presentation' && activePresentation) {
          await db.presentationSlides.add({
            id: createId('slide'),
            presentationId: activePresentation.id,
            itemId: page.id,
            slideNumber: index + 1,
            ocrText: page.cleanedText,
            summary: page.summary,
          })
        }

	        if (page.fileType === 'image') {
          updateFileState(selectedFile, { status: 'ocr', progress: 35, message: 'OCR kjører lokalt' })
	          setProcessingPageId(page.id)
	          await runOcr(page.id, selectedFile)
	        } else {
	          await upsertQuotesForPage(page, await db.pages.toArray())
	        }
        updateFileState(selectedFile, { status: 'ferdig', progress: 100, message: 'Ferdig' })
	      } catch (error) {
        updateFileState(selectedFile, {
          status: 'feil',
          progress: 100,
          message: error instanceof Error ? error.message : 'Import feilet',
        })
        setMessage(
          error instanceof Error
            ? `Kunne ikke importere ${selectedFile.name}: ${error.message}`
            : `Kunne ikke importere ${selectedFile.name}.`,
        )
      }
    }

    if (activePresentation) {
      const importedPages = (await db.pages.bulkGet(importedIds)).filter(Boolean) as Page[]
      await db.presentations.update(activePresentation.id, {
        summary: importedPages.map((page) => page.summary).filter(Boolean).slice(0, 3).join(' '),
        slideCount: importedPages.length,
        updatedAt: new Date().toISOString(),
      })
    }

    await refreshRelations()
    setProcessingPageId(undefined)
    setProgress({ status: 'ferdig', progress: 100 })
    setMessage('Import ferdig. Alt er lagret lokalt i IndexedDB.')
    if (importKind === 'book-pages' && activeBook) setTimeout(() => navigate(`/app/books/${activeBook.id}`), 600)
    else if (importKind === 'presentation' && activePresentation) {
      setTimeout(() => navigate(`/app/presentations/${activePresentation.id}`), 600)
    } else if (importedIds[0]) setTimeout(() => navigate(`/app/library/${importedIds[0]}`), 600)
  }

  const refreshRelations = async () => {
    const allPages = await db.pages.toArray()
    await Promise.all(
      allPages.map((page) =>
        db.pages.update(page.id, {
          relatedPageIds: findRelatedPages(page, allPages),
          updatedAt: new Date().toISOString(),
        }),
      ),
    )
  }

  const cancelOcr = async () => {
    cancelImportRef.current = true
    if (!processingPageId) return
    await workerRef.current?.terminate().catch(() => undefined)
    workerRef.current = null
    await db.pages.update(processingPageId, {
      ocrStatus: 'failed',
      updatedAt: new Date().toISOString(),
    })
    setProcessingPageId(undefined)
    setProgress({ status: 'avbrutt', progress: 0 })
    setMessage('OCR ble avbrutt. Siden ligger i biblioteket og kan kjøres på nytt.')
  }

  return (
    <>
      <ShellHeader title="Importer" eyebrow="Velg type · Legg inn struktur · Importer mange filer" />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="grid gap-3 md:grid-cols-3">
          {([
            ['book-pages', BookOpen, 'Bilder av sider fra bok', 'Flere bilder samles som sider inni én bok.'],
            ['presentation', FileText, 'Presentasjon / undervisningsmateriell', 'PDF-presentasjoner og slidebilder samles som én presentasjon.'],
            ['file', FileIcon, 'Annen fil', 'TXT, Markdown, notater, screenshots og enkeltstående PDF-er.'],
          ] as const).map(([kind, Icon, title, body]) => (
            <button
              key={kind}
              onClick={() => {
                setImportKind(kind)
                setCollection(collectionForImportKind(kind))
                if (!bookTitle.trim()) setBookTitle(suggestTitleFromText('', files[0]?.name, kind))
              }}
              className={`rounded-lg border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                importKind === kind
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                  : 'border-black/5 bg-white text-[var(--color-text)]'
              }`}
            >
              <Icon className={`size-7 ${importKind === kind ? 'text-white' : 'text-[var(--color-accent)]'}`} />
              <h2 className="mt-3 font-semibold">{title}</h2>
              <p className={`mt-1 text-sm leading-6 ${importKind === kind ? 'text-white/80' : 'text-[var(--color-muted)]'}`}>
                {body}
              </p>
            </button>
          ))}
        </section>

        <section className="grid gap-5 md:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-lg bg-white p-4 shadow-sm">
            <div className="mb-4">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">Filer</p>
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Dra inn mange filer</h2>
            </div>
            <label
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                addFiles(Array.from(event.dataTransfer.files))
              }}
              className="flex min-h-64 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[var(--color-secondary)] bg-[var(--color-bg)] p-5 text-center transition hover:border-[var(--color-primary)]/40"
            >
            {preview ? (
              <img src={preview} alt="Valgt pensumside" className="max-h-80 rounded-lg object-contain" />
            ) : firstFile ? (
              <>
                {getArchiveFileType(firstFile) === 'pdf' ? (
                  <FileText className="size-12 text-[var(--color-accent)]" />
                ) : (
                  <FileIcon className="size-12 text-[var(--color-accent)]" />
                )}
                <span className="mt-3 text-lg font-semibold text-[var(--color-primary)]">
                  {files.length === 1 ? firstFile.name : `${files.length} filer valgt`}
                </span>
                <span className="mt-2 text-sm text-[var(--color-muted)]">
                  PDF og tekst blir analysert direkte. PPTX bør eksporteres til PDF/PNG først.
                </span>
              </>
            ) : (
              <>
                <Camera className="size-12 text-[var(--color-accent)]" />
                <span className="mt-3 text-lg font-semibold text-[var(--color-primary)]">
                  Ta bilde eller importer filer
                </span>
                <span className="mt-2 text-sm text-[var(--color-muted)]">
                  Bilder, PDF, TXT og Markdown lagres lokalt i nettleseren.
                </span>
              </>
            )}
            <input
              type="file"
              accept="image/*,application/pdf,text/plain,.txt,.md,.markdown,.pptx"
              capture="environment"
              multiple
              className="sr-only"
              onChange={(event) => addFiles(Array.from(event.target.files ?? []))}
            />
          </label>
          {files.length > 0 && (
            <div className="mt-3 grid max-h-80 gap-2 overflow-auto pr-1">
              {files.map((item) => {
                const state = fileStates[fileKey(item)] ?? { status: 'venter', progress: 0 }
                return (
                <div key={`${item.name}-${item.size}`} className="rounded-lg bg-[var(--color-bg)] px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate font-semibold text-[var(--color-primary)]">{item.name}</span>
                    <button
                      type="button"
                      onClick={() => removeFile(item)}
                      disabled={state.status === 'analyserer' || state.status === 'ocr'}
                      className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-[var(--color-muted)] hover:bg-white disabled:opacity-40"
                    >
                      Fjern
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3 text-xs text-[var(--color-muted)]">
                    <span>{fileTypeLabel(getArchiveFileType(item))} · {state.message ?? state.status}</span>
                    <span>{state.progress}%</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-black/10">
                    <div className="h-1.5 rounded-full bg-[var(--color-accent)]" style={{ width: `${state.progress}%` }} />
                  </div>
                </div>
                )
              })}
            </div>
          )}

          {processingPageId && (
            <div className="mt-4 rounded-lg bg-[var(--color-bg)] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-[var(--color-primary)]">{progress.status}</span>
                <span>{progress.progress}%</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-black/10">
                <div
                  className="h-2 rounded-full bg-[var(--color-accent)] transition-all"
                  style={{ width: `${Math.max(2, progress.progress)}%` }}
                />
              </div>
              <Button variant="ghost" className="mt-3" onClick={cancelOcr}>
                Avbryt OCR
              </Button>
            </div>
          )}
          </div>

          <div className="rounded-lg bg-white p-4 shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">Struktur</p>
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">
            {importKind === 'book-pages' ? 'Bok og sider' : importKind === 'presentation' ? 'Presentasjon' : 'Andre filer'}
          </h2>
          <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
            Emne og tittel er obligatorisk. Appen foreslår automatisk fra filnavn og innhold, men du kan overstyre.
          </p>
          <div className="mt-4 grid gap-3">
            <label>
              <span className="field-label">Emne *</span>
              <TextInput
                value={subject}
                list="subject-suggestions"
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Pedagogikk, Didaktikk, Musikk..."
                aria-required="true"
              />
              <datalist id="subject-suggestions">
                {DEFAULT_SUBJECTS.map((item) => (
                  <option key={item} value={item} />
                ))}
                {subjects?.map((item) => (
                  <option key={item.name} value={item.name} />
                ))}
              </datalist>
            </label>
            {importKind === 'book-pages' && books && books.length > 0 && (
              <label>
                <span className="field-label">Eksisterende bok</span>
                <select
                  value={existingBookId}
                  onChange={(event) => {
                    const value = event.target.value
                    setExistingBookId(value)
                    const selected = books.find((book) => book.id === value)
                    if (selected) {
                      setBookTitle(selected.title)
                      setAuthor(selected.author)
                      setSubject(selected.subjectName)
                    }
                  }}
                  className="min-h-11 w-full rounded-lg border border-black/10 bg-white px-3 text-base outline-none focus:border-[var(--color-primary)]"
                >
                  <option value="">Opprett ny bok</option>
                  {books.map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.title}{book.author ? ` - ${book.author}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span className="field-label">{importKind === 'book-pages' ? 'Boktittel *' : 'Overskrift/tittel *'}</span>
              <TextInput
                value={bookTitle}
                onChange={(event) => setBookTitle(event.target.value)}
                placeholder={importKind === 'book-pages' ? 'Barns utvikling, lek og læring' : 'Lek som sosial læring'}
                aria-required="true"
              />
            </label>
            {importKind === 'book-pages' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="field-label">Forfatter</span>
                  <TextInput value={author} onChange={(event) => setAuthor(event.target.value)} />
                </label>
                <label>
                  <span className="field-label">Utgave</span>
                  <TextInput value={edition} onChange={(event) => setEdition(event.target.value)} />
                </label>
                <label>
                  <span className="field-label">År</span>
                  <TextInput value={year} onChange={(event) => setYear(event.target.value.replace(/[^\d]/g, '').slice(0, 4))} />
                </label>
              </div>
            )}
            {importKind === 'presentation' && (
              <label>
                <span className="field-label">Forelesning/uke</span>
                <TextInput value={week} onChange={(event) => setWeek(event.target.value)} placeholder="Uke 5, seminar 2..." />
              </label>
            )}
            <label>
              <span className="field-label">Samling</span>
              <TextInput
                value={collection}
                list="collection-suggestions"
                onChange={(event) => setCollection(event.target.value)}
                placeholder="Eksamen, bachelor, uke 4..."
              />
              <datalist id="collection-suggestions">
                {collections?.map((item) => (
                  <option key={item.name} value={item.name} />
                ))}
              </datalist>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="field-label">Kapittel</span>
                <TextInput value={chapter} onChange={(event) => setChapter(event.target.value)} />
              </label>
              <label>
                <span className="field-label">{importKind === 'book-pages' ? 'Startside' : 'Sidetall'}</span>
                <TextInput
                  inputMode="numeric"
                  value={importKind === 'book-pages' ? startPage : pageNumber}
                  onChange={(event) =>
                    importKind === 'book-pages'
                      ? setStartPage(event.target.value.replace(/\D/g, ''))
                      : setPageNumber(event.target.value.replace(/\D/g, ''))
                  }
                />
              </label>
            </div>
            <label>
              <span className="field-label">Tags</span>
              <TextInput
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="lek, utvikling, eksamen"
              />
            </label>
            <label>
              <span className="field-label">Kort notat</span>
              <TextArea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <Button onClick={handleSave} disabled={Boolean(processingPageId) || !canImport}>
              {processingPageId ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              Importer {files.length ? `${files.length} lokalt` : 'lokalt'}
            </Button>
            <Button
              variant="ghost"
              disabled={!processingPageId && files.every((file) => fileStates[fileKey(file)]?.status !== 'analyserer')}
              onClick={cancelOcr}
            >
              Avbryt
            </Button>
            <Button variant="secondary" onClick={() => navigate('/app/library')}>
              <Archive className="size-4" />
              Bibliotek
            </Button>
          </div>
          {message && <p className="mt-4 rounded-lg bg-[var(--color-bg)] p-3 text-sm text-[var(--color-muted)]">{message}</p>}
          </div>
        </section>
      </main>
    </>
  )
}

function LibraryPage({
  pages,
  books: bookRecords,
  bookBatches,
  presentations,
  navigate,
}: {
  pages: Page[]
  books: Book[]
  bookBatches: BookImportBatch[]
  presentations: Presentation[]
  navigate: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const [subject, setSubject] = useState('alle')
  const [book, setBook] = useState('alle')
  const [collection, setCollection] = useState('alle')
  const [fileType, setFileType] = useState('alle')
  const [tag, setTag] = useState('alle')
  const [sort, setSort] = useState<'date' | 'page'>('date')
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
  const [collapsedSubjects, setCollapsedSubjects] = useState<Set<string>>(new Set())

  const subjects = [
    ...new Set([
      ...pages.map((page) => page.subject).filter(Boolean),
      ...bookRecords.map((item) => item.subjectName).filter(Boolean),
      ...presentations.map((item) => item.subjectName).filter(Boolean),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'nb'))
  const books = [...new Set([...bookRecords.map((item) => item.title), ...pages.map((page) => page.bookTitle)].filter(Boolean))]
  const collections = [...new Set(pages.map((page) => page.collection).filter(Boolean))]
  const tags = [...new Set(pages.flatMap((page) => page.tags))]

	  const filtered = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return pages
      .filter((page) => subject === 'alle' || page.subject === subject)
      .filter((page) => book === 'alle' || page.bookTitle === book)
      .filter((page) => collection === 'alle' || page.collection === collection)
      .filter((page) => fileType === 'alle' || page.fileType === fileType)
      .filter((page) => tag === 'alle' || page.tags.includes(tag))
      .filter((page) => {
        if (!terms.length) return true
        const haystack = [
          page.subject,
          page.bookTitle,
          page.chapter,
          page.collection,
          page.fileName,
          page.fileType,
          page.note,
          page.summary,
          page.cleanedText,
          page.tags.join(' '),
          page.keyTerms.join(' '),
        ]
          .join(' ')
          .toLowerCase()
        return terms.every((term) => haystack.includes(term))
      })
      .sort((a, b) => {
        if (sort === 'page') return (a.pageNumber ?? 99999) - (b.pageNumber ?? 99999)
        return b.createdAt.localeCompare(a.createdAt)
      })
	  }, [book, collection, fileType, pages, query, sort, subject, tag])

  const grouped = useMemo(() => {
    const groups = new Map<
      string,
      {
        pages: Page[]
        books: Array<{ book: Book; pages: Page[]; batches: BookImportBatch[] }>
        presentations: Array<{ presentation: Presentation; pages: Page[] }>
        files: Page[]
      }
    >()

    for (const page of filtered) {
      const key = page.subject || 'Uten emne'
      const group = groups.get(key) ?? { pages: [], books: [], presentations: [], files: [] }
      group.pages.push(page)
      groups.set(key, group)
    }

    for (const [groupName, group] of groups.entries()) {
      const pagesByBook = new Map<string, Page[]>()
      const pagesByPresentation = new Map<string, Page[]>()
      for (const page of group.pages) {
        if (page.bookId) pagesByBook.set(page.bookId, [...(pagesByBook.get(page.bookId) ?? []), page])
        else if (page.presentationId) {
          pagesByPresentation.set(page.presentationId, [...(pagesByPresentation.get(page.presentationId) ?? []), page])
        } else group.files.push(page)
      }

      group.books = [...pagesByBook.entries()]
        .map(([bookId, bookPages]) => ({
          book: bookRecords.find((candidate) => candidate.id === bookId) ?? {
            id: bookId,
            title: bookPages[0]?.bookTitle || 'Ukjent bok',
            author: '',
            subjectName: groupName,
            createdAt: bookPages[0]?.createdAt ?? '',
            updatedAt: bookPages[0]?.updatedAt ?? '',
          },
          pages: bookPages,
          batches: bookBatches.filter((batch) => batch.bookId === bookId),
        }))
        .sort((a, b) => a.book.title.localeCompare(b.book.title, 'nb'))

      group.presentations = [...pagesByPresentation.entries()]
        .map(([presentationId, presentationPages]) => ({
          presentation: presentations.find((candidate) => candidate.id === presentationId) ?? {
            id: presentationId,
            title: presentationPages[0]?.bookTitle || 'Ukjent presentasjon',
            subjectName: groupName,
            sourceType: 'mixed',
            createdAt: presentationPages[0]?.createdAt ?? '',
            updatedAt: presentationPages[0]?.updatedAt ?? '',
            slideCount: presentationPages.length,
            summary: presentationPages[0]?.summary ?? '',
          },
          pages: presentationPages,
        }))
        .sort((a, b) => a.presentation.title.localeCompare(b.presentation.title, 'nb'))

      if (!group.books.length && !group.presentations.length && !group.files.length) groups.delete(groupName)
    }

    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'nb'))
  }, [bookBatches, bookRecords, filtered, presentations])

  const toggleGroup = (name: string) => {
    setCollapsedSubjects((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

	  return (
    <>
      <ShellHeader
        title="Bibliotek"
        eyebrow={`${filtered.length} av ${pages.length} sider`}
        action={
          <Button onClick={() => navigate('/app/scan')}>
            <Plus className="size-4" />
            Ny side
          </Button>
        }
      />
	      <main className="px-4 py-5 md:px-8">
	        <section className="sticky top-[76px] z-10 rounded-lg border border-black/5 bg-white/92 p-4 shadow-sm backdrop-blur md:top-3">
	          <label className="relative block">
	            <Search className="pointer-events-none absolute left-3 top-3 size-5 text-[var(--color-muted)]" />
            <TextInput
              className="pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
	              placeholder="Søk i tekst, overskrift, emne, tags..."
	            />
	          </label>
	          <div className="mt-3 grid gap-2 sm:grid-cols-6">
	            <Select value={subject} onChange={setSubject} options={['alle', ...subjects]} label="Emne" />
	            <Select value={book} onChange={setBook} options={['alle', ...books]} label="Overskrift" />
	            <Select value={collection} onChange={setCollection} options={['alle', ...collections]} label="Samling" />
            <Select
              value={fileType}
              onChange={setFileType}
              options={['alle', 'image', 'pdf', 'text']}
              label="Type"
              labels={{ image: 'Bilde', pdf: 'PDF', text: 'Tekst' }}
	            />
	            <Select value={tag} onChange={setTag} options={['alle', ...tags]} label="Tag" />
	            <Select value={sort} onChange={(value) => setSort(value as 'date' | 'page')} options={['date', 'page']} label="Sorter" labels={{ date: 'Dato', page: 'Sidetall' }} />
	          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-[var(--color-muted)]">
              {grouped.length} emner · {filtered.length} underliggende sider/filer
            </p>
            <div className="flex rounded-lg bg-[var(--color-bg)] p-1">
              {(['list', 'grid'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={`rounded-md px-3 py-1.5 text-sm font-semibold transition ${
                    viewMode === mode ? 'bg-white text-[var(--color-primary)] shadow-sm' : 'text-[var(--color-muted)]'
                  }`}
                >
                  {mode === 'list' ? 'Liste' : 'Grid'}
                </button>
              ))}
            </div>
          </div>
	        </section>

	        <section className="mt-5 grid gap-4">
	          {grouped.length ? (
            grouped.map(([groupName, group]) => {
              const isCollapsed = collapsedSubjects.has(groupName)
              const itemCount = group.books.length + group.presentations.length + group.files.length
              return (
                <section key={groupName} className="overflow-hidden rounded-lg bg-white shadow-sm">
                  <button
                    onClick={() => toggleGroup(groupName)}
                    className="flex w-full items-center justify-between gap-3 border-b border-black/5 px-4 py-3 text-left transition hover:bg-[var(--color-bg)]"
                  >
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--color-primary)]">{groupName}</h2>
                      <p className="text-sm text-[var(--color-muted)]">
                        {itemCount} hovedelementer · {group.pages.length} sider/filer
                      </p>
                    </div>
                    <span className="text-xl text-[var(--color-muted)]">{isCollapsed ? '›' : '⌄'}</span>
                  </button>
                  {!isCollapsed && (
                    <div className="grid gap-4 p-3">
                      {group.books.length > 0 && (
                        <LibraryShelf title="Bøker" count={group.books.length}>
                          {group.books.map(({ book: item, pages: bookPages, batches }) => (
                            <BookShelfCard
                              key={item.id}
                              book={item}
                              pages={bookPages}
                              batches={batches}
                              navigate={navigate}
                            />
                          ))}
                        </LibraryShelf>
                      )}

                      {group.presentations.length > 0 && (
                        <LibraryShelf title="Presentasjoner" count={group.presentations.length}>
                          {group.presentations.map(({ presentation, pages: presentationPages }) => (
                            <PresentationShelfCard
                              key={presentation.id}
                              presentation={presentation}
                              pages={presentationPages}
                              navigate={navigate}
                            />
                          ))}
                        </LibraryShelf>
                      )}

                      {group.files.length > 0 && (
                        <LibraryShelf title="Andre filer" count={group.files.length}>
                          <div className={`grid gap-3 ${viewMode === 'grid' ? 'md:grid-cols-2' : ''}`}>
                            {group.files.map((page) => (
                              <PageCard key={page.id} page={page} navigate={navigate} viewMode={viewMode} />
                            ))}
                          </div>
                        </LibraryShelf>
                      )}
                    </div>
                  )}
                </section>
              )
            })
	          ) : (
	            <EmptyState
	              icon={Archive}
	              title="Ingen sider funnet"
              body="Prøv et annet søkeord eller legg til flere sider fra pensum."
              action={
                <Button onClick={() => navigate('/app/scan')}>
                  <Camera className="size-4" />
                  Skann side
                </Button>
              }
            />
          )}
        </section>
      </main>
    </>
  )
}

function LibraryShelf({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: React.ReactNode
}) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">{title}</h3>
        <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--color-primary)]">
          {count}
        </span>
      </div>
      <div className="grid gap-3">{children}</div>
    </section>
  )
}

function BookShelfCard({
  book,
  pages,
  batches,
  navigate,
}: {
  book: Book
  pages: Page[]
  batches: BookImportBatch[]
  navigate: (path: string) => void
}) {
  const sortedPages = [...pages].sort((a, b) => (a.pageNumber ?? a.pageOrder ?? 9999) - (b.pageNumber ?? b.pageOrder ?? 9999))
  const firstImage = sortedPages.find((page) => page.thumbnailBlob || page.imageBlob)
  const imageUrl = useObjectUrl(firstImage?.thumbnailBlob ?? firstImage?.imageBlob)
  const chapters = [...new Set(sortedPages.map((page) => page.chapter).filter(Boolean))]

  return (
    <button
      onClick={() => navigate(`/app/books/${book.id}`)}
      className="grid gap-3 rounded-lg border border-black/5 bg-[var(--color-bg)] p-3 text-left transition hover:-translate-y-0.5 hover:bg-[var(--color-secondary)]/30 md:grid-cols-[92px_1fr]"
    >
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-white">
        {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" /> : <BookOpen className="size-8 text-[var(--color-accent)]" />}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-[var(--color-primary)]">{book.title}</p>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              {[book.author, book.year, book.edition].filter(Boolean).join(' · ') || book.subjectName}
            </p>
          </div>
          <span className="rounded bg-white px-2 py-1 text-xs font-semibold text-[var(--color-primary)]">
            Bok
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-[var(--color-text)]">
          {chapters[0] ? `${chapters.slice(0, 2).join(', ')} · ` : ''}
          {pages.length} registrerte sider · {batches.length || 1} importgruppe{(batches.length || 1) === 1 ? '' : 'r'}
        </p>
      </div>
    </button>
  )
}

function PresentationShelfCard({
  presentation,
  pages,
  navigate,
}: {
  presentation: Presentation
  pages: Page[]
  navigate: (path: string) => void
}) {
  const firstImage = pages.find((page) => page.thumbnailBlob || page.imageBlob)
  const imageUrl = useObjectUrl(firstImage?.thumbnailBlob ?? firstImage?.imageBlob)

  return (
    <button
      onClick={() => navigate(`/app/presentations/${presentation.id}`)}
      className="grid gap-3 rounded-lg border border-black/5 bg-[var(--color-bg)] p-3 text-left transition hover:-translate-y-0.5 hover:bg-[var(--color-secondary)]/30 md:grid-cols-[92px_1fr]"
    >
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-white">
        {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" /> : <FileText className="size-8 text-[var(--color-accent)]" />}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-[var(--color-primary)]">{presentation.title}</p>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              {[presentation.week, presentation.subjectName, presentation.sourceType.toUpperCase()].filter(Boolean).join(' · ')}
            </p>
          </div>
          <span className="rounded bg-white px-2 py-1 text-xs font-semibold text-[var(--color-primary)]">
            Presentasjon
          </span>
        </div>
        <p className="mt-2 line-clamp-2 text-sm leading-6 text-[var(--color-text)]">
          {presentation.summary || pages[0]?.summary || `${pages.length} slides/filer i denne presentasjonen.`}
        </p>
      </div>
    </button>
  )
}

function Select({
  value,
  onChange,
  options,
  label,
  labels,
}: {
  value: string
  onChange: (value: string) => void
  options: string[]
  label: string
  labels?: Record<string, string>
}) {
  return (
    <label>
      <span className="field-label">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full rounded-lg border border-black/10 bg-white px-3 text-base outline-none focus:border-[var(--color-primary)]"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {labels?.[option] ?? (option === 'alle' ? 'Alle' : option)}
          </option>
        ))}
      </select>
    </label>
  )
}

function PageCard({
  page,
  navigate,
  compact = false,
  viewMode = 'list',
}: {
  page: Page
  navigate: (path: string) => void
  compact?: boolean
  viewMode?: 'list' | 'grid'
}) {
  const canPreviewAsImage = page.fileType === 'image' || Boolean(page.thumbnailBlob)
  const imageUrl = useObjectUrl(canPreviewAsImage ? page.thumbnailBlob ?? page.imageBlob : undefined)
  const fileTypeLabel = page.fileType === 'pdf' ? 'PDF' : page.fileType === 'text' ? 'TEKST' : 'BILDE'

  return (
    <article
      className={`rounded-lg border border-black/5 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
        viewMode === 'grid' ? 'grid gap-3' : 'grid grid-cols-[84px_1fr] gap-3 sm:grid-cols-[124px_1fr]'
      }`}
    >
      <button
        onClick={() => navigate(`/app/library/${page.id}`)}
        className={`overflow-hidden rounded-lg bg-[var(--color-bg)] ${viewMode === 'grid' ? 'aspect-[4/3]' : ''}`}
      >
        {imageUrl ? (
          <img src={imageUrl} alt="" className="h-full min-h-28 w-full object-cover" />
        ) : (
          <div className="flex h-full min-h-28 flex-col items-center justify-center gap-2">
            <FileText className="size-8 text-[var(--color-muted)]" />
            <span className="text-xs font-semibold text-[var(--color-muted)]">{fileTypeLabel}</span>
          </div>
        )}
      </button>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <button
            onClick={() => navigate(`/app/library/${page.id}`)}
            className="min-w-0 text-left font-semibold text-[var(--color-primary)]"
          >
            <span className="line-clamp-1">
              {page.bookTitle || page.autoTitle || page.fileName || page.subject || 'Lagret fil'}
            </span>
          </button>
          <StatusBadge status={page.ocrStatus} confidence={page.ocrConfidence} />
        </div>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          {[
            page.subject,
            page.collection,
            page.chapter,
            page.pageNumber ? `side ${page.pageNumber}` : undefined,
            page.pageCount ? `${page.pageCount} PDF-sider` : undefined,
          ]
            .filter(Boolean)
            .join(' · ') || formatDate(page.createdAt)}
        </p>
        {!compact && (
          <p className="mt-2 line-clamp-2 text-sm leading-6 text-[var(--color-text)]">
            {page.summary || page.note || 'Ingen sammendrag ennå.'}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {page.tags.slice(0, compact ? 2 : 5).map((tag) => (
            <span key={tag} className="rounded bg-[var(--color-secondary)]/45 px-2 py-1 text-xs text-[var(--color-primary)]">
              {tag}
            </span>
          ))}
          {page.keyTerms.slice(0, compact ? 2 : 4).map((term) => (
            <span key={term} className="rounded bg-[var(--color-bg)] px-2 py-1 text-xs text-[var(--color-muted)]">
              {term}
            </span>
          ))}
        </div>
      </div>
    </article>
  )
}

function StatusBadge({ status, confidence }: { status: Page['ocrStatus']; confidence?: number }) {
  const labels = {
    pending: 'venter',
    processing: 'OCR',
    done: confidence ? `${Math.round(confidence)}%` : 'ferdig',
    failed: 'feilet',
    manual: 'rettet',
  }
  return (
    <span className="rounded bg-[var(--color-bg)] px-2 py-1 text-xs font-semibold text-[var(--color-primary)]">
      {labels[status]}
    </span>
  )
}

function BookDetail({
  id,
  books,
  batches,
  pages,
  quotes,
  navigate,
}: {
  id: string
  books: Book[]
  batches: BookImportBatch[]
  pages: Page[]
  quotes: QuoteItem[]
  navigate: (path: string) => void
}) {
  const book = books.find((item) => item.id === id)
  const bookPages = pages
    .filter((page) => page.bookId === id)
    .sort((a, b) => (a.pageNumber ?? a.pageOrder ?? 9999) - (b.pageNumber ?? b.pageOrder ?? 9999))
  const bookBatches = batches.filter((batch) => batch.bookId === id)
  const pageIds = new Set(bookPages.map((page) => page.id))
  const bookQuotes = quotes.filter((quote) => pageIds.has(quote.sourceItemId) && !quote.isHidden).slice(0, 8)

  if (!book && !bookPages.length) {
    return (
      <>
        <ShellHeader title="Fant ikke boka" />
        <EmptyState
          icon={BookOpen}
          title="Boka finnes ikke"
          body="Den kan ha blitt slettet, eller importen er ikke fullført."
          action={<Button onClick={() => navigate('/app/library')}>Til bibliotek</Button>}
        />
      </>
    )
  }

  const title = book?.title ?? bookPages[0]?.bookTitle ?? 'Ukjent bok'

  return (
    <>
      <ShellHeader
        title={title}
        eyebrow={[book?.subjectName ?? bookPages[0]?.subject, book?.author, book?.year].filter(Boolean).join(' · ') || 'Bok'}
        action={
          <Button variant="secondary" onClick={() => navigate('/app/library')}>
            <Archive className="size-4" />
            Bibliotek
          </Button>
        }
      />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Registrerte sider" value={bookPages.length} />
          <StatCard label="Importgrupper" value={bookBatches.length || 1} />
          <StatCard label="Sitater" value={bookQuotes.length} />
        </section>

        {bookBatches.length > 0 && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Kapitler/importgrupper</h2>
            <div className="mt-3 grid gap-2">
              {bookBatches.map((batch) => (
                <div key={batch.id} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
                  <p className="font-semibold text-[var(--color-primary)]">{batch.title}</p>
                  <p className="mt-1 text-[var(--color-muted)]">
                    {[batch.chapter, `${batch.pageCount} sider`, formatDate(batch.createdAt)].filter(Boolean).join(' · ')}
                  </p>
                  {batch.note && <p className="mt-2 leading-6">{batch.note}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {bookQuotes.length > 0 && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Sitater fra boka</h2>
              <Button variant="ghost" onClick={() => navigate('/app/quotes')}>Sitatarkiv</Button>
            </div>
            <div className="mt-3 grid gap-2">
              {bookQuotes.slice(0, 4).map((quote) => (
                <blockquote key={quote.id} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6">
                  “{quote.cleanedQuoteText}”
                  <footer className="mt-2 text-xs font-semibold text-[var(--color-muted)]">
                    {quote.topic}{quote.sourcePage ? ` · side ${quote.sourcePage}` : ''}
                  </footer>
                </blockquote>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Sider i boka</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {bookPages.map((page) => (
              <PageCard key={page.id} page={page} navigate={navigate} viewMode="grid" />
            ))}
          </div>
        </section>
      </main>
    </>
  )
}

function PresentationDetail({
  id,
  presentations,
  pages,
  quotes,
  navigate,
}: {
  id: string
  presentations: Presentation[]
  pages: Page[]
  quotes: QuoteItem[]
  navigate: (path: string) => void
}) {
  const presentation = presentations.find((item) => item.id === id)
  const slides = pages
    .filter((page) => page.presentationId === id)
    .sort((a, b) => (a.pageOrder ?? 9999) - (b.pageOrder ?? 9999))
  const slideIds = new Set(slides.map((page) => page.id))
  const presentationQuotes = quotes.filter((quote) => slideIds.has(quote.sourceItemId) && !quote.isHidden).slice(0, 8)

  if (!presentation && !slides.length) {
    return (
      <>
        <ShellHeader title="Fant ikke presentasjonen" />
        <EmptyState
          icon={FileText}
          title="Presentasjonen finnes ikke"
          body="Den kan ha blitt slettet, eller importen er ikke fullført."
          action={<Button onClick={() => navigate('/app/library')}>Til bibliotek</Button>}
        />
      </>
    )
  }

  const title = presentation?.title ?? slides[0]?.bookTitle ?? 'Ukjent presentasjon'

  return (
    <>
      <ShellHeader
        title={title}
        eyebrow={[presentation?.subjectName ?? slides[0]?.subject, presentation?.week, 'Presentasjon'].filter(Boolean).join(' · ')}
        action={
          <Button variant="secondary" onClick={() => navigate('/app/library')}>
            <Archive className="size-4" />
            Bibliotek
          </Button>
        }
      />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Slides/filer" value={slides.length} />
          <StatCard label="Sitater" value={presentationQuotes.length} />
          <StatCard label="Type" value={presentation?.sourceType?.toUpperCase() ?? 'MIX'} />
        </section>

        {(presentation?.summary || slides.some((page) => page.summary)) && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Kort sammendrag</h2>
            <p className="mt-2 text-sm leading-6">
              {presentation?.summary || slides.map((page) => page.summary).filter(Boolean).slice(0, 2).join(' ')}
            </p>
          </section>
        )}

        {presentationQuotes.length > 0 && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Sitater fra presentasjonen</h2>
            <div className="mt-3 grid gap-2">
              {presentationQuotes.slice(0, 4).map((quote) => (
                <blockquote key={quote.id} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6">
                  “{quote.cleanedQuoteText}”
                  <footer className="mt-2 text-xs font-semibold text-[var(--color-muted)]">{quote.topic}</footer>
                </blockquote>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Slides og filer</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {slides.map((page) => (
              <PageCard key={page.id} page={page} navigate={navigate} viewMode="grid" />
            ))}
          </div>
        </section>
      </main>
    </>
  )
}

function PageDetail({
  id,
  settings,
  navigate,
}: {
  id: string
  settings?: Settings
  navigate: (path: string) => void
}) {
  const page = useLiveQuery(() => db.pages.get(id), [id], undefined)
  const relatedPages = useLiveQuery(
    () => db.pages.bulkGet(page?.relatedPageIds ?? []),
    [page?.id, page?.relatedPageIds?.join('|')],
    [],
  )
  const fileUrl = useObjectUrl(page?.imageBlob)
  const [text, setText] = useState('')
  const [subject, setSubject] = useState('')
  const [bookTitle, setBookTitle] = useState('')
  const [chapter, setChapter] = useState('')
  const [collection, setCollection] = useState('')
  const [pageNumber, setPageNumber] = useState('')
  const [tags, setTags] = useState('')
  const [note, setNote] = useState('')
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [message, setMessage] = useState('')
  const [progress, setProgress] = useState<OcrProgress>({ status: '', progress: 0 })
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const workerRef = useRef<TesseractWorkerInstance | null>(null)

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!page) return
    setText(page.cleanedText || page.rawText)
    setSubject(page.subject)
    setBookTitle(page.bookTitle)
    setChapter(page.chapter)
    setCollection(page.collection ?? '')
    setPageNumber(page.pageNumber ? String(page.pageNumber) : '')
    setTags(page.tags.join(', '))
    setNote(page.note)
  }, [page])
  /* eslint-enable react-hooks/set-state-in-effect */

  if (page === undefined) {
    return (
      <>
        <ShellHeader title="Side" eyebrow="Laster" />
        <main className="px-4 py-5 md:px-8">
          <p className="text-[var(--color-muted)]">Laster side...</p>
        </main>
      </>
    )
  }

  if (!page) {
    return (
      <>
        <ShellHeader title="Fant ikke siden" />
        <EmptyState
          icon={FileText}
          title="Siden finnes ikke"
          body="Den kan ha blitt slettet eller importen er ikke fullført."
          action={<Button onClick={() => navigate('/app/library')}>Til bibliotek</Button>}
        />
      </>
    )
  }

  const saveMetadata = async () => {
    const pagePatch: Partial<Page> = {
      subject: subject.trim(),
      bookTitle: bookTitle.trim(),
      chapter: chapter.trim(),
      collection: collection.trim(),
      pageNumber: pageNumber ? Number(pageNumber) : undefined,
      tags: tagStringToArray(tags),
      note: note.trim(),
      updatedAt: new Date().toISOString(),
    }
    await db.pages.update(page.id, pagePatch)
    await ensureSubject(subject)
    await ensureCollection(collection)
    await upsertQuotesForPage({ ...page, ...pagePatch } as Page, await db.pages.toArray())
    setMessage('Metadata er lagret.')
  }

  const saveText = async () => {
    const analysis = analyzePageText(text)
    const pagePatch: Partial<Page> = {
      rawText: text,
      cleanedText: analysis.cleanedText,
      headings: analysis.headings,
      keyTerms: analysis.keyTerms,
      summary: analysis.summary,
      wordCount: analysis.wordCount,
      autoTitle: analysis.autoTitle,
      pageNumber: page.pageNumber ?? analysis.pageNumber,
      ocrStatus: 'manual',
      relatedPageIds: findRelatedPages({ ...page, cleanedText: analysis.cleanedText, keyTerms: analysis.keyTerms }, await db.pages.toArray()),
      updatedAt: new Date().toISOString(),
    }
    await db.pages.update(page.id, pagePatch)
    await db.bookPages.where('itemId').equals(page.id).modify({
      ocrText: analysis.cleanedText,
      summary: analysis.summary,
    })
    await db.presentationSlides.where('itemId').equals(page.id).modify({
      ocrText: analysis.cleanedText,
      summary: analysis.summary,
    })
    await upsertQuotesForPage({ ...page, ...pagePatch } as Page, await db.pages.toArray())
    setMessage('Teksten er rettet, analysert, indeksert og sitatarkivet er oppdatert.')
  }

  const rerunOcr = async () => {
    if (page.fileType !== 'image') {
      setMessage('OCR på nytt er bare nødvendig for bilder. PDF og tekst analyseres fra innebygd tekst.')
      return
    }
    setProgress({ status: 'starter OCR', progress: 1 })
    await db.pages.update(page.id, { ocrStatus: 'processing', updatedAt: new Date().toISOString() })
    try {
      const worker = await createOcrWorker(settings?.ocrLanguage || 'nor+eng', setProgress)
      workerRef.current = worker
      const result = await worker.recognize(page.imageBlob)
      await worker.terminate()
      workerRef.current = null
      const analysis = analyzePageText(result.data.text)
      const pagePatch: Partial<Page> = {
        rawText: result.data.text,
        cleanedText: analysis.cleanedText,
        headings: analysis.headings,
        keyTerms: analysis.keyTerms,
        summary: analysis.summary,
        wordCount: analysis.wordCount,
        autoTitle: analysis.autoTitle,
        pageNumber: page.pageNumber ?? analysis.pageNumber,
        ocrConfidence: result.data.confidence,
        ocrStatus: 'done',
        updatedAt: new Date().toISOString(),
      }
      await db.pages.update(page.id, pagePatch)
      await db.bookPages.where('itemId').equals(page.id).modify({
        ocrText: analysis.cleanedText,
        summary: analysis.summary,
      })
      await db.presentationSlides.where('itemId').equals(page.id).modify({
        ocrText: analysis.cleanedText,
        summary: analysis.summary,
      })
      await upsertQuotesForPage({ ...page, ...pagePatch } as Page, await db.pages.toArray())
      setProgress({ status: 'ferdig', progress: 100 })
      setMessage('OCR er kjørt på nytt, og sitatarkivet er oppdatert.')
    } catch (error) {
      await db.pages.update(page.id, { ocrStatus: 'failed', updatedAt: new Date().toISOString() })
      setMessage(error instanceof Error ? error.message : 'OCR feilet.')
    }
  }

  const makeCardFromSelection = () => {
    const input = textAreaRef.current
    const selected =
      input && input.selectionStart !== input.selectionEnd
        ? text.slice(input.selectionStart, input.selectionEnd).trim()
        : ''
    if (!selected) {
      setMessage('Marker tekst i OCR-feltet først.')
      return
    }
    setFront('Forklar dette utdraget')
    setBack(selected)
  }

  const saveFlashcard = async () => {
    if (!front.trim() || !back.trim()) {
      setMessage('Skriv både forside og bakside på flashcardet.')
      return
    }
    await db.flashcards.add({
      id: createId('card'),
      front: front.trim(),
      back: back.trim(),
      sourcePageId: page.id,
      createdAt: new Date().toISOString(),
      difficulty: 'new',
    })
    setFront('')
    setBack('')
    setMessage('Flashcard lagret lokalt.')
  }

  const addSuggestedCards = async () => {
    const cards = suggestFlashcards(page, 4)
    await db.flashcards.bulkAdd(cards)
    setMessage(`${cards.length} forslag ble lagret som flashcards.`)
  }

  const deletePage = async () => {
    if (!confirm('Slette denne siden fra enheten?')) return
    await db.pages.delete(page.id)
    await db.bookPages.where('itemId').equals(page.id).delete()
    await db.presentationSlides.where('itemId').equals(page.id).delete()
    await db.quotes.where('sourceItemId').equals(page.id).delete()
    navigate('/app/library')
  }

  return (
    <>
      <ShellHeader
        title={page.bookTitle || page.autoTitle || 'Lagret side'}
        eyebrow={page.pageNumber ? `Side ${page.pageNumber}` : 'Sidevisning'}
        action={
          <Button variant="ghost" onClick={() => navigate('/app/library')}>
            Bibliotek
          </Button>
        }
      />
      <main className="grid gap-5 px-4 py-5 lg:grid-cols-[0.9fr_1.1fr] md:px-8">
        <section className="space-y-4">
          <div className="rounded-lg bg-white p-3 shadow-sm">
            {page.fileType === 'image' && fileUrl && (
              <img src={fileUrl} alt="Importert pensumside" className="max-h-[70svh] w-full rounded-lg object-contain" />
            )}
            {page.fileType === 'pdf' && fileUrl && (
              <iframe title={page.fileName ?? 'PDF'} src={fileUrl} className="h-[70svh] w-full rounded-lg border-0" />
            )}
            {page.fileType === 'text' && (
              <div className="flex min-h-64 flex-col items-center justify-center rounded-lg bg-[var(--color-bg)] p-6 text-center">
                <FileText className="size-12 text-[var(--color-accent)]" />
                <p className="mt-3 font-semibold text-[var(--color-primary)]">{page.fileName ?? 'Tekstdokument'}</p>
                <p className="mt-1 text-sm text-[var(--color-muted)]">Teksten er lagret lokalt og søkbar i arkivet.</p>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Metadata</h2>
            <div className="mt-4 grid gap-3">
              <TextInput placeholder="Fag" value={subject} onChange={(event) => setSubject(event.target.value)} />
              <TextInput placeholder="Samling" value={collection} onChange={(event) => setCollection(event.target.value)} />
              <TextInput placeholder="Boktittel" value={bookTitle} onChange={(event) => setBookTitle(event.target.value)} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextInput placeholder="Kapittel" value={chapter} onChange={(event) => setChapter(event.target.value)} />
                <TextInput
                  placeholder="Sidetall"
                  inputMode="numeric"
                  value={pageNumber}
                  onChange={(event) => setPageNumber(event.target.value.replace(/\D/g, ''))}
                />
              </div>
              <TextInput placeholder="Tags, separert med komma" value={tags} onChange={(event) => setTags(event.target.value)} />
              <TextArea rows={3} placeholder="Notat" value={note} onChange={(event) => setNote(event.target.value)} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={saveMetadata}>
                <Save className="size-4" />
                Lagre
              </Button>
              <Button variant="secondary" onClick={() => navigate(`/app/ask?page=${page.id}`)}>
                <MessageSquareText className="size-4" />
                Spør om siden
              </Button>
              <Button variant="danger" onClick={deletePage}>
                <Trash2 className="size-4" />
                Slett
              </Button>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="rounded-lg bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[var(--color-primary)]">OCR-tekst</h2>
                <p className="text-sm text-[var(--color-muted)]">
                  {page.wordCount} ord · OCR-status: {page.ocrStatus}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={rerunOcr}>
                  <RefreshCcw className="size-4" />
                  {page.fileType === 'image' ? 'Kjør OCR' : 'Analysert tekst'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    navigator.clipboard.writeText(text)
                    setMessage('Teksten er kopiert.')
                  }}
                >
                  <Copy className="size-4" />
                  Kopier
                </Button>
              </div>
            </div>
            {page.ocrStatus === 'processing' && (
              <div className="mt-3 rounded-lg bg-[var(--color-bg)] p-3">
                <div className="flex justify-between text-sm">
                  <span>{progress.status || 'OCR kjører'}</span>
                  <span>{progress.progress}%</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-black/10">
                  <div className="h-2 rounded-full bg-[var(--color-accent)]" style={{ width: `${progress.progress}%` }} />
                </div>
                <Button
                  variant="ghost"
                  className="mt-2"
                  onClick={async () => {
                    await workerRef.current?.terminate()
                    await db.pages.update(page.id, { ocrStatus: 'failed' })
                  }}
                >
                  Avbryt
                </Button>
              </div>
            )}
            <TextArea
              ref={textAreaRef}
              rows={12}
              className="mt-4 font-[var(--font-reading)] leading-7"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="OCR-tekst vises her. Du kan rette teksten manuelt."
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={saveText}>
                <Pencil className="size-4" />
                Lagre retting
              </Button>
              <Button variant="secondary" onClick={makeCardFromSelection}>
                <FileQuestion className="size-4" />
                Flashcard fra markering
              </Button>
            </div>
          </div>

          <InsightPanel page={page} />
          <RelatedPanel pages={(relatedPages ?? []).filter(Boolean) as Page[]} navigate={navigate} />

          <div className="rounded-lg bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Flashcard</h2>
              <Button variant="ghost" onClick={addSuggestedCards}>
                <Sparkles className="size-4" />
                Foreslå
              </Button>
            </div>
            <div className="mt-3 grid gap-3">
              <TextInput placeholder="Forside" value={front} onChange={(event) => setFront(event.target.value)} />
              <TextArea rows={3} placeholder="Bakside" value={back} onChange={(event) => setBack(event.target.value)} />
              <Button onClick={saveFlashcard}>
                <Plus className="size-4" />
                Lagre kort
              </Button>
            </div>
          </div>

          {message && <p className="rounded-lg bg-[#fffaf2] p-3 text-sm text-[var(--color-muted)]">{message}</p>}
        </section>
      </main>
    </>
  )
}

function InsightPanel({ page }: { page: Page }) {
  return (
    <section className="rounded-lg bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold text-[var(--color-primary)]">Sammendrag og nøkkelord</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--color-text)]">
        {page.summary || 'Appen lager sammendrag når OCR-tekst finnes.'}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {page.keyTerms.map((term) => (
          <span key={term} className="inline-flex items-center gap-1 rounded bg-[var(--color-bg)] px-2 py-1 text-sm text-[var(--color-primary)]">
            <Tag className="size-3.5" />
            {term}
          </span>
        ))}
      </div>
      {page.headings.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-[var(--color-primary)]">Mulige overskrifter</p>
          <ul className="mt-2 space-y-1 text-sm text-[var(--color-muted)]">
            {page.headings.map((heading) => (
              <li key={heading}>{heading}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function RelatedPanel({ pages, navigate }: { pages: Page[]; navigate: (path: string) => void }) {
  if (!pages.length) return null

  return (
    <section className="rounded-lg bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--color-primary)]">
        <Link2 className="size-5 text-[var(--color-accent)]" />
        Relaterte filer
      </h2>
      <div className="mt-3 grid gap-2">
        {pages.map((page) => (
          <button
            key={page.id}
            onClick={() => navigate(`/app/library/${page.id}`)}
            className="rounded-lg bg-[var(--color-bg)] p-3 text-left transition hover:bg-[var(--color-secondary)]/35"
          >
            <p className="font-semibold text-[var(--color-primary)]">
              {page.bookTitle || page.autoTitle || page.fileName || 'Lagret fil'}
            </p>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              {[page.subject, page.collection, page.keyTerms.slice(0, 3).join(', ')]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </button>
        ))}
      </div>
    </section>
  )
}

interface QuoteSearchDoc {
  id: string
  quoteText: string
  summary: string
  topic: string
  tags: string
  concepts: string
  sourceTitle: string
  sourceSubject: string
  userNotes: string
}

function buildQuoteIndex(quotes: QuoteItem[]) {
  const index = new MiniSearch<QuoteSearchDoc>({
    fields: ['quoteText', 'summary', 'topic', 'tags', 'concepts', 'sourceTitle', 'sourceSubject', 'userNotes'],
    storeFields: ['id'],
    searchOptions: {
      boost: {
        topic: 3,
        concepts: 2.5,
        tags: 2,
        quoteText: 1.5,
        summary: 1.3,
        sourceTitle: 1,
      },
      prefix: true,
      fuzzy: 0.18,
      maxFuzzy: 2,
    },
  })
  index.addAll(
    quotes.map((quote) => ({
      id: quote.id,
      quoteText: quote.cleanedQuoteText,
      summary: quote.summary,
      topic: quote.topic,
      tags: quote.tags.join(' '),
      concepts: quote.concepts.join(' '),
      sourceTitle: quote.sourceTitle,
      sourceSubject: quote.sourceSubject ?? '',
      userNotes: quote.userNotes ?? '',
    })),
  )
  return index
}

function expandQuoteQuery(query: string) {
  const lower = query.toLowerCase()
  const expansions = new Set([query])
  const rules: Array<[RegExp, string[]]> = [
    [/\bvoksen|lærer|pedagog|hjelp|støtt/u, ['voksenrollen', 'støtte', 'tilrettelegge', 'læringsmiljø']],
    [/\bbarn|barna|barnet/u, ['barn', 'barns utvikling', 'deltakelse']],
    [/\blek|leke|leken/u, ['lek', 'sosial læring', 'samspill', 'rollelek']],
    [/\blær|læring|lære/u, ['læring', 'læringsprosess', 'sosial læring']],
    [/\bspråk|samtale|kommunikasjon/u, ['språk', 'språkutvikling', 'kommunikasjon']],
    [/\bestet|kunst|sans|uttrykk/u, ['estetikk', 'estetiske læringsprosesser', 'sans', 'meningsskaping']],
    [/\btrygg|omsorg|relasjon|tilkny/u, ['tilknytning', 'relasjon', 'trygghet']],
    [/\bvygotsky|sone|stillas/u, ['vygotsky', 'stillas', 'nærmeste utviklingssone', 'sosial læring']],
  ]
  for (const [pattern, terms] of rules) {
    if (pattern.test(lower)) terms.forEach((term) => expansions.add(term))
  }
  return [...expansions].join(' ')
}

function makeQuoteReflections(quotes: QuoteItem[]) {
  const visible = quotes.filter((quote) => !quote.isHidden)
  const topicCounts = new Map<string, number>()
  const conceptCounts = new Map<string, number>()
  for (const quote of visible) {
    topicCounts.set(quote.topic, (topicCounts.get(quote.topic) ?? 0) + 1)
    for (const concept of quote.concepts.slice(0, 4)) {
      conceptCounts.set(concept, (conceptCounts.get(concept) ?? 0) + 1)
    }
  }
  const topics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const concepts = [...conceptCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const reflections: string[] = []

  if (topics[0]) {
    reflections.push(`Flere sitater peker mot ${topics[0][0].toLowerCase()} som et sentralt område i arkivet.`)
  }
  if (topics[0] && topics[1]) {
    reflections.push(
      `Det ser ut til at ${topics[0][0].toLowerCase()} og ${topics[1][0].toLowerCase()} kan leses i sammenheng, men sjekk alltid originalkildene.`,
    )
  }
  if (concepts[0]) {
    reflections.push(
      `Materialet antyder at begrepet ${concepts[0][0]} går igjen på tvers av flere sitater.`,
    )
  }
  if (visible.some((quote) => quote.isFavorite)) {
    reflections.push('Favorittene dine kan brukes som et kort eksamensark med formuleringer du allerede har vurdert som nyttige.')
  }

  return reflections.slice(0, 4)
}

function QuotesPage({
  quotes,
  pages,
  navigate,
}: {
  quotes: QuoteItem[]
  pages: Page[]
  navigate: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('alle')
  const [subject, setSubject] = useState('alle')
  const [source, setSource] = useState('alle')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [sort, setSort] = useState<'relevance' | 'recent'>('relevance')
  const [message, setMessage] = useState('')
  const [collapsedTopics, setCollapsedTopics] = useState<Set<string>>(new Set())
  const [expandedQuotes, setExpandedQuotes] = useState<Set<string>>(new Set())

  const topics = [...new Set(quotes.map((quote) => quote.topic).filter(isString))].sort((a, b) => a.localeCompare(b, 'nb'))
  const subjects = [...new Set(quotes.map((quote) => quote.sourceSubject).filter(isString))].sort((a, b) => a.localeCompare(b, 'nb'))
  const sources = [...new Set(quotes.map((quote) => quote.sourceTitle).filter(isString))].sort((a, b) => a.localeCompare(b, 'nb'))

  const matchingIds = useMemo(() => {
    if (!query.trim()) return new Set(quotes.map((quote) => quote.id))
    const index = buildQuoteIndex(quotes)
    const expanded = expandQuoteQuery(query)
    return new Set(
      index.search(expanded, { combineWith: 'OR' }).map((result) => result.id),
    )
  }, [query, quotes])

  const filtered = useMemo(
    () =>
      quotes
        .filter((quote) => showHidden || !quote.isHidden)
        .filter((quote) => !favoriteOnly || quote.isFavorite)
        .filter((quote) => topic === 'alle' || quote.topic === topic)
        .filter((quote) => subject === 'alle' || quote.sourceSubject === subject)
        .filter((quote) => source === 'alle' || quote.sourceTitle === source)
        .filter((quote) => matchingIds.has(quote.id))
        .sort((a, b) => {
          if (sort === 'recent') return b.createdAt.localeCompare(a.createdAt)
          return b.relevanceScore - a.relevanceScore || b.confidenceScore - a.confidenceScore
        }),
    [favoriteOnly, matchingIds, quotes, showHidden, sort, source, subject, topic],
  )

  const refreshAllQuotes = async () => {
    const pagesWithText = pages.filter((page) => page.cleanedText.trim().length > 20)
    for (const page of pagesWithText) {
      await upsertQuotesForPage(page, pages)
    }
    setMessage(`Sitatarkivet er oppdatert fra ${pagesWithText.length} kilder.`)
  }

  const copyFavorites = async () => {
    const favorites = quotes.filter((quote) => quote.isFavorite && !quote.isHidden)
    await navigator.clipboard?.writeText(quotesToMarkdown(favorites))
    setMessage(`${favorites.length} favorittsitat er kopiert.`)
  }

  const reflections = makeQuoteReflections(filtered)
  const groupedQuotes = useMemo(() => {
    const groups = new Map<string, QuoteItem[]>()
    for (const quote of filtered) {
      groups.set(quote.topic, [...(groups.get(quote.topic) ?? []), quote])
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'nb'))
  }, [filtered])
  const topTopics = groupedQuotes.slice(0, 5)

  const toggleTopic = (name: string) => {
    setCollapsedTopics((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const toggleQuote = (id: string) => {
    setExpandedQuotes((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <>
      <ShellHeader
        title="Sitatarkiv"
        eyebrow={`${filtered.length} av ${quotes.filter((quote) => !quote.isHidden).length} sitater`}
        action={
          <Button onClick={() => navigate('/app/scan')}>
            <Plus className="size-4" />
            Importer
          </Button>
        }
      />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="rounded-lg bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Personlig sitatbibliotek</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
                Sitatene trekkes ut lokalt med heuristikk fra OCR, PDF og notater. Ingen ekstern AI eller API brukes.
              </p>
            </div>
            <Button variant="secondary" onClick={refreshAllQuotes}>
              <RefreshCcw className="size-4" />
              Bygg fra bibliotek
            </Button>
          </div>

          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-3 size-5 text-[var(--color-muted)]" />
            <TextInput
              className="pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Søk i sitater, tema, begreper eller kilder..."
            />
          </label>

          <div className="mt-3 grid gap-2 md:grid-cols-5">
            <Select value={topic} onChange={setTopic} options={['alle', ...topics]} label="Tema" />
            <Select value={subject} onChange={setSubject} options={['alle', ...subjects]} label="Fag" />
            <Select value={source} onChange={setSource} options={['alle', ...sources]} label="Kilde" />
            <Select value={sort} onChange={(value) => setSort(value as 'relevance' | 'recent')} options={['relevance', 'recent']} label="Sorter" labels={{ relevance: 'Mest relevante', recent: 'Nylig lagt til' }} />
            <div className="flex items-end gap-2">
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-black/10 bg-white px-3 text-sm font-semibold text-[var(--color-primary)]">
                <input type="checkbox" checked={favoriteOnly} onChange={(event) => setFavoriteOnly(event.target.checked)} className="size-4 accent-[var(--color-primary)]" />
                Favoritter
              </label>
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-black/10 bg-white px-3 text-sm font-semibold text-[var(--color-primary)]">
                <input type="checkbox" checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} className="size-4 accent-[var(--color-primary)]" />
                Skjulte
              </label>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => exportQuotesJson(filtered)}>
              <Download className="size-4" />
              JSON
            </Button>
            <Button variant="secondary" onClick={() => exportQuotesMarkdown(filtered)}>
              <Download className="size-4" />
              Markdown
            </Button>
            <Button variant="secondary" onClick={() => exportQuotesText(filtered)}>
              <Download className="size-4" />
              TXT
            </Button>
            <Button variant="ghost" onClick={copyFavorites}>
              <Copy className="size-4" />
              Kopier favoritter
            </Button>
          </div>
          {message && <p className="mt-3 rounded-lg bg-[var(--color-bg)] p-3 text-sm text-[var(--color-muted)]">{message}</p>}
        </section>

        {topTopics.length > 0 && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Mest brukte temaer</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {topTopics.map(([name, items]) => (
                <button
                  key={name}
                  onClick={() => setTopic(name)}
                  className="rounded-full bg-[var(--color-bg)] px-3 py-1.5 text-sm font-semibold text-[var(--color-primary)] transition hover:bg-[var(--color-secondary)]/45"
                >
                  {name} ({items.length})
                </button>
              ))}
            </div>
          </section>
        )}

        {reflections.length > 0 && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Mulige refleksjoner</h2>
            <div className="mt-3 grid gap-2">
              {reflections.map((reflection) => (
                <p key={reflection} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6">
                  {reflection}
                </p>
              ))}
            </div>
          </section>
        )}

        <section className="grid gap-4">
          {groupedQuotes.length ? (
            groupedQuotes.map(([groupName, groupQuotes]) => {
              const isCollapsed = collapsedTopics.has(groupName)
              return (
                <section key={groupName} className="overflow-hidden rounded-lg bg-white shadow-sm">
                  <button
                    onClick={() => toggleTopic(groupName)}
                    className="flex w-full items-center justify-between gap-3 border-b border-black/5 px-4 py-3 text-left transition hover:bg-[var(--color-bg)]"
                  >
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--color-primary)]">{groupName}</h2>
                      <p className="text-sm text-[var(--color-muted)]">{groupQuotes.length} sitater</p>
                    </div>
                    <span className="text-xl text-[var(--color-muted)]">{isCollapsed ? '›' : '⌄'}</span>
                  </button>
                  {!isCollapsed && (
                    <div className="grid gap-3 p-3">
                      {groupQuotes.map((quote) => (
                        <QuoteCard
                          key={quote.id}
                          quote={quote}
                          navigate={navigate}
                          expanded={expandedQuotes.has(quote.id)}
                          onToggle={() => toggleQuote(quote.id)}
                          relatedQuotes={quotes
                            .filter((candidate) => candidate.id !== quote.id && !candidate.isHidden)
                            .filter((candidate) => candidate.topic === quote.topic || candidate.concepts.some((concept) => quote.concepts.includes(concept)))
                            .slice(0, 3)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )
            })
          ) : (
            <EmptyState
              icon={QuoteIcon}
              title="Ingen sitater ennå"
              body="Importer PDF, bilder eller notater. Når tekst blir analysert, bygger appen sitatarkivet lokalt."
              action={
                <Button onClick={() => navigate('/app/scan')}>
                  <Upload className="size-4" />
                  Importer innhold
                </Button>
              }
            />
          )}
        </section>
      </main>
    </>
  )
}

function QuoteCard({
  quote,
  navigate,
  expanded,
  onToggle,
  relatedQuotes,
}: {
  quote: QuoteItem
  navigate: (path: string) => void
  expanded: boolean
  onToggle: () => void
  relatedQuotes: QuoteItem[]
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [tags, setTags] = useState(quote.tags.join(', '))
  const [notes, setNotes] = useState(quote.userNotes ?? '')
  const [copied, setCopied] = useState(false)

  const updateQuote = async (patch: Partial<QuoteItem>) => {
    await db.quotes.update(quote.id, { ...patch, updatedAt: new Date().toISOString() })
  }

  const copyQuote = async () => {
    await navigator.clipboard?.writeText(`"${quote.cleanedQuoteText}"\n${quote.sourceTitle}`)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  const saveEdits = async () => {
    await updateQuote({ tags: tagStringToArray(tags), userNotes: notes.trim() })
    setIsEditing(false)
  }

  return (
    <article className={`rounded-lg border border-black/5 bg-white p-4 shadow-sm transition ${quote.isHidden ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-[var(--color-primary)] px-3 py-1 text-xs font-semibold text-white">
            {quote.topic}
          </span>
          {quote.subtopic && (
            <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs font-semibold text-[var(--color-primary)]">
              {quote.subtopic}
            </span>
          )}
        </div>
        <span className="text-xs font-semibold text-[var(--color-muted)]">
          Relevans {Math.round(quote.relevanceScore)}
        </span>
      </div>

      <button onClick={onToggle} className="mt-4 w-full text-left">
        <blockquote className="border-l-4 border-[var(--color-secondary)] pl-4 font-[var(--font-reading)] text-lg leading-8 text-[var(--color-primary)]">
          {expanded ? quote.cleanedQuoteText : `${quote.cleanedQuoteText.slice(0, 210)}${quote.cleanedQuoteText.length > 210 ? '…' : ''}`}
        </blockquote>
        <span className="mt-2 inline-block text-sm font-semibold text-[var(--color-accent)]">
          {expanded ? 'Vis kompakt' : 'Åpne fullt sitat'}
        </span>
      </button>

      {expanded && <p className="mt-3 text-sm leading-6 text-[var(--color-muted)]">{quote.summary}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {quote.concepts.slice(0, 6).map((concept) => (
          <span key={concept} className="rounded bg-[var(--color-bg)] px-2 py-1 text-xs font-semibold text-[var(--color-primary)]">
            {concept}
          </span>
        ))}
      </div>

      <div className="mt-4 rounded-lg bg-[var(--color-bg)] p-3 text-sm text-[var(--color-muted)]">
        <p className="font-semibold text-[var(--color-primary)]">{quote.sourceTitle}</p>
        <p className="mt-1">
          {[quote.sourceSubject, quote.sourceType.toUpperCase(), quote.sourcePage ? `side ${quote.sourcePage}` : undefined, formatDate(quote.createdAt)]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      {expanded && (
        <div className="mt-3 grid gap-2 rounded-lg bg-[#fffaf2] p-3 text-sm leading-6 text-[var(--color-text)]">
          <p>
            En mulig tolkning er at sitatet kan brukes til å drøfte {quote.topic.toLowerCase()}
            {quote.concepts[0] ? `, særlig i lys av ${quote.concepts[0]}` : ''}.
          </p>
          {relatedQuotes.length > 0 && (
            <div>
              <p className="font-semibold text-[var(--color-primary)]">Relaterte sitater</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {relatedQuotes.map((related) => (
                  <button
                    key={related.id}
                    onClick={() => navigate(`/app/quotes?quote=${related.id}`)}
                    className="rounded bg-white px-2 py-1 text-xs font-semibold text-[var(--color-primary)]"
                  >
                    {related.topic}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {quote.userNotes && !isEditing && expanded && (
        <p className="mt-3 rounded-lg bg-[#fffaf2] p-3 text-sm leading-6 text-[var(--color-text)]">{quote.userNotes}</p>
      )}

      {isEditing && expanded && (
        <div className="mt-4 grid gap-3">
          <TextInput value={tags} onChange={(event) => setTags(event.target.value)} placeholder="Tags, separert med komma" />
          <TextArea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Egne notater til sitatet" />
          <Button onClick={saveEdits}>
            <Save className="size-4" />
            Lagre sitatnotat
          </Button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => navigate(`/app/library/${quote.sourceItemId}`)}>
          <BookOpen className="size-4" />
          Åpne originalkilde
        </Button>
        <Button variant="ghost" onClick={copyQuote}>
          <Copy className="size-4" />
          {copied ? 'Kopiert' : 'Kopier sitat'}
        </Button>
        <Button variant="ghost" onClick={() => updateQuote({ isFavorite: !quote.isFavorite })}>
          <Star className={`size-4 ${quote.isFavorite ? 'fill-[var(--color-accent)] text-[var(--color-accent)]' : ''}`} />
          {quote.isFavorite ? 'Favoritt' : 'Favoritt'}
        </Button>
        <Button variant="ghost" onClick={() => setIsEditing((value) => !value)}>
          <Pencil className="size-4" />
          Rediger
        </Button>
        <Button variant="ghost" onClick={() => updateQuote({ isHidden: !quote.isHidden })}>
          <EyeOff className="size-4" />
          {quote.isHidden ? 'Vis igjen' : 'Skjul'}
        </Button>
      </div>
    </article>
  )
}

function AskPage({
  pages,
  scopePageId,
  navigate,
}: {
  pages: Page[]
  scopePageId?: string
  navigate: (path: string) => void
}) {
  const scopedPages = scopePageId ? pages.filter((page) => page.id === scopePageId) : pages
  const scopePage = scopedPages[0]
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<AskAnswer>()
  const [isLoading, setIsLoading] = useState(false)

  const runAsk = async (questionToAsk = question) => {
    const trimmed = questionToAsk.trim()
    setQuestion(questionToAsk)
    setIsLoading(true)
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 80))
      const result = askArchive(trimmed, scopedPages)
      setAnswer(result)
      if (trimmed) {
        await db.savedQuestions.add({
          id: createId('question'),
          question: trimmed,
          answer: result.answerText,
          sourcePageIds: result.sources.map((source) => source.page.id),
          createdAt: new Date().toISOString(),
        })
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      <ShellHeader
        title="Spør arkivet"
        eyebrow={scopePage ? `Kun denne siden: ${scopePage.bookTitle || scopePage.autoTitle}` : 'Smart lokalt søk'}
        action={
          <Button variant="secondary" onClick={() => navigate('/app/library')}>
            <Archive className="size-4" />
            Kilder
          </Button>
        }
      />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="rounded-lg bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-primary)]">Still et spørsmål</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
                Svaret lages lokalt fra OCR/PDF-tekst, setningsrangering og kilder i ditt arkiv. Ingen ekstern AI brukes.
              </p>
            </div>
            <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs font-semibold text-[var(--color-primary)]">
              Lokalt smart søk
            </span>
          </div>

          <div className="mt-4 grid gap-3">
            <TextArea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  runAsk()
                }
              }}
              placeholder="Hva sier arkivet om estetiske læringsprosesser?"
              rows={3}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => runAsk()} disabled={isLoading || !scopedPages.length}>
                {isLoading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                {isLoading ? 'Analyserer' : 'Spør arkivet'}
              </Button>
              <Button variant="secondary" onClick={() => navigate('/app/library')}>
                <Archive className="size-4" />
                Se kilder
              </Button>
              <span className="text-sm text-[var(--color-muted)]">
                {scopedPages.length} {scopedPages.length === 1 ? 'kilde' : 'kilder'} kan brukes
              </span>
            </div>
          </div>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">
              Eksempelspørsmål
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ASK_ARCHIVE_TEST_CASES.map(({ question: prompt }) => (
                <button
                  key={prompt}
                  onClick={() => runAsk(prompt)}
                  className="rounded-lg bg-[var(--color-bg)] px-3 py-2 text-left text-sm font-semibold text-[var(--color-primary)] transition hover:bg-[var(--color-secondary)]/45"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </section>

        {!pages.length && (
          <EmptyState
            icon={MessageSquareText}
            title="Arkivet er tomt"
            body="Skann eller importer sider før du spør arkivet."
            action={<Button onClick={() => navigate('/app/scan')}>Skann side</Button>}
          />
        )}

        {isLoading && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <div className="flex items-center gap-3 text-[var(--color-primary)]">
              <Loader2 className="size-5 animate-spin" />
              <span className="font-semibold">Rangerer lokale teksttreff og finner utdrag...</span>
            </div>
          </section>
        )}

        {answer && !isLoading && <AnswerView answer={answer} navigate={navigate} />}
      </main>
    </>
  )
}

function AnswerView({ answer, navigate }: { answer: AskAnswer; navigate: (path: string) => void }) {
  const [copied, setCopied] = useState(false)
  const sourceById = new Map(answer.sources.map((source) => [source.page.id, source]))

  const copyAnswer = async () => {
    await navigator.clipboard?.writeText(answer.answerText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border border-[var(--color-secondary)] bg-[#fffaf2] p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">
              {answer.foundEnough ? `${answer.sources.length} kilder brukt` : 'For lite grunnlag'}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-[var(--color-primary)]">Kort svar</h2>
          </div>
          <Button variant="secondary" onClick={copyAnswer}>
            <Copy className="size-4" />
            {copied ? 'Kopiert' : 'Kopier svar'}
          </Button>
        </div>
        <p className="mt-3 leading-7">{answer.shortFinding}</p>
        <p className="mt-3 rounded-lg bg-white/70 p-3 text-sm leading-6 text-[var(--color-muted)]">
          Basert på lokalt arkiv. Ingen ekstern AI, API-nøkkel eller skybackend er brukt.
        </p>
      </div>

      {answer.bullets.length > 0 && (
        <div className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Hovedtemaer jeg fant</h2>
          <ul className="mt-3 grid gap-2">
            {answer.bullets.slice(0, 6).map((bullet) => (
              <li key={bullet} className="flex gap-2 text-sm leading-6 text-[var(--color-text)]">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-accent)]" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {answer.reflections.length > 0 && (
        <div className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Mulige refleksjoner</h2>
          <ul className="mt-3 grid gap-2">
            {answer.reflections.slice(0, 5).map((reflection) => (
              <li key={reflection} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6 text-[var(--color-text)]">
                {reflection}
              </li>
            ))}
          </ul>
        </div>
      )}

      {answer.excerpts.length > 0 && (
        <div className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Relevante utdrag</h2>
          <div className="mt-3 grid gap-3">
            {answer.excerpts.slice(0, 6).map((excerpt, index) => {
              const source = sourceById.get(excerpt.pageId)
              return (
                <blockquote key={`${excerpt.pageId}-${index}`} className="rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6">
                  <p>{excerpt.text}</p>
                  <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2 text-xs font-semibold text-[var(--color-muted)]">
                    <span>{excerpt.sourceLabel}</span>
                    {source && (
                      <button
                        onClick={() => navigate(`/app/library/${source.page.id}`)}
                        className="rounded-md px-2 py-1 text-[var(--color-primary)] hover:bg-white"
                      >
                        Åpne kilde
                      </button>
                    )}
                  </footer>
                </blockquote>
              )
            })}
          </div>
        </div>
      )}

      {answer.sources.length > 0 && (
        <div className="rounded-lg bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--color-primary)]">Kilder</h2>
            <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 text-xs font-semibold text-[var(--color-primary)]">
              {answer.sources.length} totalt
            </span>
          </div>
          <div className="mt-3 grid gap-3">
            {answer.sources.map((source) => (
              <div key={source.page.id} className="rounded-lg border border-black/10 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[var(--color-primary)]">
                      {source.page.bookTitle || source.page.subject || source.page.fileName || 'Lagret dokument'}
                    </p>
                    <p className="mt-1 text-sm text-[var(--color-muted)]">
                      {[
                        source.page.fileType.toUpperCase(),
                        source.page.chapter,
                        source.page.pageNumber ? `side ${source.page.pageNumber}` : undefined,
                        source.page.fileName,
                      ]
                        .filter(Boolean)
                        .join(' · ') || `ID: ${source.page.id.slice(0, 12)}`}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => navigate(`/app/library/${source.page.id}`)}>
                    <BookOpen className="size-4" />
                    Åpne kilde
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold text-[var(--color-primary)]">Forslag til videre spørsmål</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {answer.followUps.map((item) => (
            <span key={item} className="rounded bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-primary)]">
              {item}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

function FlashcardsPage({
  pages,
  flashcards,
  navigate,
}: {
  pages: Page[]
  flashcards: Flashcard[]
  navigate: (path: string) => void
}) {
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [showBack, setShowBack] = useState(false)
  const [index, setIndex] = useState(0)
  const current = flashcards[index]

  const saveManual = async () => {
    if (!front.trim() || !back.trim()) return
    await db.flashcards.add({
      id: createId('card'),
      front: front.trim(),
      back: back.trim(),
      createdAt: new Date().toISOString(),
      difficulty: 'new',
    })
    setFront('')
    setBack('')
  }

  const generateSuggestions = async () => {
    const cards = pages.flatMap((page) => suggestFlashcards(page, 2)).slice(0, 12)
    if (cards.length) await db.flashcards.bulkAdd(cards)
  }

  const rate = async (difficulty: Flashcard['difficulty']) => {
    if (!current) return
    await db.flashcards.update(current.id, { difficulty })
    setShowBack(false)
    setIndex((value) => (flashcards.length ? (value + 1) % flashcards.length : 0))
  }

  return (
    <>
      <ShellHeader
        title="Flashcards"
        eyebrow={`${flashcards.length} lokale kort`}
        action={
          <Button variant="secondary" onClick={() => navigate('/app/library')}>
            <BookOpen className="size-4" />
            Bibliotek
          </Button>
        }
      />
      <main className="grid gap-5 px-4 py-5 md:grid-cols-[1fr_0.8fr] md:px-8">
        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Repetisjon</h2>
          {current ? (
            <div className="mt-4">
              <div className="flex min-h-64 flex-col justify-center rounded-lg bg-[var(--color-bg)] p-5 text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-muted)]">
                  {showBack ? 'Bakside' : 'Forside'}
                </p>
                <p className="mt-3 text-xl font-semibold leading-8 text-[var(--color-primary)]">
                  {showBack ? current.back : current.front}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => setShowBack((value) => !value)}>
                  {showBack ? 'Vis forside' : 'Vis svar'}
                </Button>
                {showBack && (
                  <>
                    <Button variant="secondary" onClick={() => rate('easy')}>Lett</Button>
                    <Button variant="secondary" onClick={() => rate('medium')}>Middels</Button>
                    <Button variant="secondary" onClick={() => rate('hard')}>Vanskelig</Button>
                  </>
                )}
                <Button
                  variant="danger"
                  onClick={async () => {
                    await db.flashcards.delete(current.id)
                    setIndex(0)
                  }}
                >
                  <Trash2 className="size-4" />
                  Slett
                </Button>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={FileQuestion}
              title="Ingen kort ennå"
              body="Lag kort fra markert OCR-tekst eller be appen foreslå kort fra nøkkelord."
              action={<Button onClick={generateSuggestions}>Foreslå fra sider</Button>}
            />
          )}
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Nytt kort</h2>
          <div className="mt-4 grid gap-3">
            <TextInput placeholder="Forside" value={front} onChange={(event) => setFront(event.target.value)} />
            <TextArea rows={5} placeholder="Bakside" value={back} onChange={(event) => setBack(event.target.value)} />
            <Button onClick={saveManual}>
              <Plus className="size-4" />
              Lagre kort
            </Button>
            <Button variant="secondary" onClick={generateSuggestions}>
              <Sparkles className="size-4" />
              Foreslå fra arkivet
            </Button>
          </div>
        </section>
      </main>
    </>
  )
}

function SettingsPage({
  settings,
  navigate,
}: {
  settings?: Settings
  navigate: (path: string) => void
}) {
  const [message, setMessage] = useState('')
  const [storageHealth, setStorageHealth] = useState<StorageHealth>()

  useEffect(() => {
    getStorageHealth().then(setStorageHealth).catch(() => undefined)
  }, [])

  const updateSettings = async (patch: Partial<Settings>) => {
    const current = settings ?? (await ensureSettings())
    await db.settings.put({ ...current, ...patch, id: 'default' })
  }

  const importBackup = async (file?: File) => {
    if (!file) return
    try {
      await importArchiveJson(file)
      setMessage('Backup importert.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import feilet.')
    }
  }

  const deleteEverything = async () => {
    if (!confirm('Dette sletter hele KaosTilSystem på denne enheten. Har du eksportert backup?')) return
    await db.transaction('rw', [
      db.pages,
      db.subjects,
      db.collections,
      db.relations,
      db.savedQuestions,
      db.flashcards,
      db.quotes,
      db.books,
      db.bookImportBatches,
      db.bookPages,
      db.presentations,
      db.presentationSlides,
    ], async () => {
      await db.pages.clear()
      await db.subjects.clear()
      await db.collections.clear()
      await db.relations.clear()
      await db.savedQuestions.clear()
      await db.flashcards.clear()
      await db.quotes.clear()
      await db.books.clear()
      await db.bookImportBatches.clear()
      await db.bookPages.clear()
      await db.presentations.clear()
      await db.presentationSlides.clear()
    })
    setMessage('Lokale data er slettet.')
  }

  const askForPersistentStorage = async () => {
    const granted = await requestPersistentStorage()
    const health = await getStorageHealth()
    setStorageHealth(health)
    setMessage(
      granted || health.persisted
        ? 'Nettleseren har markert lagringen som mer varig der dette støttes.'
        : 'Nettleseren ga ikke persistent storage. Ta ekstra hyppig JSON-backup.',
    )
  }

  const resetShellCache = async () => {
    await resetAppShellCaches()
    setMessage('App-cache og service worker er nullstilt. Arkivet i IndexedDB er ikke slettet.')
  }

  return (
    <>
      <ShellHeader title="Innstillinger" eyebrow="Backup, PWA og personvern" />
      <main className="space-y-5 px-4 py-5 md:px-8">
        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">OCR</h2>
          <label className="mt-3 block">
            <span className="field-label">Språk</span>
            <select
              value={settings?.ocrLanguage ?? 'nor+eng'}
              onChange={(event) => updateSettings({ ocrLanguage: event.target.value })}
              className="min-h-11 w-full rounded-lg border border-black/10 bg-white px-3 text-base outline-none focus:border-[var(--color-primary)]"
            >
              <option value="nor+eng">Norsk + engelsk</option>
              <option value="nor">Norsk</option>
              <option value="eng">Engelsk</option>
            </select>
          </label>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            OCR-motor og norsk/engelsk språkdata pakkes som statiske filer i appen. Ingen cloud-OCR eller betalt API brukes.
          </p>
        </section>

        <section className="rounded-lg border border-[var(--color-secondary)] bg-[#fffaf2] p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Null skjulte kostnader</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            KaosTilSystem oppretter ingen cloud resources, API-nøkler, serverless functions, databaser, betalingssystemer eller kontoer. Hosting skal være statisk filhosting.
          </p>
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Installasjon og tilgjengelighet</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            `localhost` virker bare mens `npm run dev` kjører. For en app som alltid er tilgjengelig, bygg statisk PWA og publiser `dist/` på gratis statisk hosting.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <InfoList
              title="Bruk uten terminal"
              items={[
                'kjør npm run build',
                'deploy dist-mappen som statisk side',
                'bruk fast produksjonslenke i Safari/Chrome',
                'installer PWA på iPhone/Mac',
              ]}
            />
            <InfoList
              title="Cloudflare Pages"
              items={[
                'Framework preset: Vite',
                'Build command: npm run build',
                'Output folder: dist',
                'ikke aktiver Workers, Functions, KV, D1 eller R2',
              ]}
            />
          </div>
          <p className="mt-3 rounded-lg bg-[var(--color-bg)] p-3 text-sm leading-6 text-[var(--color-muted)]">
            Ta JSON-backup før du bytter domene eller deploy-lenke. Nettleserdata er knyttet til domenet, ikke til appnavnet.
          </p>
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Backup og eksport</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            Eksporter JSON jevnlig. Den inneholder filer, OCR-tekst, metadata, bøker, importgrupper, presentasjoner, sitater og flashcards.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={exportArchiveJson}>
              <Download className="size-4" />
              Eksporter JSON
            </Button>
            <Button variant="secondary" onClick={exportAllText}>
              <FileText className="size-4" />
              OCR som .txt
            </Button>
            <Button variant="secondary" onClick={exportMarkdown}>
              <FileText className="size-4" />
              Markdown
            </Button>
            <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-black/10 bg-white px-4 py-2 text-sm font-semibold text-[var(--color-primary)] shadow-sm">
              <Import className="size-4" />
              Importer JSON
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(event) => importBackup(event.target.files?.[0])}
              />
            </label>
          </div>
        </section>

	        <section className="rounded-lg bg-white p-4 shadow-sm">
	          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Lokal nettleserlagring</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            Bruk: {formatBytes(storageHealth?.usage)} av {formatBytes(storageHealth?.quota)}. Persistent storage:{' '}
            {storageHealth?.persisted ? 'ja' : 'nei/ukjent'}.
          </p>
	          <Button variant="secondary" className="mt-3" onClick={askForPersistentStorage}>
	            Be nettleseren beskytte lagringen
	          </Button>
          <Button variant="ghost" className="mt-3 ml-2" onClick={resetShellCache}>
            Reset app-cache
          </Button>
	        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Legg til på iPhone</h2>
          <ol className="mt-3 grid gap-2 text-sm leading-6 text-[var(--color-text)]">
            <li>1. Åpne produksjonslenken i Safari.</li>
            <li>2. Trykk Del-knappen.</li>
            <li>3. Velg Legg til på Hjem-skjerm.</li>
            <li>4. Åpne KaosTilSystem fra Hjem-skjermen.</li>
          </ol>
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Personvern og begrensninger</h2>
          <div className="mt-3 grid gap-3 text-sm leading-6 text-[var(--color-text)] md:grid-cols-2">
            <InfoList
              title="Denne gratisversjonen"
              items={[
                'bruker ingen betalt AI',
                'sender ikke bilder til ekstern AI-tjeneste',
                'lagrer data lokalt på enheten',
                'søker smart i egne sider',
                'trekker ut tekst fra PDF lokalt med pdf.js',
                'lager enkle sammendrag algoritmisk',
                'gir chat-lignende svar basert på teksttreff',
              ]}
            />
            <InfoList
              title="Men"
              items={[
                'den forstår ikke tekst like dypt som ChatGPT',
                'OCR kan være unøyaktig ved dårlige bilder',
                'data kan mistes hvis nettleserdata slettes',
                'synkronisering mellom enheter krever backend',
                'ekte AI-chat er ikke del av gratis MVP',
              ]}
            />
          </div>
        </section>

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--color-primary)]">Eksperimentell lokal AI</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
            Lokale modeller i nettleseren kan vurderes senere, men er ikke lastet inn, ikke nødvendig og ikke aktivert i MVP-en. Appen bruker søk, nøkkelord og setningsrangering.
          </p>
          <label className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-[var(--color-bg)] p-3">
            <span className="font-semibold text-[var(--color-primary)]">Vis eksperimentell lokal AI som fremtidig valg</span>
            <input
              type="checkbox"
              checked={settings?.experimentalLocalAi ?? false}
              onChange={(event) => updateSettings({ experimentalLocalAi: event.target.checked })}
              className="size-5 accent-[var(--color-primary)]"
            />
          </label>
        </section>

        <section className="rounded-lg border border-red-200 bg-red-50 p-4">
          <h2 className="font-semibold text-red-900">Lokal risiko</h2>
          <p className="mt-1 text-sm leading-6 text-red-800">
            Ikke slett Safari-nettsteddata uten backup. Da kan hele arkivet forsvinne.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="danger" onClick={deleteEverything}>
              <Trash2 className="size-4" />
              Slett alt lokalt
            </Button>
            <Button variant="secondary" onClick={() => navigate('/app')}>
              Til hjem
            </Button>
          </div>
        </section>

        {message && <p className="rounded-lg bg-[#fffaf2] p-3 text-sm text-[var(--color-muted)]">{message}</p>}
      </main>
    </>
  )
}

function InfoList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg bg-[var(--color-bg)] p-4">
      <h3 className="font-semibold text-[var(--color-primary)]">{title}</h3>
      <ul className="mt-2 space-y-1">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <Check className="mt-1 size-3.5 shrink-0 text-[var(--color-accent)]" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function isActiveNav(active: RouteName, itemName: (typeof navItems)[number]['name']) {
  return (
    active === itemName ||
    (itemName === 'library' && (active === 'detail' || active === 'bookDetail' || active === 'presentationDetail'))
  )
}

function DesktopSidebar({ active, navigate }: { active: RouteName; navigate: (path: string) => void }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-white/10 bg-[var(--color-primary)] px-3 py-5 text-white shadow-sm backdrop-blur-xl md:block">
      <button
        onClick={() => navigate('/app')}
        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-white/10"
      >
        <img src="/pwa-192.png" alt="" className="size-9 rounded-lg" />
        <div>
          <p className="font-semibold leading-tight text-white">KaosTilSystem</p>
          <p className="text-xs text-white/65">Lokalt studiearkiv</p>
        </div>
      </button>

      <nav className="mt-6 grid gap-1" aria-label="Hovednavigasjon">
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive = isActiveNav(active, item.name)
          return (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold transition ${
                isActive
                  ? 'bg-white text-[var(--color-primary)] shadow-sm'
                  : 'text-white/72 hover:bg-white/10 hover:text-white'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className="size-5" />
              {item.label}
            </button>
          )
        })}
      </nav>

      <div className="absolute inset-x-3 bottom-5 rounded-lg border border-white/15 bg-white/10 p-3 text-xs leading-5 text-white/72">
        Alt lagres lokalt. Eksporter JSON før du sletter nettleserdata.
      </div>
    </aside>
  )
}

function BottomNav({ active, navigate }: { active: RouteName; navigate: (path: string) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/95 px-2 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 backdrop-blur md:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-6 gap-1">
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive = isActiveNav(active, item.name)
          return (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              className={`flex min-h-14 flex-col items-center justify-center rounded-lg text-[10px] font-semibold transition ${
                isActive
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'text-[var(--color-muted)] hover:bg-[var(--color-bg)]'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className="mb-1 size-5" />
              {item.label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

export default App
