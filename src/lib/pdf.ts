import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface PdfExtractionResult {
  text: string
  title?: string
  author?: string
  pageCount: number
  thumbnailBlob?: Blob
}

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.78) {
  return new Promise<Blob | undefined>((resolve) =>
    canvas.toBlob((blob) => resolve(blob ?? undefined), type, quality),
  )
}

export async function extractPdf(file: File): Promise<PdfExtractionResult> {
  const data = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const lines: string[] = []

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    const pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (pageText) lines.push(`Side ${pageNumber}\n${pageText}`)
  }

  const metadata = await pdf.getMetadata().catch(() => undefined)
  const info = metadata?.info as { Title?: string; Author?: string } | undefined
  const thumbnailBlob = await renderPdfThumbnail(pdf)

  return {
    text: lines.join('\n\n'),
    title: info?.Title,
    author: info?.Author,
    pageCount: pdf.numPages,
    thumbnailBlob,
  }
}

async function renderPdfThumbnail(pdf: pdfjsLib.PDFDocumentProxy) {
  const page = await pdf.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const maxSide = 760
  const scale = Math.min(1.6, maxSide / Math.max(viewport.width, viewport.height))
  const scaledViewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(scaledViewport.width)
  canvas.height = Math.ceil(scaledViewport.height)
  const context = canvas.getContext('2d')
  if (!context) return undefined

  await page.render({ canvas, canvasContext: context, viewport: scaledViewport }).promise
  return canvasToBlob(canvas)
}
