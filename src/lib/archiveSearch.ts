import MiniSearch from 'minisearch'
import type { AskAnswer, AskSource, Page } from '../types'
import {
  extractKeyTerms,
  findRelevantSentences,
  isDisplayTerm,
  scoreSentenceAgainstTerms,
  splitSentences,
  summarizeText,
  tokenize,
} from './textAnalysis'

interface SearchDoc {
  id: string
  title: string
  body: string
  subject: string
  bookTitle: string
  chapter: string
  collection: string
  tags: string
  keyTerms: string
  headings: string
}

interface RankedSource extends AskSource {
  matchedTerms: string[]
}

const QUERY_INTENT_WORDS = new Set([
  'arkivet',
  'bruk',
  'bruke',
  'drøft',
  'drøfte',
  'eksamen',
  'finn',
  'handler',
  'lage',
  'oppsummer',
  'oppsummere',
  'står',
  'tema',
  'viktigste',
])

function makeDocs(pages: Page[]): SearchDoc[] {
  return pages
    .filter((page) => page.cleanedText.trim().length > 20)
    .map((page) => ({
      id: page.id,
      title: page.autoTitle ?? page.headings[0] ?? page.bookTitle,
      body: `${page.cleanedText}\n${page.summary}\n${page.note}`,
      subject: page.subject,
      bookTitle: page.bookTitle,
      chapter: page.chapter,
      collection: page.collection,
      tags: page.tags.join(' '),
      keyTerms: page.keyTerms.join(' '),
      headings: page.headings.join(' '),
    }))
}

function buildIndex(docs: SearchDoc[]) {
  const miniSearch = new MiniSearch<SearchDoc>({
    fields: [
      'title',
      'body',
      'subject',
      'bookTitle',
      'chapter',
      'collection',
      'tags',
      'keyTerms',
      'headings',
    ],
    storeFields: ['id'],
    searchOptions: {
      boost: {
        title: 4,
        headings: 3.5,
        keyTerms: 3,
        tags: 2,
        subject: 1.8,
        collection: 1.6,
        body: 1,
      },
      prefix: true,
      fuzzy: 0.14,
      maxFuzzy: 1,
    },
  })
  miniSearch.addAll(docs)
  return miniSearch
}

function pageTitle(page: Page) {
  return page.bookTitle || page.autoTitle || page.fileName || page.subject || 'Lagret dokument'
}

function sourceLabel(page: Page) {
  const parts = [
    pageTitle(page),
    page.chapter,
    page.pageNumber ? `side ${page.pageNumber}` : undefined,
  ].filter(Boolean)
  return parts.join(' · ')
}

function clip(text: string, length = 280) {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > length ? `${compact.slice(0, length - 1).trim()}…` : compact
}

