import { formatDate } from '@/core/format/dates'
import type { NationalProductImport, NationalProductLine, NationalProductRow, NationalProductStatus, ProductCategory, ProductInput } from '../types'

export const NATIONAL_STATUS_LABELS: Record<NationalProductStatus, string> = {
  VALID: 'En cours',
  EXPIRED: 'Expirée',
  UNKNOWN: 'Sans date',
  REMOVED: 'Retiré de la liste',
}

/** État de l'autorisation à une date donnée (même règle que la base). */
export function nationalStatusOf(p: { removed_on: string | null; expires_on: string | null }, today: string): NationalProductStatus {
  if (p.removed_on) return 'REMOVED'
  if (!p.expires_on) return 'UNKNOWN'
  return p.expires_on < today ? 'EXPIRED' : 'VALID'
}

const DOSE = String.raw`\d[\d.,]*\s*(?:mg|g|mcg|µg|mL|ml|L|UI|MUI|%)`
// « 500mg », « 5mg+10mg », « (250mg+31,25mg)/5mL », juste avant la forme.
const STRENGTH = new RegExp(String.raw`(?:^|\s)(\(${DOSE}(?:\s*\+\s*${DOSE})*\)|${DOSE}(?:\s*\+\s*${DOSE})*)(\s*/\s*(?:[\d.,]*\s*(?:mL|ml|g|L)|dose))?$`)
const FORM = /\s((?:Comprimés?|Gélules?|Capsules?|Suppositoires?|Ovules?|Solution|Suspension|Sirop|Poudre|Granulé|Crème|Pommade|Gel|Collyre|Gouttes|Aérosol|Spray|Lyophilisat|Collutoire|Emulsion|Ampoule|Pastille|Implant)(?=\s|$).*)$/
const PACK = /\s(B|Fl|T)\s*\/\s*(\d+)(?:\s*(?:,\d+)?\s*(mL|ml|g|L))?$/i

/** Unité comptée, d'après la forme. */
const COUNTED: [RegExp, string][] = [
  [/^Comprimé/i, 'comprimé'], [/^Gélule/i, 'gélule'], [/^Capsule/i, 'capsule'], [/^Suppositoire/i, 'suppositoire'],
  [/^Ovule/i, 'ovule'], [/ampoule/i, 'ampoule'], [/seringue/i, 'seringue'], [/sachet/i, 'sachet'], [/flacon/i, 'flacon'],
]

function categoryOf(p: Pick<NationalProductRow, 'designation' | 'authorization_number'>): ProductCategory {
  if (/\btests?\b|r[ée]actif|\bVIDAS\b|LIQUICOLOR|LIQUIUV/i.test(p.designation)) return 'REAGENT'
  // « AC » : compléments alimentaires, cosmétiques, produits de laboratoire. Au pharmacien de préciser.
  return /^AC/i.test(p.authorization_number) ? 'OTHER' : 'MEDICATION'
}

/**
 * Dosage coupé en deux : « 1 000 000UI » donnerait « 000UI », « 100 + 25mg » donnerait « 25mg ». Un nom
 * qui finit par un nombre n'est accepté que si ce nombre se retrouve dans le dosage (« ETOSTRI 120 120mg »).
 */
