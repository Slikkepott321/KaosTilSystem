import type { ArchiveFileType, ImportKind } from '../types'
import { extractKeyTerms } from './textAnalysis'

export const DEFAULT_SUBJECTS = [
  'Pedagogikk',
  'Didaktikk',
  'Forming',
  'Musikk',
  'Drama',
  'Estetiske fag',
  'Språk',
  'Barns utvikling',
  'Lek',
  'Praksis',
  'Eksamen',
  'Annet',
]

const subjectRules: Array<[string, RegExp]> = [
  ['Pedagogikk', /\b(pedagog|barnehage|barn|utvikling|danning|omsorg|læring|oppdragelse)\b/i],
  ['Didaktikk', /\b(didaktikk|undervisning|planlegging|mål|vurdering|læreplan|metode)\b/i],
  ['Forming', /\b(forming|material|kunst|tegning|skaping|håndverk|estetisk)\b/i],
  ['Musikk', /\b(musikk|rytme|sang|lyd|melodi|instrument|kor)\b/i],
  ['Drama', /\b(drama|rolle|improvisasjon|teater|fortelling|lekedrama)\b/i],
  ['Estetiske fag', /\b(estetisk|sans|uttrykk|kunst|kreativ|skapende|meningsskaping)\b/i],
  ['Språk', /\b(språk|språkutvikling|kommunikasjon|samtale|begrep|lesing|skriving)\b/i],
  ['Barns utvikling', /\b(utvikling|tilknytning|lek|samspill|relasjon|barnet|barna)\b/i],
  ['Lek', /\b(lek|leken|rollelek|samspill|fantasi|sosial læring)\b/i],
  ['Praksis', /\b(praksis|observasjon|veiledning|refleksjon|erfaring|case)\b/i],
  ['Eksamen', /\b(eksamen|drøft|oppgave|pensum|problemstilling|notat)\b/i],
]

export function humanizeFilename(fileName = '') {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/^img[_-]?\d+$/i, '')
  if (!base.trim()) return ''

  return base
    .replace(/[_-]+/g, ' ')
    .replace(/\buke\s*(\d+)\b/gi, 'Uke $1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase())
}

export function suggestSubjectFromText(text = '', fileName = '') {
  const haystack = `${fileName} ${text}`.toLowerCase()
  const scored = subjectRules.map(([subject, pattern]) => ({
    subject,
    score: (haystack.match(pattern)?.length ?? 0) + (pattern.test(haystack) ? 2 : 0),
  }))
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.score ? scored[0].subject : 'Annet'
}

export function suggestTitleFromText(text = '', fileName = '', importKind: ImportKind = 'file') {
  const filenameTitle = humanizeFilename(fileName)
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 8 && line.length <= 90)
    .filter((line) => !/^(side|kapittel|figur|tabell)\b/i.test(line))

  const heading = lines.find((line) => {
    const words = line.split(/\s+/).length
    return words >= 2 && words <= 10 && !/[.!?]$/.test(line)
  })

  if (heading) return heading.replace(/^./, (letter) => letter.toUpperCase())
  if (filenameTitle) return filenameTitle

  if (importKind === 'book-pages') return 'Ny bokside-import'
  if (importKind === 'presentation') return 'Ny presentasjon'
  return 'Nytt dokument'
}

export function suggestTagsFromText(text = '', fileName = '') {
  return extractKeyTerms(`${fileName} ${text}`, [], 8).slice(0, 6)
}

export function collectionForImportKind(importKind: ImportKind) {
  if (importKind === 'book-pages') return 'Bok'
  if (importKind === 'presentation') return 'Presentasjon'
  return 'Andre filer'
}

export function fileTypeLabel(type: ArchiveFileType) {
  if (type === 'pdf') return 'PDF'
  if (type === 'text') return 'Tekst'
  if (type === 'note') return 'Notat'
  return 'Bilde'
}
