/**
 * American English for text buyers read outside the app: Craigslist and
 * Marketplace post bodies and the words burnt into Marketplace photos.
 * Ported from Sale Fairy's `en_us()`: a spelling sweep, then metric to
 * imperial. The owner's screens, code and comments stay in Irish English.
 */

// Longer and more specific words first, so they win the match.
const SPELLING_MAP: [string, string][] = [
  ['colourful', 'colorful'],
  ['coloured', 'colored'],
  ['colour', 'color'],
  ['organisation', 'organization'],
  ['organised', 'organized'],
  ['organising', 'organizing'],
  ['organiser', 'organizer'],
  ['organise', 'organize'],
  ['recognised', 'recognized'],
  ['recognise', 'recognize'],
  ['centres', 'centers'],
  ['centre', 'center'],
  ['fibre', 'fiber'],
  ['grey', 'gray'],
  ['metres', 'meters'],
  ['metre', 'meter'],
  ['litres', 'liters'],
  ['litre', 'liter'],
  ['behaviour', 'behavior'],
  ['favourite', 'favorite'],
  ['favour', 'favor'],
  ['neighbour', 'neighbor'],
  ['programme', 'program'],
  ['aluminium', 'aluminum'],
  ['mould', 'mold'],
  ['kerb', 'curb'],
  ['galvanised', 'galvanized'],
  ['optimised', 'optimized'],
  ['optimise', 'optimize'],
  ['realise', 'realize'],
  ['travelling', 'traveling'],
]

function preserveCase(match: string, replacement: string): string {
  if (match === match.toUpperCase()) return replacement.toUpperCase()
  if (match[0] === match[0]?.toUpperCase() && match.slice(1) === match.slice(1).toLowerCase()) {
    return replacement[0]!.toUpperCase() + replacement.slice(1)
  }
  return replacement
}

// A number that is part of a model code ("ES-30M", "XC8.0", "M18") is left
// alone: nothing attached before it, and abbreviations only in lower case.
const NOT_IN_CODE = String.raw`(?<![A-Za-z\d\-./])`
const UNIT_WORD_RE = new RegExp(
  `${NOT_IN_CODE}(\\d+(?:\\.\\d+)?)\\s*(metres?|meters?|centimetres?|centimeters?|millimetres?|millimeters?|kilograms?|grams?|litres?|liters?|millilitres?|milliliters?)\\b`,
  'gi',
)
const UNIT_ABBR_RE = new RegExp(`${NOT_IN_CODE}(\\d+(?:\\.\\d+)?)\\s*(kg|cm|mm|ml|m|g|l)\\b`, 'g')

function round(value: number, places: number): number {
  const f = 10 ** places
  return Math.round(value * f) / f
}

function convertUnit(value: number, unit: string): [number, string] | null {
  const u = unit.toLowerCase().replace(/s$/, '')
  if (u === 'metre' || u === 'meter' || u === 'm') return [round(value * 3.281, 1), 'ft']
  if (u === 'centimetre' || u === 'centimeter' || u === 'cm') return [round(value * 0.394, 1), 'in']
  if (u === 'millimetre' || u === 'millimeter' || u === 'mm') return [round(value * 0.0394, 2), 'in']
  if (u === 'kg' || u === 'kilogram') return [round(value * 2.205, 1), 'lb']
  // Small amounts (a pinch of fertiliser) stay metric.
  if (u === 'gram' || u === 'g') return value >= 100 ? [round(value * 0.0353, 1), 'oz'] : null
  if (u === 'litre' || u === 'liter' || u === 'l') return [round(value * 1.057, 1), 'qt']
  if (u === 'millilitre' || u === 'milliliter' || u === 'ml') {
    return value >= 100 ? [round(value * 0.0338, 1), 'fl oz'] : null
  }
  return null
}

export function enUs(text: string): string {
  if (!text) return text
  let out = text
  for (const [irish, american] of SPELLING_MAP) {
    const pattern = new RegExp(`\\b${irish}\\b`, 'gi')
    out = out.replace(pattern, (m) => preserveCase(m, american))
  }
  const toImperial = (whole: string, num: string, unit: string) => {
    const value = Number(num)
    if (!Number.isFinite(value)) return whole
    const converted = convertUnit(value, unit)
    if (!converted) return whole
    return `${converted[0]} ${converted[1]}`
  }
  out = out.replace(UNIT_WORD_RE, toImperial).replace(UNIT_ABBR_RE, toImperial)
  return out
}
