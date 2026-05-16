import Dexie, { type Table } from 'dexie'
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

export class KaosTilSystemDatabase extends Dexie {
  pages!: Table<Page, string>
  subjects!: Table<Subject, string>
  collections!: Table<Collection, string>
  relations!: Table<Relation, string>
  savedQuestions!: Table<SavedQuestion, string>
  settings!: Table<Settings, string>
  flashcards!: Table<Flashcard, string>
  quotes!: Table<QuoteItem, string>
  books!: Table<Book, string>
  bookImportBatches!: Table<BookImportBatch, string>
  bookPages!: Table<BookPage, string>
  presentations!: Table<Presentation, string>
  presentationSlides!: Table<PresentationSlide, string>

  constructor() {
    super('KaosTilSystem')
    this.version(1).stores({
      pages:
        'id, createdAt, updatedAt, subject, bookTitle, chapter, pageNumber, *tags, ocrStatus',
      subjects: 'id, name, color, createdAt',
      savedQuestions: 'id, createdAt',
      settings: 'id',
      flashcards: 'id, sourcePageId, createdAt, difficulty',
    })
    this.version(2)
      .stores({
        pages:
          'id, createdAt, updatedAt, subject, bookTitle, chapter, collection, fileType, pageNumber, *tags, ocrStatus',
        subjects: 'id, name, color, createdAt',
        collections: 'id, name, color, createdAt',
        relations: 'id, sourcePageId, targetPageId, relationType, weight, createdAt',
        savedQuestions: 'id, createdAt',
        settings: 'id',
        flashcards: 'id, sourcePageId, createdAt, difficulty',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<Page, string>('pages')
          .toCollection()
          .modify((page) => {
            page.fileType ??= 'image'
            page.collection ??= ''
            page.relatedPageIds ??= []
          })
      })
    this.version(3).stores({
      pages:
        'id, createdAt, updatedAt, subject, bookTitle, chapter, collection, fileType, pageNumber, *tags, ocrStatus',
      subjects: 'id, name, color, createdAt',
      collections: 'id, name, color, createdAt',
      relations: 'id, sourcePageId, targetPageId, relationType, weight, createdAt',
      savedQuestions: 'id, createdAt',
      settings: 'id',
      flashcards: 'id, sourcePageId, createdAt, difficulty',
      quotes:
        'id, sourceItemId, sourceTitle, sourceSubject, sourceBook, topic, sourceType, sourcePage, relevanceScore, confidenceScore, createdAt, updatedAt, isFavorite, isHidden, *tags, *concepts, fingerprint',
    })
    this.version(4)
      .stores({
        pages:
          'id, createdAt, updatedAt, subject, bookTitle, chapter, collection, fileType, importKind, bookId, bookBatchId, presentationId, pageOrder, pageNumber, *tags, ocrStatus',
        subjects: 'id, name, color, createdAt',
        collections: 'id, name, color, createdAt',
        relations: 'id, sourcePageId, targetPageId, relationType, weight, createdAt',
        savedQuestions: 'id, createdAt',
        settings: 'id',
        flashcards: 'id, sourcePageId, createdAt, difficulty',
        quotes:
          'id, sourceItemId, sourceTitle, sourceSubject, sourceBook, topic, sourceType, sourcePage, relevanceScore, confidenceScore, createdAt, updatedAt, isFavorite, isHidden, *tags, *concepts, fingerprint',
        books: 'id, title, author, subjectId, subjectName, createdAt, updatedAt',
        bookImportBatches: 'id, bookId, chapter, title, createdAt, pageCount',
        bookPages: 'id, bookId, batchId, imageId, itemId, pageNumber, pageOrder, chapter, createdAt',
        presentations: 'id, title, subjectId, subjectName, sourceType, createdAt, updatedAt, slideCount',
        presentationSlides: 'id, presentationId, itemId, slideNumber',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<Page, string>('pages')
          .toCollection()
          .modify((page) => {
            page.importKind ??= 'file'
            page.pageOrder ??= 0
          })
      })
  }
}

export const db = new KaosTilSystemDatabase()

export const createId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`

export async function ensureSettings() {
  const existing = await db.settings.get('default')
  if (existing) return existing

  const settings: Settings = {
    id: 'default',
    ocrLanguage: 'nor+eng',
    theme: 'light',
    dataVersion: 1,
    experimentalLocalAi: false,
  }
  await db.settings.put(settings)
  return settings
}

export async function ensureCollection(name: string) {
  const trimmed = name.trim()
  if (!trimmed) return

  const existing = await db.collections.where('name').equalsIgnoreCase(trimmed).first()
  if (existing) return existing

  const colors = ['#123C3C', '#4F8A6D', '#7A5C39', '#415A77', '#8A5A44']
  const count = await db.collections.count()
  const collection: Collection = {
    id: createId('collection'),
    name: trimmed,
    color: colors[count % colors.length],
    createdAt: new Date().toISOString(),
  }
  await db.collections.add(collection)
  return collection
}

export async function ensureSubject(name: string) {
  const trimmed = name.trim()
  if (!trimmed) return

  const existing = await db.subjects.where('name').equalsIgnoreCase(trimmed).first()
  if (existing) return existing

  const colors = ['#123C3C', '#4F8A6D', '#7A5C39', '#415A77', '#8A5A44']
  const count = await db.subjects.count()
  const subject: Subject = {
    id: createId('subject'),
    name: trimmed,
    color: colors[count % colors.length],
    createdAt: new Date().toISOString(),
  }
  await db.subjects.add(subject)
  return subject
}

function normalizeTitle(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

export async function findOrCreateBook(input: {
  title: string
  author?: string
  edition?: string
  year?: string
  subjectName: string
  subjectId?: string
}) {
  const title = input.title.trim()
  const author = input.author?.trim() ?? ''
  const titleKey = normalizeTitle(title)
  const authorKey = normalizeTitle(author)
  const existing = (await db.books.toArray()).find(
    (book) =>
      normalizeTitle(book.title) === titleKey &&
      normalizeTitle(book.author ?? '') === authorKey,
  )
  if (existing) return existing

  const now = new Date().toISOString()
  const book: Book = {
    id: createId('book'),
    title,
    author,
    edition: input.edition?.trim(),
    year: input.year?.trim(),
    subjectId: input.subjectId,
    subjectName: input.subjectName.trim() || 'Annet',
    createdAt: now,
    updatedAt: now,
  }
  await db.books.add(book)
  return book
}
