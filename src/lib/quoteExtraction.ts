import type { Page, QuoteItem } from '../types'
import { createId, db } from './db'
import {
  cleanText,
  extractKeyTerms,
  isDisplayTerm,
  scoreSentenceAgainstTerms,
  splitSentences,
  tokenize,
} from './textAnalysis'

interface QuoteCandidate {
  text: string
  cleanedText: string
  score: number
  confidence: number
  topic: string
  subtopic?: string
  concepts: string[]
  tags: string[]
  summary: string
  fingerprint: string
}

const isQuoteCandidate = (candidate: QuoteCandidate | undefined): candidate is QuoteCandidate =>
  Boolean(candidate)

const TOPIC_RULES = [
  {
    topic: 'Barns lek',
    terms: ['lek', 'leken', 'leke', 'rollelek', 'symbolsk lek', 'fantasilek', 'sosial lek'],
  },
  {
    topic: 'Sosial læring',
    terms: ['sosial', 'samspill', 'fellesskap', 'deltakelse', 'sosial læring', 'praksisfellesskap'],
  },
  {
    topic: 'Estetiske læringsprosesser',
    terms: ['estetisk', 'estetiske', 'sans', 'sanselig', 'uttrykk', 'kunst', 'skapende', 'meningsskaping'],
  },
  {
    topic: 'Voksenrollen',
    terms: ['voksen', 'voksenrollen', 'pedagog', 'lærer', 'veileder', 'støtte', 'tilrettelegge'],
  },
  {
    topic: 'Tilknytning',
    terms: ['tilknytning', 'trygghet', 'omsorg', 'relasjon', 'trygg base', 'nærhet'],
  },
  {
    topic: 'Språkutvikling',
    terms: ['språk', 'språkutvikling', 'kommunikasjon', 'begrep', 'begreper', 'samtale'],
  },
  {
    topic: 'Observasjon',
    terms: ['observasjon', 'observere', 'dokumentasjon', 'vurdering', 'kartlegging'],
  },
  {
    topic: 'Læringsmiljø',
    terms: ['læringsmiljø', 'miljø', 'rammer', 'barnehage', 'klasse', 'fellesskap'],
  },
] as const

const DEFINITION_PATTERNS = [
  /\b(er|betyr|innebærer|omfatter|handler om|viser til|kjennetegnes av)\b/i,
  /\bkan forstås som\b/i,
  /\bkan beskrives som\b/i,
  /\bkan ses som\b/i,
  /\bblir forstått som\b/i,
]

const REFLECTION_PATTERNS = [
  /\b(viktig fordi|betydning for|bidrar til|fører til|henger sammen med)\b/i,
  /\b(samtidig|derimot|likevel|i motsetning til|på den ene siden)\b/i,
  /\b(forutsetter|påvirker|utvikler|støtter|skaper)\b/i,
]

function titleForPage(page: Page) {
  return page.bookTitle || page.autoTitle || page.fileName || page.subject || 'Lagret dokument'
}

export function quoteFingerprint(text: string) {
  return tokenize(text).map((word) => word.replace(/(ene|er|en|et|a|e)$/u, '')).join(' ')
}

export function quoteSimilarity(a: string, b: string) {
  const aTokens = new Set(tokenize(a))
  const bTokens = new Set(tokenize(b))
  if (!aTokens.size || !bTokens.size) return 0
  const intersection = [...aTokens].filter((token) => bTokens.has(token)).length
  const union = new Set([...aTokens, ...bTokens]).size
  return intersection / union
}