function isCutNumber(brand: string, strength: string): boolean {
  if (/^\(?0\d/.test(strength) || /[^\p{L}\p{N})%\]'"]$/u.test(brand)) return true
  if (/\+\s*\d/.test(brand)) return true
  const last = /(?:^|\s)([\d.,]+)$/.exec(brand)?.[1]
  return last !== undefined && !strength.split(/[^\d.,]+/).includes(last)
}

function fits(text: string, max: number): string {
  return text.length <= max ? text : ''
}

function codeOf(brand: string, strength: string): string {
  const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  const word = plain(brand).replace(/[^A-Z0-9]+/g, '-').replace(/^[^A-Z]+|-+$/g, '')
  if (!word) return ''
  const dose = /^\(?(\d+)(?![\d.,])/.exec(strength)?.[1]
  const code = dose && !word.split('-').includes(dose) ? `${word}-${dose}` : word
  return fits(code, 30)
}

/**
 * Fiche proposée à partir du répertoire. La liste nationale écrit tout dans la désignation (nom,
 * dosage, forme, boîte) : ce qui ne se lit pas avec certitude reste vide, au pharmacien de le saisir.
 */
export function draftFromNational(p: Pick<NationalProductRow, 'id' | 'designation' | 'inn' | 'authorization_number'>): Partial<ProductInput> {
  const text = p.designation.replace(/\s+/g, ' ').trim()
  const pack = PACK.exec(text)
  const body = pack ? text.slice(0, pack.index) : text
  const formMatch = FORM.exec(body)
  const form = formMatch?.[1] ?? ''
  const before = formMatch ? body.slice(0, formMatch.index) : body
  const strengthMatch = formMatch ? STRENGTH.exec(before) : null
  const found = strengthMatch ? { brand: before.slice(0, strengthMatch.index).trim(), strength: `${strengthMatch[1]}${strengthMatch[2] ?? ''}`.trim() } : null
  // « 150mg Gélule + 600mg Comprimé » : plusieurs médicaments dans la boîte, pas de dosage unique.
  const several = /\+/.test(form) && /\d/.test(form)
  const { brand, strength } = found && !several && !isCutNumber(found.brand, found.strength) ? found : { brand: '', strength: '' }

  // Contenants cités par la forme ; deux à la fois (« flacon et solvant en seringue ») : rien n'est deviné.
  const units = form.includes('+') ? [] : COUNTED.filter(([re]) => re.test(form)).map(([, unit]) => unit)
  const kind = pack?.[1].toUpperCase()
  const container = kind === 'FL' ? 'flacon' : kind === 'T' ? 'tube' : null
  let dispensingUnit = ''
  // Absent quand la boîte n'est pas comprise (« B/10x10 », kit, « B/10 x Fl/100mL ») : la fiche le demande alors.
  let packSize: number | undefined
  if (!pack || /\bB\s*\/\s*\d/.test(body) || /\bKITS?\b|PACK\b/i.test(text) || form.includes('+')) {
    // Rien de sûr.
  } else if (container) {
    if (units.every((u) => u === container)) { dispensingUnit = container; packSize = 1 }
  } else if (!pack[3]) {
    dispensingUnit = units.length === 1 ? units[0] : ''
    const count = Number(pack[2])
    if (count >= 1 && count <= 100000) packSize = count
  }

  return {
    nationalProductId: p.id,
    code: codeOf(brand, strength),
    // Trop longue : à écrire par le pharmacien, plutôt qu'un dosage coupé au milieu.
    name: fits(text, 150),
    category: categoryOf(p),
    inn: fits(p.inn ?? '', 150),
    brandName: fits(brand, 100),
    strength: fits(strength, 50),
    // Un chiffre dans la forme : la boîte n'a pas été reconnue (« Comprimé B/10 blisters de 10 »).
    form: /\d/.test(form) ? '' : fits(form, 50),
    dispensingUnit,
    purchaseUnit: packSize && packSize > 1 ? `boîte de ${packSize}` : '',
    ...(packSize ? { unitsPerPurchaseUnit: packSize } : {}),
  }
}

// --- Fichier à importer -------------------------------------------------------

/** Tableau d'un fichier CSV à point-virgule, guillemets compris. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === ';') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (quoted) throw new Error('Fichier illisible : un guillemet n’est pas refermé.')
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((v) => v.trim() !== ''))
}

const REQUIRED = ['designation', 'dci', 'titulaire', 'pays', 'pght_fcfa', 'numero_amm', 'date_expiration'] as const

export interface NationalFile {
  lines: NationalProductLine[]
  vaccines: number
  /** Prix écrits autrement qu'en chiffres (« SANS COÛT ») : laissés vides. */
  unreadablePrices: number
}

/** Lit le fichier de la liste nationale ; un message clair dit ce qui ne va pas. */
export function readNationalFile(content: string): NationalFile {
  const [header, ...rows] = parseCsv(content.replace(/^\uFEFF/, ''))
  const columns = (header ?? []).map((h) => h.trim().toLowerCase())
  const missing = REQUIRED.filter((name) => !columns.includes(name))
  if (missing.length > 0) throw new Error(`Ce fichier n’est pas la liste attendue : colonne absente (${missing.join(', ')}).`)
  let unreadablePrices = 0
  const lines = rows.map((row, i): NationalProductLine => {
    // Ligne 1 : les titres.
    if (row.length !== columns.length) throw new Error(`Ligne ${i + 2} du fichier : ${row.length} colonnes au lieu de ${columns.length}.`)
    const get = (name: string) => row[columns.indexOf(name)]?.trim() || null
    const price = get('pght_fcfa')?.replace(/\s/g, '').replace(',', '.') ?? null
    const readable = price === null || /^\d+(\.\d+)?$/.test(price)
    if (!readable) unreadablePrices++
    const date = get('date_expiration')
    const french = date ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date) : null
    return {
      designation: get('designation') ?? '',
      inn: get('dci'),
      holder: get('titulaire'),
      country: get('pays'),
      price: readable ? price : null,
      number: get('numero_amm') ?? '',
      expires_on: french ? `${french[3]}-${french[2]}-${french[1]}` : date,
      vaccine: /^oui$/i.test(get('vaccin') ?? ''),
    }
  })
  if (lines.length === 0) throw new Error('Le fichier ne contient aucun produit.')
  return { lines, vaccines: lines.filter((l) => l.vaccine).length, unreadablePrices }
}

/** Texte d'un fichier : UTF-8, sinon l'encodage de Windows (fichier réenregistré par un tableur). */
export function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Date de la liste lue dans le nom du fichier (« …-2026-12-28.csv »). */
export function dateFromFileName(name: string): string {
  return /(\d{4}-\d{2}-\d{2})(?!\d)/.exec(name)?.[1] ?? ''
}

/** « 1 produit », « 5 297 produits ». */
export function count(n: number, word: string): string {
  return `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`
}

/** « Liste du 28/12/2026 importée : 12 ajoutés, 3 modifiés, 1 retiré. » */
export function importSummary(r: NationalProductImport): string {
  return `Liste du ${formatDate(r.extracted_on)} importée : ${count(r.added_count, 'ajouté')}, ${count(r.changed_count, 'modifié')}, ${count(r.removed_count, 'retiré')}.`
}
