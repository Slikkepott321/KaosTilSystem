export type OcrStatus = 'pending' | 'processing' | 'done' | 'failed' | 'manual'

export type ThemeName = 'light' | 'system'

export type ArchiveFileType = 'image' | 'pdf' | 'text' | 'note'

export type ImportKind = 'book-pages' | 'presentation' | 'file'

export interface Page {
  id: string
  imageBlob: Blob
  thumbnailBlob?: Blob
  fileName?: string
  fileType: ArchiveFileType
  mimeType?: string
  pageCount?: number
  createdAt: string
  updatedAt: string
  subject: string
  bookTitle: string
  chapter: string
  collection: string
  pageNumber?: number
  tags: string[]
  note: string
  ocrStatus: OcrStatus
  rawText: string
  cleanedText: string
  summary: string
  keyTerms: string[]
  headings: string[]
  wordCount: number
  ocrConfidence?: number
  autoTitle?: string
  relatedPageIds: string[]
  importKind?: ImportKind
  bookId?: string
  bookBatchId?: string
  presentationId?: string
  pageOrder?: number
  sourceGroupTitle?: string
}

export interface Book {
  id: string
  title: string
  author: string
  edition?: string
  year?: string
  subjectId?: string
  subjectName: string
  createdAt: string
  updatedAt: string
}

export interface BookImportBatch {
  id: string
  bookId: string
  chapter: string
  title: string
  createdAt: string
  pageCount: number
  note?: string
}

export interface BookPage {
  id: string
  bookId: string
  batchId: string
  imageId: string
  itemId: string
  pageNumber?: number
  pageOrder: number
  chapter: string
  ocrText: string
  summary: string
  createdAt: string
}

export interface Presentation {
  id: string
  title: string
  subjectId?: string
  subjectName: string
  sourceType: ArchiveFileType | 'mixed'
  createdAt: string
  updatedAt: string
  slideCount: number
  summary: string
  week?: string
}

export interface PresentationSlide {
  id: string
  presentationId: string
  itemId: string
  slideNumber: number
  ocrText: string
  summary: string
}

export interface Subject {
  id: string
  name: string
  color: string
  createdAt: string
}

export interface Collection {
  id: string
  name: string
  color: string
  createdAt: string
}

export interface Relation {
  id: string
  sourcePageId: string
  targetPageId: string
  relationType: 'shared-keyword' | 'same-book' | 'manual'
  weight: number
  createdAt: string
}

export interface SavedQuestion {
  id: string
  question: string
  answer: string
  sourcePageIds: string[]
  createdAt: string
}

export interface Settings {
  id: 'default'
  ocrLanguage: string
  theme: ThemeName
  dataVersion: number
  experimentalLocalAi: boolean
}

export interface Flashcard {
  id: string
  front: string
  back: string
  sourcePageId?: string
  createdAt: string
  difficulty: 'new' | 'easy' | 'medium' | 'hard'
}

export interface QuoteItem {
  id: string
  sourceItemId: string
  sourceTitle: string
  sourceSubject?: string
  sourceBook?: string
  quoteText: string
  cleanedQuoteText: string
  summary: string
  topic: string
  subtopic?: string
  tags: string[]
  concepts: string[]
  relevanceScore: number
  confidenceScore: number
  createdAt: string
  updatedAt: string
  sourcePage?: number
  sourceType: ArchiveFileType
  wordCount: number
  isFavorite: boolean
  isHidden: boolean
  userNotes?: string
  fingerprint: string
}

export interface AskSource {
  page: Page
  score: number
  excerpts: string[]
}

export interface AskAnswer {
  foundEnough: boolean
  shortFinding: string
  bullets: string[]
  excerpts: Array<{
    pageId: string
    text: string
    sourceLabel: string
  }>
  sources: AskSource[]
  commonTerms: string[]
  groupedBooks: Array<{
    label: string
    count: number
  }>
  reflections: string[]
  followUps: string[]
  answerText: string
}
