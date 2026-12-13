import type { VitalFormValues, VitalMeasures, VitalSigns } from '../types'

export interface FormProblem {
  field: keyof VitalFormValues
  message: string
}

/** « 38,4 » → 38.4 ; vide → null ; texte non numérique → NaN. */
export function parseMeasure(raw: string): number | null {
  const value = raw.trim().replace(',', '.')
  if (value === '') return null
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN
}

interface Rule {
  field: keyof VitalFormValues
  label: string
  min: number
  max: number
  integer?: boolean
}

const RULES: Rule[] = [
  { field: 'temperature', label: 'Température (30 à 45 °C)', min: 30, max: 45 },
  { field: 'systolicBp', label: 'Tension maxima (50 à 300 mmHg)', min: 50, max: 300, integer: true },
  { field: 'diastolicBp', label: 'Tension minima (20 à 200 mmHg)', min: 20, max: 200, integer: true },
  { field: 'heartRate', label: 'Pouls (20 à 250 par minute)', min: 20, max: 250, integer: true },
  { field: 'respiratoryRate', label: 'Fréquence respiratoire (4 à 80 par minute)', min: 4, max: 80, integer: true },
  { field: 'oxygenSaturation', label: 'Saturation (50 à 100 %)', min: 50, max: 100, integer: true },
  { field: 'weight', label: 'Poids (0,3 à 350 kg)', min: 0.3, max: 350 },
  { field: 'height', label: 'Taille (20 à 250 cm)', min: 20, max: 250 },
]

/** Contrôle et conversion du formulaire (la base refait les mêmes contrôles). */
export function toMeasures(v: VitalFormValues): { measures: VitalMeasures } | { problem: FormProblem } {
  const values: Partial<Record<keyof VitalFormValues, number | null>> = {}
  for (const rule of RULES) {
    const n = parseMeasure(v[rule.field])
    if (n !== null && (Number.isNaN(n) || n < rule.min || n > rule.max || (rule.integer && !Number.isInteger(n)))) {
      return { problem: { field: rule.field, message: `Valeur invalide : ${rule.label}.` } }
    }
    values[rule.field] = n
  }
  const m: VitalMeasures = {
    temperature: values.temperature ?? null,
    systolicBp: values.systolicBp ?? null,
    diastolicBp: values.diastolicBp ?? null,
    heartRate: values.heartRate ?? null,
    respiratoryRate: values.respiratoryRate ?? null,
    oxygenSaturation: values.oxygenSaturation ?? null,
    weight: values.weight ?? null,
    height: values.height ?? null,
    notes: v.notes.trim(),
  }
  if ((m.systolicBp === null) !== (m.diastolicBp === null)) {
    return { problem: { field: m.systolicBp === null ? 'systolicBp' : 'diastolicBp', message: 'Saisissez les deux chiffres de la tension.' } }
  }
  if (m.systolicBp !== null && m.diastolicBp !== null && m.diastolicBp >= m.systolicBp) {
    return { problem: { field: 'diastolicBp', message: 'La minima doit être inférieure à la maxima.' } }
  }
  const { notes, ...numbers } = m
  if (Object.values(numbers).every((n) => n === null)) {
    return { problem: { field: 'temperature', message: 'Saisissez au moins une mesure.' } }
  }
  if (notes.length > 500) return { problem: { field: 'notes', message: 'La remarque ne doit pas dépasser 500 caractères.' } }
  return { measures: m }
}

/** IMC affiché pendant la saisie (même calcul que la base). */
export function computeBmi(weight: number | null, heightCm: number | null): number | null {
  if (!weight || !heightCm) return null
  const h = heightCm / 100
  return Math.round((weight / (h * h)) * 10) / 10
}

/** Valeurs d'une saisie existante → formulaire (pour une correction). */
export function toFormValues(v: VitalSigns): VitalFormValues {
  const s = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
  return {
    temperature: s(v.temperature),
    systolicBp: s(v.systolic_bp),
    diastolicBp: s(v.diastolic_bp),
    heartRate: s(v.heart_rate),
    respiratoryRate: s(v.respiratory_rate),
    oxygenSaturation: s(v.oxygen_saturation),
    weight: s(v.weight),
    height: s(v.height),
    notes: v.notes ?? '',
  }
}

/** Nombre à la française : 38.4 → « 38,4 ». */
export function fr(n: number | null): string {
  return n === null ? '—' : String(n).replace('.', ',')
}

export type Flag = 'high' | 'low' | null

/**
 * Repères ADULTES (15 ans et plus) pour signaler une valeur à surveiller.
 * Ce n'est pas un diagnostic : seulement une alerte visuelle pour le soignant.
 * Pour un enfant, on ne signale rien (les normes dépendent de l'âge).
 */
export function vitalFlags(v: Pick<VitalSigns, 'temperature' | 'systolic_bp' | 'diastolic_bp' | 'heart_rate' |
  'respiratory_rate' | 'oxygen_saturation'>, isAdult: boolean): Record<string, Flag> {
  if (!isAdult) return {}
  const flag = (n: number | null, low: number, high: number): Flag =>
    n === null ? null : n < low ? 'low' : n > high ? 'high' : null
  return {
    temperature: flag(v.temperature, 35.5, 37.9),
    bp: v.systolic_bp === null ? null : v.systolic_bp >= 140 || (v.diastolic_bp ?? 0) >= 90 ? 'high' : v.systolic_bp < 90 ? 'low' : null,
    heartRate: flag(v.heart_rate, 50, 100),
    respiratoryRate: flag(v.respiratory_rate, 12, 20),
    oxygenSaturation: v.oxygen_saturation !== null && v.oxygen_saturation < 94 ? 'low' : null,
  }
}
