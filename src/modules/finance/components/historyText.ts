import { formatFcfa } from '@/modules/cash/components/money'
import { categoryLabel, type ChangeEntry } from '../types'

/** Champs montrés dans l'historique, avec leur libellé et leur mise en forme. */
const FIELDS: Record<string, { label: string; format?: (v: unknown) => string }> = {
  code: { label: 'Code' },
  name: { label: 'Libellé' },
  category: { label: 'Catégorie', format: (v) => categoryLabel(String(v)) },
  unit_price: { label: 'Prix non assuré', format: (v) => formatFcfa(Number(v)) },
  insured_price: { label: 'Prix assuré', format: (v) => formatFcfa(Number(v)) },
  tax_rate: { label: 'Taxe', format: (v) => `${String(v).replace('.', ',')} %` },
  family_code: { label: 'Famille' },
  price_to_set: { label: 'Prix à fixer', format: (v) => (v ? 'oui' : 'non') },
  is_active: { label: 'Actif', format: (v) => (v ? 'oui' : 'non') },
  correspondent_name: { label: 'Médecin correspondant' },
  correspondent_phone: { label: 'Téléphone du correspondant' },
  correspondent_email: { label: 'E-mail du correspondant' },
  address: { label: 'Adresse' },
  phone: { label: 'Téléphone' },
  email: { label: 'E-mail' },
}

const rate = (v: unknown) => `${String(v).replace('.', ',')} %`

const show = (field: string, v: unknown) =>
  v === null || v === undefined || v === '' ? '(vide)' : (FIELDS[field]?.format?.(v) ?? String(v))

/** Une ligne d'historique en français : « Prix assuré : 5 000 FCFA → 6 000 FCFA ». */
export function describeChange(e: ChangeEntry): string {
  const before = e.old_values ?? {}
  const after = e.new_values ?? {}
  if (e.table_name === 'insurer_default_rates') {
    const category = categoryLabel(String(after.category ?? before.category ?? ''))
    if (e.action === 'INSERT') return `Taux ${category} : ${rate(after.coverage_rate)} (ajouté)`
    if (e.action === 'DELETE') return `Taux ${category} : ${rate(before.coverage_rate)} (retiré)`
    return `Taux ${category} : ${rate(before.coverage_rate)} → ${rate(after.coverage_rate)}`
  }
  if (e.action === 'INSERT') {
    const parts = Object.keys(FIELDS).filter((f) => f in after && after[f] !== null && after[f] !== '').map((f) => `${FIELDS[f].label} ${show(f, after[f])}`)
    return `Création : ${parts.join(' · ')}`
  }
  if (e.action === 'DELETE') return 'Suppression'
  const fields = (e.changed_fields ?? []).filter((f) => f in FIELDS)
  if (fields.length === 0) return 'Modification'
  return fields.map((f) => `${FIELDS[f].label} : ${show(f, before[f])} → ${show(f, after[f])}`).join(' ; ')
}
