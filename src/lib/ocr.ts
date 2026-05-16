import { createWorker, OEM } from 'tesseract.js'

export interface OcrProgress {
  status: string
  progress: number
}

export type TesseractWorkerInstance = Awaited<ReturnType<typeof createWorker>>

export async function createOcrWorker(
  language: string,
  onProgress: (progress: OcrProgress) => void,
) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  return createWorker(language || 'eng', OEM.DEFAULT, {
    workerPath: `${base}/tesseract/worker.min.js`,
    corePath: `${base}/tesseract/core`,
    langPath: `${base}/tessdata`,
    logger: (message) => {
      onProgress({
        status: message.status,
        progress: Math.round((message.progress || 0) * 100),
      })
    },
  })
}
