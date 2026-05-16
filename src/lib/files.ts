import type {
  Book,
  BookImportBatch,
  BookPage,
  Collection,
  Flashcard,
  Page,
  Presentation,
  PresentationSlide,
  QuoteItem,
  Relation,
  SavedQuestion,
  Settings,
  Subject,
} from '../types'
import { db } from './db'

export async function createThumbnailBlob(file: Blob, maxSize = 760): Promise<Blob | undefined> {
  const imageUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = imageUrl
    await image.decode()

    const scale = Math.min(1, maxSize / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.drawImage(image, 0, 0, width, height)

    return await new Promise<Blob | undefined>((resolve) =>
      canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/jpeg', 0.76),
    )
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

export function downloadBlob(filename: string, data: BlobPart, type = 'text/plain;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function blobToDataUrl(blob?: Blob): Promise<string | undefined> {
  if (!blob) return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function dataUrlToBlob(dataUrl?: string): Promise<Blob | undefined> {
  if (!dataUrl) return undefined
  if (!dataUrl.startsWith('data:')) {
    throw new Error('Backupen inneholder en ugyldig filreferanse. Kun innebygde data-URL-er er tillatt.')
  }
  const response = await fetch(dataUrl)
  return response.blob()
}

type ExportPage = Omit<Page, 'imageBlob' | 'thumbnailBlob'> & {
  imageDataUrl: string
  thumbnailDataUrl?: string
}

interface ArchiveExport {
  app: 'KaosTilSystem' | 'PensumArkiv'
  exportedAt: string
  version: number
  pages: ExportPage[]
  subjects: Subject[]
  collections: Collection[]
  relations: Relation[]
  savedQuestions: SavedQuestion[]
  settings?: Settings
  flashcards: Flashcard[]
  quotes?: QuoteItem[]
  books?: Book[]
  bookImportBatches?: BookImportBatch[]
  bookPages?: BookPage[]
  presentations?: Presentation[]
  presentationSlides?: PresentationSlide[]
}

export async function exportArchiveJson() {
  const [
    pages,
    subjects,
    collections,
    relations,
    savedQuestions,
    settings,
    flashcards,
    quotes,
    books,
    bookImportBatches,
    bookPages,
    presentations,
    presentationSlides,
  ] =
    await Promise.all([
      db.pages.toArray(),
      db.subjects.toArray(),
      db.collections.toArray(),
      db.relations.toArray(),
      db.savedQuestions.toArray(),
      db.settings.get('default'),
      db.flashcards.toArray(),
      db.quotes.toArray(),
      db.books.toArray(),
      db.bookImportBatches.toArray(),
      db.bookPages.toArray(),
      db.presentations.toArray(),
      db.presentationSlides.toArray(),
    ])

  const exportPages: ExportPage[] = await Promise.all(
    pages.map(async ({ imageBlob, thumbnailBlob, ...page }) => ({
      ...page,
      imageDataUrl: (await blobToDataUrl(imageBlob)) ?? '',
      thumbnailDataUrl: await blobToDataUrl(thumbnailBlob),
    })),
  )

  const archive: ArchiveExport = {
    app: 'KaosTilSystem',
    exportedAt: new Date().toISOString(),
    version: 4,
    pages: exportPages,
    subjects,
    collections,
    relations,
    savedQuestions,
    settings,
    flashcards,
    quotes,
    books,
    bookImportBatches,
    bookPages,
    presentations,
    presentationSlides,
  }

  downloadBlob(
    `kaostilsystem-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(archive, null, 2),
    'application/json;charset=utf-8',
  )
}

export async function importArchiveJson(file: File) {
  const text = await file.text()
  const archive = JSON.parse(text) as ArchiveExport
  if (!['KaosTilSystem', 'PensumArkiv'].includes(archive.app) || !Array.isArray(archive.pages)) {
    throw new Error('Dette ser ikke ut som en KaosTilSystem-backup.')
  }

  await db.transaction(
    'rw',
    [
      db.pages,
      db.subjects,
      db.collections,
      db.relations,
      db.savedQuestions,
      db.settings,
      db.flashcards,
      db.quotes,
      db.books,
      db.bookImportBatches,
      db.bookPages,
      db.presentations,
      db.presentationSlides,
    ],
    async () => {
      for (const page of archive.pages) {
        const { imageDataUrl, thumbnailDataUrl, ...rest } = page
        const imageBlob = await dataUrlToBlob(imageDataUrl)
        if (!imageBlob) continue
        const thumbnailBlob = await dataUrlToBlob(thumbnailDataUrl)
        await db.pages.put({
          ...rest,
          fileType: rest.fileType ?? 'image',
          collection: rest.collection ?? '',
          relatedPageIds: rest.relatedPageIds ?? [],
          imageBlob,
          thumbnailBlob,
        })
      }
      await db.subjects.bulkPut(archive.subjects ?? [])
      await db.collections.bulkPut(archive.collections ?? [])
      await db.relations.bulkPut(archive.relations ?? [])
      await db.savedQuestions.bulkPut(archive.savedQuestions ?? [])
      await db.flashcards.bulkPut(archive.flashcards ?? [])
      await db.quotes.bulkPut(archive.quotes ?? [])
      await db.books.bulkPut(archive.books ?? [])
      await db.bookImportBatches.bulkPut(archive.bookImportBatches ?? [])
      await db.bookPages.bulkPut(archive.bookPages ?? [])
      await db.presentations.bulkPut(archive.presentations ?? [])
      await db.presentationSlides.bulkPut(archive.presentationSlides ?? [])
      if (archive.settings) await db.settings.put({ ...archive.settings, id: 'default' })
    },
  )
}

function quoteSourceLine(quote: QuoteItem) {
  return [
    quote.sourceTitle,
    quote.sourcePage ? `side ${quote.sourcePage}` : undefined,
    quote.sourceType.toUpperCase(),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function quotesToMarkdown(quotes: QuoteItem[]) {
  return quotes
    .map((quote) =>
      [
        `## ${quote.topic}`,
        `> ${quote.cleanedQuoteText}`,
        '',
        `Kilde: ${quoteSourceLine(quote)}`,
        quote.concepts.length ? `Begreper: ${quote.concepts.join(', ')}` : '',
        quote.tags.length ? `Tags: ${quote.tags.join(', ')}` : '',
        quote.userNotes ? `Notat: ${quote.userNotes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n---\n\n')
}

export async function exportQuotesJson(quotes?: QuoteItem[]) {
  const items = quotes ?? (await db.quotes.orderBy('createdAt').reverse().toArray())
  downloadBlob(
    `kaostilsystem-sitater-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ app: 'KaosTilSystem', exportedAt: new Date().toISOString(), quotes: items }, null, 2),
    'application/json;charset=utf-8',
  )
}

export async function exportQuotesMarkdown(quotes?: QuoteItem[]) {
  const items = quotes ?? (await db.quotes.orderBy('createdAt').reverse().toArray())
  downloadBlob(
    `kaostilsystem-sitater-${new Date().toISOString().slice(0, 10)}.md`,
    quotesToMarkdown(items),
    'text/markdown;charset=utf-8',
  )
}

export async function exportQuotesText(quotes?: QuoteItem[]) {
  const items = quotes ?? (await db.quotes.orderBy('createdAt').reverse().toArray())
  const content = items
    .map((quote) => [`"${quote.cleanedQuoteText}"`, quoteSourceLine(quote), quote.topic, ''].join('\n'))
    .join('\n')
  downloadBlob(`kaostilsystem-sitater-${new Date().toISOString().slice(0, 10)}.txt`, content)
}

export async function exportAllText() {
  const pages = await db.pages.orderBy('createdAt').toArray()
  const content = pages
    .map((page) => {
      const title = [
        page.bookTitle || 'Ukjent bok',
        page.chapter,
        page.pageNumber ? `side ${page.pageNumber}` : undefined,
      ]
        .filter(Boolean)
        .join(' - ')
      return [`# ${title}`, page.cleanedText || page.rawText || '', ''].join('\n\n')
    })
    .join('\n')

  downloadBlob(`kaostilsystem-tekst-${new Date().toISOString().slice(0, 10)}.txt`, content)
}

export async function exportMarkdown() {
  const pages = await db.pages.orderBy('createdAt').toArray()
  const content = pages
    .map((page) => {
      const tags = page.tags.length ? `\nTags: ${page.tags.join(', ')}` : ''
      return [
        `## ${page.bookTitle || page.subject || page.fileName || 'Lagret fil'}`,
        page.fileName ? `Fil: ${page.fileName}` : '',
        page.fileType ? `Type: ${page.fileType}` : '',
        page.collection ? `Samling: ${page.collection}` : '',
        page.chapter ? `Kapittel: ${page.chapter}` : '',
        page.pageNumber ? `Side: ${page.pageNumber}` : '',
        tags,
        page.summary ? `\n**Sammendrag:** ${page.summary}` : '',
        page.keyTerms.length ? `\n**Nøkkelord:** ${page.keyTerms.join(', ')}` : '',
        '\n### OCR-tekst',
        page.cleanedText || page.rawText,
      ]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n\n---\n\n')

  downloadBlob(`kaostilsystem-utdrag-${new Date().toISOString().slice(0, 10)}.md`, content)
}
