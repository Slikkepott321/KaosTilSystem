import type { Flashcard, Page } from '../types'
import { createId } from './db'

export const STOPWORDS = new Set([
  'ad',
  'af',
  'aldrig',
  'aldri',
  'alle',
  'alltid',
  'alt',
  'andre',
  'annen',
  'annet',
  'at',
  'av',
  'bare',
  'begge',
  'ble',
  'blei',
  'bli',
  'blir',
  'blitt',
  'bort',
  'bra',
  'både',
  'da',
  'de',
  'deg',
  'dei',
  'deim',
  'deira',
  'deires',
  'dem',
  'den',
  'denne',
  'der',
  'dere',
  'deres',
  'det',
  'dette',
  'di',
  'din',
  'disse',
  'ditt',
  'du',
  'eg',
  'ein',
  'eit',
  'eller',
  'ellers',
  'en',
  'enn',
  'er',
  'et',
  'ett',
  'etter',
  'fordi',
  'for',
  'fra',
  'før',
  'få',
  'gå',
  'ha',
  'hadde',
  'han',
  'hans',
  'har',
  'hatt',
  'henne',
  'hennes',
  'her',
  'hjå',
  'ho',
  'hos',
  'hun',
  'hva',
  'hvem',
  'hver',
  'hvilke',
  'hvilken',
  'hvis',
  'hvor',
  'hvordan',
  'hvorfor',
  'i',
  'ikkje',
  'ikke',
  'ingen',
  'inni',
  'ja',
  'jeg',
  'kan',
  'kom',
  'korleis',
  'kva',
  'kvar',
  'kven',
  'kvi',
  'kun',
  'kunne',
  'lage',
  'lag',
  'langt',
  'litt',
  'man',
  'mange',
  'med',
  'meg',
  'meget',
  'mellom',
  'men',
  'mens',
  'mer',
  'mest',
  'mi',
  'min',
  'mitt',
  'mot',
  'mykje',
  'mye',
  'ned',
  'nei',
  'no',
  'noe',
  'noen',
  'nok',
  'nå',
  'når',
  'og',
  'også',
  'om',
  'opp',
  'oss',
  'over',
  'på',
  'seg',
  'selv',
  'si',
  'siden',
  'sier',
  'sin',
  'sine',
  'sist',
  'sitt',
  'sjøl',
  'skal',
  'skulle',
  'slik',
  'som',
  'så',
  'sånn',
  'til',
  'ut',
  'uten',
  'var',
  'ved',
  'verdt',
  'vi',
  'vil',
  'ville',
  'vore',
  'vors',
  'være',
  'vært',
  'vår',
  'å',
  'the',
  'and',
  'with',
  'that',
  'this',
  'from',
  'are',
  'was',
  'were',
  'has',
  'have',
  'not',
  'you',
  'your',
])

export const DOCUMENT_NOISE_WORDS = new Set([
  'arkiv',
  'avsnitt',
  'bilde',
  'bildet',
  'bilder',
  'boka',
  'boken',
  'bok',
  'chapter',
  'dokument',
  'eksempel',
  'eksempler',
  'eksamen',
  'figur',
  'figurer',
  'file',
  'fil',
  'filer',
  'illustrasjon',
  'illustrasjoner',
  'kapittel',
  'kilde',
  'kilder',
  'notat',
  'notater',
  'ocr',
  'oppgave',
  'oppgaver',
  'page',
  'pensum',
  'pdf',
  'punkt',
  'punkter',
  'sammendrag',
  'seksjon',
  'side',
  'sider',
  'sidene',
  'sidetall',
  'skjermbilde',
  'spørsmål',
  'student',
  'studenter',
  'tabell',
  'tabeller',
  'tekst',
  'teksten',
  'tekster',
  'utdrag',
])

const WEAK_SINGLE_TERMS = new Set([
  'estetiske',
  'faglige',
  'lokale',
  'mulige',
  'relevante',
  'sentrale',
  'ulike',
  'viktige',
])

