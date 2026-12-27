import type { LabCatalogChange, LabRange, LabResultType, LabSection } from '../../types'
import { SAMPLE_LABELS, SECTION_LABELS } from '../labDisplay'
import { formatNumber } from '../labResults'
import { durationText, rangeSummary, RESULT_TYPE_LABELS } from './catalogUtils'

type Field = { label: string; format?: (v: unknown) => string }
const yesNo = (v: unknown) => (v ? 'oui' : 'non')
const list = (v: unknown) => (Array.isArray(v) ? v.join(' / ') : String(v))

const TEST_FIELDS: Record<string, Field> = {
  code: { label: 'Code' },
  name: { label: 'Nom' },
  loinc_code: { label: 'Code LOINC' },
  section: { label: 'Rubrique', format: (v) => SECTION_LABELS[v as LabSection] ?? String(v) },
  sample_type: { label: 'Prélèvement', format: (v) => SAMPLE_LABELS[String(v)] ?? String(v) },
  service_catalog_id: { label: 'Acte relié (prix)', format: () => 'changé' },
  turnaround_minutes: { label: 'Délai de rendu', format: (v) => durationText(Number(v)) },
  display_order: { label: 'Ordre d’affichage' },
  is_active: { label: 'Proposé aux prescripteurs', format: yesNo },
  method: { label: 'Méthode ou automate' },
  interpretation: { label: 'Commentaire d’interprétation' },
}

const PARAM_FIELDS: Record<string, Field> = {
  code: { label: 'Code' },
  name: { label: 'Nom' },
  loinc_code: { label: 'Code LOINC' },
  result_type: { label: 'Type', format: (v) => RESULT_TYPE_LABELS[v as LabResultType] ?? String(v) },
  unit: { label: 'Unité' },
  decimals: { label: 'Décimales' },
  choices: { label: 'Choix', format: list },
  normal_choices: { label: 'Valeurs normales', format: list },
  default_choice: { label: 'Proposé d’avance' },
  plausible_min: { label: 'Impossible en dessous de' },
  plausible_max: { label: 'Impossible au-dessus de' },
  is_required: { label: 'Obligatoire', format: yesNo },
  display_order: { label: 'Ordre d’affichage' },
  is_active: { label: 'Utilisé', format: yesNo },
}

function show(fields: Record<string, Field>, f: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '(vide)'
  return fields[f]?.format?.(v) ?? String(v)
}

function describeRow(fields: Record<string, Field>, e: LabCatalogChange): string {
  const before = (e.old_values ?? {}) as Record<string, unknown>
  const after = (e.new_values ?? {}) as Record<string, unknown>
  if (e.action === 'INSERT') {
    const parts = Object.keys(fields).filter((f) => f !== 'service_catalog_id' && after[f] !== null && after[f] !== undefined && after[f] !== '')
      .map((f) => `${fields[f].label} ${show(fields, f, after[f])}`)
    return `Création : ${parts.join(' · ')}`
  }
  if (e.action === 'DELETE') return 'Suppression'
  const changed = (e.changed_fields ?? []).filter((f) => f in fields)
  if (changed.length === 0) return 'Modification'
  return changed.map((f) => `${fields[f].label} : ${show(fields, f, before[f])} → ${show(fields, f, after[f])}`).join(' ; ')
}

/** Une ligne de l'historique du catalogue du laboratoire, en français. */
export function describeLabChange(e: LabCatalogChange): string {
  if (e.table_name === 'lab_reference_ranges') {
    const ranges = (Array.isArray(e.new_values) ? e.new_values : []) as unknown as LabRange[]
    const head = `Valeurs de référence${e.parameter_name ? ` de ${e.parameter_name}` : ''}`
    if (ranges.length === 0) return `${head} : toutes effacées`
    return `${head} : ${ranges.map((r) => rangeSummary(r, (n) => formatNumber(n))).join(' ; ')}`
  }
  if (e.table_name === 'lab_test_parameters') {
    return `Paramètre ${e.parameter_name ?? ''} — ${describeRow(PARAM_FIELDS, e)}`
  }
  return describeRow(TEST_FIELDS, e)
}