function hasBadOcrShape(sentence: string) {
  const compact = sentence.trim()
  const words = compact.split(/\s+/)
  const letters = compact.match(/\p{L}/gu)?.length ?? 0
  const strange = compact.match(/[^\p{L}\p{N}\s.,;:!?()[\]«»"'%/-]/gu)?.length ?? 0
  const veryShortWords = words.filter((word) => word.length <= 2).length
  if (letters < 45) return true
  if (strange / Math.max(compact.length, 1) > 0.08) return true
  if (veryShortWords / Math.max(words.length, 1) > 0.42) return true
  if (/\b(side|kapittel|figur|tabell)\s+\d+\b/i.test(compact) && words.length < 14) return true
  return false
}

function informationDensity(sentence: string) {
  const words = tokenize(sentence)
  if (!words.length) return 0
  const unique = new Set(words).size
  const longAcademicWords = words.filter((word) => /(ing|het|skap|sjon|logi|itet|else|asjon)$/u.test(word)).length
  return unique / words.length + longAcademicWords / Math.max(words.length, 1)
}

function patternScore(sentence: string) {
  const definition = DEFINITION_PATTERNS.some((pattern) => pattern.test(sentence)) ? 4.5 : 0
  const reflection = REFLECTION_PATTERNS.some((pattern) => pattern.test(sentence)) ? 3 : 0
  return definition + reflection
}

function repeatedConcepts(allPages: Page[]) {
  const counts = new Map<string, number>()
  for (const page of allPages) {
    for (const term of new Set(page.keyTerms.filter(isDisplayTerm))) {
      counts.set(term, (counts.get(term) ?? 0) + 1)
    }
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([term]) => term))
}

function topicFor(text: string, concepts: string[], page: Page) {
  const haystack = `${text} ${concepts.join(' ')} ${page.headings.join(' ')} ${page.subject}`.toLowerCase()
  const scored = TOPIC_RULES.map((rule) => ({
    topic: rule.topic,
    score: rule.terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0),
  })).sort((a, b) => b.score - a.score)

  if (scored[0]?.score > 0) return scored[0].topic
  const phrase = concepts.find((term) => term.includes(' ')) ?? concepts[0] ?? page.collection ?? page.subject
  return phrase ? `${phrase[0].toUpperCase()}${phrase.slice(1)}` : 'Faglig sitat'
}

function summarizeQuote(topic: string, concepts: string[]) {
  const focus = concepts.slice(0, 2).join(' og ')
  if (focus) return `Sitatet kan brukes som støtte for ${topic.toLowerCase()}, særlig knyttet til ${focus}.`
  return `Sitatet kan brukes som faglig støtte for ${topic.toLowerCase()}.`
}

function scoreCandidate(
  sentence: string,
  index: number,
  page: Page,
  pageTerms: string[],
  repeatedTerms: Set<string>,
) {
  const words = tokenize(sentence)
  const lengthPenalty = words.length < 10 || words.length > 62 ? -5 : 0
  const repeatedHits = pageTerms.filter((term) => repeatedTerms.has(term) && sentence.toLowerCase().includes(term)).length
  const headingBonus = page.headings.some((heading) =>
    tokenize(heading).some((term) => words.includes(term)),
  )
    ? 2.5
    : 0
  const earlyBonus = index < 8 ? 0.8 : 0
  const density = informationDensity(sentence)
  const localScore = scoreSentenceAgainstTerms(sentence, pageTerms, page.headings)

  return (
    localScore +
    patternScore(sentence) +
    repeatedHits * 1.8 +
    headingBonus +
    earlyBonus +
    density * 4 +
    Math.min(words.length / 16, 2) +
    lengthPenalty
  )
}

function makeCandidate(
  sentence: string,
  index: number,
  page: Page,
  repeatedTerms: Set<string>,
): QuoteCandidate | undefined {
  const cleanedText = cleanText(sentence).replace(/^[-–•\s]+/u, '').trim()
  const words = tokenize(cleanedText)
  if (words.length < 9 || words.length > 70 || hasBadOcrShape(cleanedText)) return undefined

  const pageTerms = page.keyTerms.filter(isDisplayTerm)
  const score = scoreCandidate(cleanedText, index, page, pageTerms, repeatedTerms)
  if (score < 8.5) return undefined

  const concepts = extractKeyTerms(cleanedText, page.headings, 6, pageTerms).filter(isDisplayTerm)
  if (concepts.length < 1) return undefined
  const topic = topicFor(cleanedText, concepts, page)
  const confidence = Math.max(0.35, Math.min(0.98, score / 24))

  return {
    text: cleanedText,
    cleanedText,
    score: Number(score.toFixed(2)),
    confidence: Number(confidence.toFixed(2)),
    topic,
    subtopic: concepts.find((term) => term !== topic.toLowerCase()),
    concepts,
    tags: [...new Set([topic, ...concepts].filter(isDisplayTerm))].slice(0, 8),
    summary: summarizeQuote(topic, concepts),
    fingerprint: quoteFingerprint(cleanedText),
  }
}