const CANONICAL_TERMS = new Map<string, string>([
  ['barn', 'barn'],
  ['barna', 'barn'],
  ['barnet', 'barn'],
  ['barnets', 'barn'],
  ['barnas', 'barn'],
  ['vaksen', 'voksen'],
  ['vaksne', 'voksen'],
  ['voksen', 'voksen'],
  ['voksne', 'voksen'],
  ['voksenrollen', 'voksenrollen'],
  ['pedagog', 'pedagogikk'],
  ['pedagoger', 'pedagogikk'],
  ['pedagogisk', 'pedagogikk'],
  ['pedagogiske', 'pedagogikk'],
  ['pedagogikk', 'pedagogikk'],
  ['didaktisk', 'didaktikk'],
  ['didaktiske', 'didaktikk'],
  ['didaktikk', 'didaktikk'],
  ['estetisk', 'estetikk'],
  ['estetiske', 'estetikk'],
  ['estetikk', 'estetikk'],
  ['språket', 'språk'],
  ['språkets', 'språk'],
  ['språklig', 'språk'],
  ['språklige', 'språk'],
  ['språkutviklingen', 'språkutvikling'],
  ['leiken', 'lek'],
  ['leken', 'lek'],
  ['leker', 'lek'],
  ['leke', 'lek'],
  ['læring', 'læring'],
  ['læringen', 'læring'],
  ['læringsprosesser', 'læringsprosess'],
  ['læringsprosessen', 'læringsprosess'],
  ['tilknytningen', 'tilknytning'],
  ['relasjonen', 'relasjon'],
  ['relasjoner', 'relasjon'],
])

export function cleanText(rawText: string) {
  return rawText
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/([a-zæøå])-?\n([a-zæøå])/gi, '$1$2')
    .replace(/\n(?=[a-zæøå])/gi, ' ')
    .trim()
}

function normalizeWord(word: string) {
  return word
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}-]/gu, '')
    .replace(/^-+|-+$/g, '')
}

function looksLikeOcrNoise(word: string) {
  if (/^\d+$/.test(word)) return true
  if (/^[ivxlcdm]+$/i.test(word)) return true
  if (/^(.)\1{2,}$/.test(word)) return true
  if (/^[a-zæøå]\d+$|^\d+[a-zæøå]$/iu.test(word)) return true
  return false
}

function canonicalizeWord(word: string) {
  if (CANONICAL_TERMS.has(word)) return CANONICAL_TERMS.get(word)!
  if (word.length <= 5) return word

  const stripped = word
    .replace(/(hetene|heten|elser|elsen|inger|ingen|ende)$/u, '')
    .replace(/(ene|ane|ers|er|en|et|a|e)$/u, '')

  return CANONICAL_TERMS.get(stripped) ?? stripped
}

export function isUsefulTerm(term: string, options: { allowWeakSingle?: boolean } = {}) {
  const normalized = canonicalizeWord(normalizeWord(term))
  if (normalized.length < 3) return false
  if (looksLikeOcrNoise(normalized)) return false
  if (STOPWORDS.has(normalized) || DOCUMENT_NOISE_WORDS.has(normalized)) return false
  if (!options.allowWeakSingle && WEAK_SINGLE_TERMS.has(normalized)) return false
  return true
}

export function isDisplayTerm(term: string) {
  const words = tokenize(term)
  if (!words.length) return false
  if (words.length === 1) return isUsefulTerm(words[0])
  return words.some((word) => isUsefulTerm(word))
}

export function tokenize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map(normalizeWord)
    .map(canonicalizeWord)
    .filter((word) => isUsefulTerm(word, { allowWeakSingle: true }))
}

export function splitSentences(text: string) {
  return cleanText(text)
    .split(/(?<=[.!?])\s+|\n+/g)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 35 && sentence.split(/\s+/).length > 6)
}

