import type { ArchiveFileType, ImportKind, Page } from '../types'
import { createId } from './db'
import { createThumbnailBlob } from './files'
import { extractPdf } from './pdf'
import { analyzePageText } from './textAnalysis'

export interface ImportMetadata {
  subject: string
  bookTitle: string
  chapter: string
  collection: string
  pageNumber?: number
  tags: string[]
  note: string
  importKind?: ImportKind
  bookId?: string
  bookBatchId?: string
  presentationId?: string
  pageOrder?: number
  sourceGroupTitle?: string
}

export function getArchiveFileType(file: File): ArchiveFileType {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return 'pdf'
  if (
    file.type.startsWith('text/') ||
    /\.(txt|md|markdown)$/i.test(file.name)
  ) {
    return 'text'
  }
  return 'text'
}

export async function createAnalyzedPageFromFile(file: File, metadata: ImportMetadata) {
  const fileType = getArchiveFileType(file)
  const now = new Date().toISOString()
  const basePage: Page = {
    id: createId('page'),
    imageBlob: file,
    fileName: file.name,
    fileType,
    mimeType: file.type,
    createdAt: now,
    updatedAt: now,
    subject: metadata.subject.trim(),
    bookTitle: metadata.bookTitle.trim(),
    chapter: metadata.chapter.trim(),
    collection: metadata.collection.trim(),
    pageNumber: metadata.pageNumber,
    tags: metadata.tags,
    note: metadata.note.trim(),
    ocrStatus: fileType === 'image' ? 'pending' : 'done',
    rawText: '',
    cleanedText: '',
    summary: '',
    keyTerms: [],
    headings: [],
    wordCount: 0,
	    relatedPageIds: [],
	    importKind: metadata.importKind ?? 'file',
	    bookId: metadata.bookId,
	    bookBatchId: metadata.bookBatchId,
	    presentationId: metadata.presentationId,
	    pageOrder: metadata.pageOrder ?? 0,
	    sourceGroupTitle: metadata.sourceGroupTitle,
	  }

  if (fileType === 'image') {
    return {
      ...basePage,
      thumbnailBlob: await createThumbnailBlob(file),
    }
  }

  const extracted =
    fileType === 'pdf'
      ? await extractPdf(file)
      : { text: await file.text(), title: undefined, pageCount: undefined, thumbnailBlob: undefined }
  const analysis = analyzePageText(extracted.text)

  return {
    ...basePage,
    bookTitle: basePage.bookTitle || extracted.title || file.name.replace(/\.[^.]+$/, ''),
    thumbnailBlob: extracted.thumbnailBlob,
    pageCount: extracted.pageCount,
    rawText: extracted.text,
    cleanedText: analysis.cleanedText,
    headings: analysis.headings,
    keyTerms: analysis.keyTerms,
    summary: analysis.summary,
    wordCount: analysis.wordCount,
    autoTitle: analysis.autoTitle,
    pageNumber: basePage.pageNumber ?? analysis.pageNumber,
  }
}

export function findRelatedPages(page: Page, allPages: Page[], limit = 6) {
  const keyTerms = new Set(page.keyTerms)
  return allPages
    .filter((candidate) => candidate.id !== page.id)
    .map((candidate) => {
      const sharedTerms = candidate.keyTerms.filter((term) => keyTerms.has(term))
      const sameBook = page.bookTitle && page.bookTitle === candidate.bookTitle ? 2 : 0
      const sameCollection = page.collection && page.collection === candidate.collection ? 1.5 : 0
      return {
        id: candidate.id,
        score: sharedTerms.length + sameBook + sameCollection,
      }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.id)
}