export function extractQuotesFromPage(page: Page, allPages: Page[] = [page], limit = 8): QuoteCandidate[] {
  if (!page.cleanedText.trim()) return []
  const seen = new Set<string>()
  const repeatedTerms = repeatedConcepts(allPages)
  return splitSentences(page.cleanedText)
    .map((sentence, index) => makeCandidate(sentence, index, page, repeatedTerms))
    .filter(isQuoteCandidate)
    .sort((a, b) => b.score - a.score)
    .filter((candidate) => {
      const fingerprint = candidate.fingerprint
      if (!fingerprint || seen.has(fingerprint)) return false
      const duplicate = [...seen].some((existing) => quoteSimilarity(existing, fingerprint) > 0.82)
      if (duplicate) return false
      seen.add(fingerprint)
      return true
    })
    .slice(0, limit)
}

function toQuoteItem(candidate: QuoteCandidate, page: Page, existing?: QuoteItem): QuoteItem {
  const now = new Date().toISOString()
  return {
    id: existing?.id ?? createId('quote'),
    sourceItemId: page.id,
    sourceTitle: titleForPage(page),
    sourceSubject: page.subject,
    sourceBook: page.bookTitle,
    quoteText: candidate.text,
    cleanedQuoteText: candidate.cleanedText,
    summary: candidate.summary,
    topic: candidate.topic,
    subtopic: candidate.subtopic,
    tags: existing?.tags?.length ? [...new Set([...existing.tags, ...candidate.tags])].slice(0, 12) : candidate.tags,
    concepts: candidate.concepts,
    relevanceScore: candidate.score,
    confidenceScore: candidate.confidence,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    sourcePage: page.pageNumber,
    sourceType: page.fileType,
    wordCount: tokenize(candidate.cleanedText).length,
    isFavorite: existing?.isFavorite ?? false,
    isHidden: existing?.isHidden ?? false,
    userNotes: existing?.userNotes ?? '',
    fingerprint: candidate.fingerprint,
  }
}

export async function upsertQuotesForPage(page: Page, allPages?: Page[]) {
  if (!page.cleanedText.trim()) return []
  const pages = allPages?.length ? allPages : await db.pages.toArray()
  const candidates = extractQuotesFromPage(page, pages)
  const existingForPage = await db.quotes.where('sourceItemId').equals(page.id).toArray()
  const allQuotes = await db.quotes.toArray()
  const touched = new Set<string>()
  const saved: QuoteItem[] = []

  for (const candidate of candidates) {
    const samePageMatch = existingForPage.find(
      (quote) =>
        quote.fingerprint === candidate.fingerprint ||
        quoteSimilarity(quote.cleanedQuoteText, candidate.cleanedText) > 0.86,
    )
    const otherPageDuplicate = allQuotes.find(
      (quote) =>
        quote.sourceItemId !== page.id &&
        !quote.isHidden &&
        quoteSimilarity(quote.cleanedQuoteText, candidate.cleanedText) > 0.9,
    )
    if (otherPageDuplicate) continue

    const quote = toQuoteItem(candidate, page, samePageMatch)
    await db.quotes.put(quote)
    touched.add(quote.id)
    saved.push(quote)
  }

  const stale = existingForPage.filter(
    (quote) => !touched.has(quote.id) && !quote.isFavorite && !quote.userNotes?.trim(),
  )
  if (stale.length) await db.quotes.bulkDelete(stale.map((quote) => quote.id))

  return saved
}