export function extractHeadings(rawText: string) {
  const lines = rawText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 4 && line.length <= 90)

  const seen = new Set<string>()
  return lines
    .filter((line) => {
      if (/[.!?]$/.test(line)) return false
      if (/^\d+$/.test(line)) return false
      const letters = line.replace(/[^\p{L}]/gu, '')
      if (letters.length < 3) return false
      const uppercase = [...letters].filter((char) => char === char.toUpperCase()).length
      const uppercaseShare = uppercase / letters.length
      const looksTitleLike = /^[A-ZÆØÅ0-9][\p{L}\p{N}\s:,-]+$/u.test(line)
      return uppercaseShare > 0.35 || looksTitleLike
    })
    .filter((line) => {
      const key = line.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 8)
}

export function extractPageNumber(rawText: string) {
  const explicit = rawText.match(/\b(?:side|s\.|page)\s*[:.]?\s*(\d{1,4})\b/i)
  if (explicit) return Number(explicit[1])

  const lines = rawText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const edgeLines = [...lines.slice(0, 4), ...lines.slice(-4)]
  const numeric = edgeLines
    .map((line) => line.match(/^\D*(\d{1,4})\D*$/))
    .find((match) => match && Number(match[1]) > 0)

  return numeric ? Number(numeric[1]) : undefined
}

function addCandidate(candidates: Map<string, number>, term: string, score: number) {
  const cleanTerm = term
    .split(/\s+/)
    .map(normalizeWord)
    .map(canonicalizeWord)
    .filter(Boolean)
    .join(' ')
  if (!cleanTerm || !isDisplayTerm(cleanTerm)) return
  candidates.set(cleanTerm, (candidates.get(cleanTerm) ?? 0) + score)
}

function collectPhraseCandidates(text: string, candidates: Map<string, number>, weight = 1) {
  const chunks = cleanText(text)
    .split(/(?<=[.!?])\s+|\n+|[;:]/g)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 3)

  for (const sentence of chunks.slice(0, 100)) {
    const words = tokenize(sentence)
    for (let index = 0; index < words.length - 1; index += 1) {
      const pair = words.slice(index, index + 2)
      if (pair.every((word) => isUsefulTerm(word, { allowWeakSingle: true }))) {
        addCandidate(candidates, pair.join(' '), 2.5 * weight)
      }
      const triplet = words.slice(index, index + 3)
      if (
        triplet.length === 3 &&
        triplet.filter((word) => isUsefulTerm(word)).length >= 2
      ) {
        addCandidate(candidates, triplet.join(' '), 3.3 * weight)
      }
    }
  }
}