function listNorwegian(items: string[]) {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} og ${items[1]}`
  return `${items.slice(0, -1).join(', ')} og ${items.at(-1)}`
}

function capitalize(text: string) {
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : text
}

function countBy<T>(items: T[], getKey: (item: T) => string) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = getKey(item) || 'Ukjent'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'nb'))
}

function stem(word: string) {
  if (word.length < 5) return word
  return word
    .replace(/(hetene|heten|elser|else|inger|ingen|ende|ane|ene)$/u, '')
    .replace(/(iske|isk|lig|lige|ers|er|en|et|a|e)$/u, '')
}

function termInText(text: string, term: string) {
  const lower = text.toLowerCase()
  if (term.includes(' ') && lower.includes(term)) return true
  const textTokens = tokenize(text)
  const tokenSet = new Set(textTokens)
  const stemSet = new Set(textTokens.map(stem))
  const termTokens = tokenize(term)
  if (!termTokens.length) return false
  return termTokens.every((token) => tokenSet.has(token) || stemSet.has(stem(token)))
}

function matchingTerms(text: string, terms: string[]) {
  return terms.filter((term) => termInText(text, term))
}

function proximityScore(text: string, terms: string[]) {
  const tokens = tokenize(text)
  const singleTerms = terms.flatMap((term) => tokenize(term)).filter(isDisplayTerm)
  const positions = singleTerms
    .map((term) => tokens.findIndex((token) => token === term || stem(token) === stem(term)))
    .filter((position) => position >= 0)
    .sort((a, b) => a - b)

  if (positions.length < 2) return 0
  let bestWindow = Number.POSITIVE_INFINITY
  for (let index = 1; index < positions.length; index += 1) {
    bestWindow = Math.min(bestWindow, positions[index] - positions[index - 1])
  }
  return Math.max(0, 5 - bestWindow / 8)
}

function pageText(page: Page) {
  return [
    page.autoTitle,
    page.bookTitle,
    page.subject,
    page.chapter,
    page.collection,
    page.tags.join(' '),
    page.keyTerms.join(' '),
    page.headings.join(' '),
    page.summary,
    page.note,
    page.cleanedText,
  ]
    .filter(Boolean)
    .join('\n')
}

function rankPage(page: Page, terms: string[], miniScore = 0): RankedSource {
  const titleMatches = matchingTerms([page.autoTitle, page.bookTitle, page.fileName].join(' '), terms)
  const headingMatches = matchingTerms(page.headings.join(' '), terms)
  const keyTermMatches = matchingTerms(page.keyTerms.join(' '), terms)
  const tagMatches = matchingTerms([page.subject, page.collection, page.tags.join(' ')].join(' '), terms)
  const bodyMatches = matchingTerms([page.cleanedText, page.summary, page.note].join('\n'), terms)
  const matchedTerms = [...new Set([...titleMatches, ...headingMatches, ...keyTermMatches, ...tagMatches, ...bodyMatches])]
  const textLengthBonus = Math.min((page.wordCount || tokenize(page.cleanedText).length) / 900, 2)
  const updatedAt = Date.parse(page.updatedAt || page.createdAt)
  const ageDays = Number.isFinite(updatedAt) ? (Date.now() - updatedAt) / 86_400_000 : 999
  const recencyBonus = Math.max(0, 1 - ageDays / 180)
  const excerpts = findRelevantSentences(page.cleanedText, terms, 3)
  const fallbackExcerpt = page.summary || splitSentences(page.cleanedText)[0] || page.cleanedText.slice(0, 220)

  const score =
    Math.log1p(miniScore) * 1.4 +
    titleMatches.length * 6 +
    headingMatches.length * 4 +
    keyTermMatches.length * 3 +
    tagMatches.length * 2 +
    bodyMatches.length * 1.8 +
    matchedTerms.length * 2.5 +
    proximityScore(page.cleanedText, terms) +
    textLengthBonus +
    recencyBonus * 0.7

  return {
    page,
    score,
    matchedTerms,
    excerpts: excerpts.length ? excerpts.map((excerpt) => clip(excerpt, 360)) : [clip(fallbackExcerpt, 320)],
  }
}

function questionTerms(question: string) {
  const candidates = extractKeyTerms(question, [], 12)
  const filtered = candidates.filter((term) => {
    const tokens = tokenize(term)
    return tokens.some((token) => !QUERY_INTENT_WORDS.has(token)) && isDisplayTerm(term)
  })
  return filtered.length ? filtered : tokenize(question).filter((term) => !QUERY_INTENT_WORDS.has(term)).slice(0, 8)
}

function searchSources(question: string, pages: Page[], terms: string[]) {
  const docs = makeDocs(pages)
  const index = buildIndex(docs)
  const resultScores = new Map<string, number>()

  const searches = [
    question,
    terms.join(' '),
    terms.filter((term) => term.includes(' ')).join(' '),
  ].filter((query) => query.trim().length > 0)

  for (const query of searches) {
    const results = index.search(query, {
      combineWith: 'OR',
      boostTerm: (term) => (terms.some((candidate) => candidate.includes(term)) ? 1.5 : 1),
    })
    for (const result of results) {
      resultScores.set(result.id, Math.max(resultScores.get(result.id) ?? 0, result.score))
    }
  }

  const ranked = pages
    .filter((page) => page.cleanedText.trim().length > 20)
    .map((page) => rankPage(page, terms, resultScores.get(page.id) ?? 0))
    .filter((source) => source.score > 3.2 && source.matchedTerms.length > 0)
    .sort((a, b) => b.score - a.score)

  return ranked.slice(0, 8)
}

function broadSources(pages: Page[]) {
  return pages
    .filter((page) => page.cleanedText.trim().length > 20)
    .map((page) => {
      const terms = page.keyTerms.filter(isDisplayTerm).slice(0, 6)
      return {
        page,
        score: Math.min((page.wordCount || tokenize(page.cleanedText).length) / 250, 5),
        matchedTerms: terms,
        excerpts: [clip(page.summary || splitSentences(page.cleanedText)[0] || page.cleanedText, 320)],
      }
    })
    .sort((a, b) => b.page.updatedAt.localeCompare(a.page.updatedAt) || b.score - a.score)
    .slice(0, 6)
}

function deriveThemeTerms(sources: RankedSource[], terms: string[]) {
  const scores = new Map<string, number>()
  const add = (term: string, score: number) => {
    if (!isDisplayTerm(term)) return
    scores.set(term, (scores.get(term) ?? 0) + score)
  }

  for (const term of terms) add(term, term.includes(' ') ? 5 : 2)
  for (const source of sources) {
    source.matchedTerms.forEach((term) => add(term, 4))
    source.page.keyTerms.forEach((term, index) => add(term, Math.max(1, 5 - index * 0.45)))
    extractKeyTerms(source.excerpts.join(' '), source.page.headings, 8, terms).forEach((term, index) =>
      add(term, Math.max(1, 4 - index * 0.35)),
    )
  }

  return [...scores.entries()]
    .map(([term, score]) => ({ term, score: score + (term.includes(' ') ? 3 : 0) }))
    .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term, 'nb'))
    .filter((item, index, list) => {
      if (!item.term.includes(' ')) {
        return !list.slice(0, index).some((earlier) => earlier.term.split(' ').includes(item.term))
      }
      return true
    })
    .slice(0, 8)
    .map((item) => item.term)
}

function makeThemes(themeTerms: string[], sources: RankedSource[]) {
  return themeTerms.slice(0, 6).map((term) => {
    const count = sources.filter((source) => termInText(pageText(source.page), term)).length
    if (count > 1) return `${capitalize(term)} går igjen i ${count} kilder.`
    return `${capitalize(term)} er et tydelig spor i ett av de mest relevante utdragene.`
  })
}

function makeReflections(themeTerms: string[], sources: RankedSource[], question: string) {
  const reflections: string[] = []
  const [first, second, third] = themeTerms
  const asksExam = /eksamen|drøft|drøfte|prøve/i.test(question)

  if (first && second) {
    reflections.push(
      `En mulig refleksjon er at materialet kobler ${first} til ${second}, men dette bør sjekkes mot originaltekstene.`,
    )
  }
  if (first) {
    reflections.push(
      `Materialet kan tyde på at ${first} er et gjennomgående tema, særlig der flere kilder bruker lignende formuleringer.`,
    )
  }
  if (third) {
    reflections.push(
      `Det kan være verdt å undersøke om ${third} beskrives som teori, praksiseksempel eller vurderingspunkt i kildene.`,
    )
  }
  if (asksExam && first) {
    reflections.push(
      `Hvis dette er relevant for eksamen, kan du bruke kildene til å drøfte ${first} og vise til konkrete utdrag.`,
    )
  }
  if (sources.length > 1) {
    reflections.push(
      'Det ser ut til at flere kilder berører samme tema fra litt ulike vinkler. Sammenlign utdragene før du bruker dem som pensumgrunnlag.',
    )
  }

  return reflections.slice(0, 5)
}

function makeExcerpts(sources: RankedSource[], terms: string[]) {
  return sources
    .flatMap((source) =>
      source.excerpts
        .map((text) => ({
          pageId: source.page.id,
          text,
          sourceLabel: sourceLabel(source.page),
          score: scoreSentenceAgainstTerms(text, terms, source.page.headings),
        })),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ pageId, text, sourceLabel }) => ({ pageId, text, sourceLabel }))
}

function makeFollowUps(themeTerms: string[]) {
  const first = themeTerms[0] ?? 'hovedtemaet'
  const second = themeTerms[1] ?? 'praksis'
  return [
    `Hvordan henger ${first} sammen med ${second}?`,
    `Hvilke kilder gir best grunnlag for å drøfte ${first}?`,
    `Finn konkrete eksempler på ${first} i arkivet mitt.`,
  ]
}

function makeAnswerText(answer: Omit<AskAnswer, 'answerText'>) {
  const sourceLines = answer.sources.map((source) => `- ${sourceLabel(source.page)} (${source.page.fileType})`)
  const excerptLines = answer.excerpts.map((excerpt) => `- ${excerpt.sourceLabel}: ${excerpt.text}`)

  return [
    'Kort svar',
    answer.shortFinding,
    '',
    'Hovedtemaer jeg fant',
    ...answer.bullets.map((bullet) => `- ${bullet}`),
    '',
    'Mulige refleksjoner',
    ...answer.reflections.map((reflection) => `- ${reflection}`),
    '',
    'Relevante utdrag',
    ...excerptLines,
    '',
    'Kilder',
    ...sourceLines,
    '',
    'Videre spørsmål',
    ...answer.followUps.map((item) => `- ${item}`),
  ]
    .filter(Boolean)
    .join('\n')
}

function notEnoughAnswer(question: string, pages: Page[], terms: string[]): AskAnswer {
  const nearest = terms.length ? searchSources(question, pages, terms).slice(0, 3) : broadSources(pages).slice(0, 3)
  const suggestedTerms = terms.filter(isDisplayTerm).slice(0, 5)
  const empty = {
    foundEnough: false,
    shortFinding: 'Jeg fant ikke nok relevant innhold i arkivet til å lage en god oppsummering.',
    bullets: [
      nearest.length
        ? `Nærmeste treff er ${nearest.map((source) => sourceLabel(source.page)).join(', ')}.`
        : 'Jeg fant ingen tydelige teksttreff i lagrede OCR/PDF-tekster.',
      suggestedTerms.length
        ? `Prøv mer konkrete søkeord som ${listNorwegian(suggestedTerms)}.`
        : 'Prøv et mer konkret fagbegrep, navn, teori eller tema fra pensum.',
      'Legg inn flere sider, notater eller PDF-er hvis arkivet foreløpig er tynt på dette temaet.',
    ],
    reflections: [
      'Dette bør sjekkes mot originaltekstene, fordi grunnlaget i arkivet er for svakt til en trygg oppsummering.',
    ],
    excerpts: makeExcerpts(nearest, terms),
    sources: nearest,
    commonTerms: suggestedTerms,
    groupedBooks: countBy(nearest, (source) => source.page.bookTitle || source.page.subject || 'Ukjent kilde'),
    followUps: [
      'Hvilke konkrete fagbegreper finnes i teksten?',
      'Finn nærmeste treff i biblioteket.',
      'Hva bør jeg skanne mer av for dette temaet?',
    ],
  }
  return { ...empty, answerText: makeAnswerText(empty) }
}

export function askArchive(question: string, pages: Page[]): AskAnswer {
  const searchablePages = pages.filter((page) => page.cleanedText.trim().length > 20)
  const terms = questionTerms(question)
  const isGeneric = terms.length === 0

  if (!question.trim() || searchablePages.length === 0) {
    return notEnoughAnswer(question, searchablePages, terms)
  }

  const sources = isGeneric ? broadSources(searchablePages) : searchSources(question, searchablePages, terms)
  const minimumSources = isGeneric ? 1 : 1
  const hasEnoughSignal =
    sources.length >= minimumSources &&
    (isGeneric || sources[0].score >= 5 || sources.some((source) => source.matchedTerms.length >= 2))

  if (!hasEnoughSignal) return notEnoughAnswer(question, searchablePages, terms)

  const themeTerms = deriveThemeTerms(sources, terms).slice(0, 8)
  const bullets = makeThemes(themeTerms, sources)
  const groupedBooks = countBy(sources, (source) => source.page.bookTitle || source.page.subject || 'Ukjent kilde')
  const excerpts = makeExcerpts(sources, terms.length ? terms : themeTerms)
  const reflections = makeReflections(themeTerms, sources, question)
  const sourceCountText = sources.length === 1 ? 'én relevant kilde' : `${sources.length} relevante kilder`
  const themeText = listNorwegian(themeTerms.slice(0, 3))
  const generatedSummary = summarizeText(
    excerpts.map((excerpt) => excerpt.text).join(' '),
    themeTerms,
    sources.flatMap((source) => source.page.headings),
    3,
    terms,
  )

  const shortFinding = [
    `Basert på innholdet i arkivet ditt fant jeg ${sourceCountText}.`,
    themeText
      ? `Materialet ser særlig ut til å handle om ${themeText}.`
      : 'Treffene er relevante, men har få tydelige fellesbegreper.',
    generatedSummary
      ? clip(generatedSummary, 340)
      : 'Svaret er laget med lokal søk, setningsrangering og utdrag fra dine egne lagrede tekster.',
    'Dette er ikke ekstern AI; sjekk viktige formuleringer mot kildene.',
  ].join(' ')

  const answer = {
    foundEnough: true,
    shortFinding,
    bullets,
    reflections,
    excerpts,
    sources,
    commonTerms: themeTerms.slice(0, 10),
    groupedBooks,
    followUps: makeFollowUps(themeTerms),
  }

  return { ...answer, answerText: makeAnswerText(answer) }
}