export function extractKeyTerms(text: string, headings: string[] = [], limit = 14, focusTerms: string[] = []) {
  const frequencies = new Map<string, number>()
  const headingTerms = new Set(tokenize(headings.join(' ')))
  const focusTermSet = new Set(tokenize(focusTerms.join(' ')))
  const candidates = new Map<string, number>()

  for (const word of tokenize(text)) {
    frequencies.set(word, (frequencies.get(word) ?? 0) + 1)
  }

  for (const [term, count] of frequencies) {
    if (!isDisplayTerm(term)) continue
    addCandidate(
      candidates,
      term,
      count * 1.2 +
        (headingTerms.has(term) ? 3 : 0) +
        (focusTermSet.has(term) ? 2.5 : 0) +
        Math.min(term.length / 14, 1),
    )
  }

  collectPhraseCandidates(text, candidates)
  collectPhraseCandidates(headings.join('. '), candidates, 1.8)

  return [...candidates.entries()]
    .map(([term, score]) => ({
      term,
      score: score + (term.includes(' ') ? 3 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term, 'nb'))
    .filter((item, index, list) => {
      if (!item.term.includes(' ')) {
        return !list.slice(0, index).some((earlier) => earlier.term.split(' ').includes(item.term))
      }
      return true
    })
    .slice(0, limit)
    .map((item) => item.term)
}

function termMatchesSentence(sentence: string, term: string) {
  const lower = sentence.toLowerCase()
  if (term.includes(' ') && lower.includes(term)) return true
  return tokenize(sentence).includes(term)
}

function listTerms(terms: string[]) {
  const unique = [...new Set(terms.filter(isDisplayTerm))].slice(0, 3)
  if (unique.length <= 1) return unique[0] ?? ''
  if (unique.length === 2) return `${unique[0]} og ${unique[1]}`
  return `${unique[0]}, ${unique[1]} og ${unique[2]}`
}

function compactSentence(sentence: string, maxLength = 210) {
  const compact = sentence.replace(/\s+/g, ' ').trim()
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1).trim()}…` : compact
}

export function scoreSentenceAgainstTerms(
  sentence: string,
  terms: string[],
  headings: string[] = [],
  questionTerms: string[] = [],
) {
  const words = tokenize(sentence)
  if (words.length < 6) return 0
  const headingTerms = new Set(tokenize(headings.join(' ')))
  const usefulTerms = terms.filter(isDisplayTerm)
  const termHits = usefulTerms.filter((term) => termMatchesSentence(sentence, term)).length
  const questionHits = questionTerms.filter((term) => termMatchesSentence(sentence, term)).length
  const headingHits = words.filter((word) => headingTerms.has(word)).length
  const density = termHits / Math.sqrt(words.length)
  const phraseBonus = usefulTerms.filter((term) => term.includes(' ') && sentence.toLowerCase().includes(term)).length * 1.5
  return termHits * 2.2 + questionHits * 1.8 + headingHits * 0.8 + density * 3 + phraseBonus
}

export function summarizeText(
  text: string,
  keyTerms: string[],
  headings: string[],
  maxSentences = 5,
  questionTerms: string[] = [],
) {
  const sentences = splitSentences(text)
  if (!sentences.length) return ''

  const scored = sentences.map((sentence, index) => {
    const earlyBonus = index < 4 ? 0.8 : 0
    return {
      sentence,
      index,
      score: scoreSentenceAgainstTerms(sentence, keyTerms, headings, questionTerms) + earlyBonus,
    }
  })

  const seen = new Set<string>()
  const selected = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter((item) => {
      const key = item.sentence.toLowerCase().slice(0, 90)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, maxSentences)
    .sort((a, b) => a.index - b.index)

  const selectedSentences = selected.map((item) => item.sentence)
  const themes = listTerms(keyTerms)
  if (!selectedSentences.length) return ''

  const opening = themes
    ? `Materialet ser hovedsakelig ut til å handle om ${themes}.`
    : 'Materialet har noen faglig relevante formuleringer, men få tydelige hovedbegreper.'
  const first = compactSentence(selectedSentences[0])
  const second = selectedSentences[1]
    ? `Et annet sentralt spor er at ${compactSentence(selectedSentences[1]).replace(/^[A-ZÆØÅ]/u, (char) => char.toLowerCase())}`
    : ''

  return [opening, first, second].filter(Boolean).join(' ')
}

export function analyzePageText(rawText: string) {
  const cleanedText = cleanText(rawText)
  const headings = extractHeadings(rawText)
  const keyTerms = extractKeyTerms(cleanedText, headings)
  const summary = summarizeText(cleanedText, keyTerms, headings)
  const wordCount = tokenize(cleanedText).length
  const pageNumber = extractPageNumber(rawText)
  const autoTitle = headings[0] ?? splitSentences(cleanedText)[0]?.slice(0, 70) ?? ''

  return {
    cleanedText,
    headings,
    keyTerms,
    summary,
    wordCount,
    pageNumber,
    autoTitle,
  }
}

export function findRelevantSentences(text: string, terms: string[], limit = 3) {
  return splitSentences(text)
    .map((sentence, index) => {
      const score = scoreSentenceAgainstTerms(sentence, terms)
      return { sentence, index, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
}

export function suggestFlashcards(page: Page, limit = 5): Flashcard[] {
  const sentences = splitSentences(page.cleanedText)
  return page.keyTerms.slice(0, limit).map((term, index) => {
    const sentence =
      sentences.find((item) => tokenize(item).includes(term)) ??
      page.summary.split(/(?<=[.!?])\s+/)[0] ??
      page.cleanedText.slice(0, 180)

    return {
      id: createId('card'),
      front: `Hva handler "${term}" om i denne siden?`,
      back: sentence,
      sourcePageId: page.id,
      createdAt: new Date(Date.now() + index).toISOString(),
      difficulty: 'new',
    }
  })
}
