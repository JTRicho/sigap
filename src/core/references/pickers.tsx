import { ReferencePicker, type ReferenceChoice, type ReferenceValue } from './ReferencePicker'
import { isNationalLabel, searchDiagnoses, searchMedicines, type DiagnosisRow, type MedicationRow } from './referenceService'

interface PickerProps<T, S> {
  label: string
  value: ReferenceValue
  /** Ligne déjà enregistrée, lue avec le dossier (avec son id, pour ne jamais montrer un ancien choix). */
  selected?: S | null
  onChange: (choice: ReferenceChoice<T>) => void
  /** Texte tapé mais pas encore choisi (chaîne vide quand tout est choisi). */
  onPendingText?: (text: string) => void
  className?: string
}

const diagnosisLabel = (d: Pick<DiagnosisRow, 'code' | 'name'>) => `${d.code} — ${d.name}`

/** Diagnostic : recherche par nom, abréviation ou code CIM-10. */
export function DiagnosisPicker({ selected, ...props }: PickerProps<DiagnosisRow, Pick<DiagnosisRow, 'id' | 'code' | 'name'>>) {
  return (
    <ReferencePicker {...props} kind="diagnoses" search={searchDiagnoses} labelOf={diagnosisLabel}
      selected={selected ? { id: selected.id, label: diagnosisLabel(selected) } : null} placeholder="Nom, abréviation ou code (ex. palu, HTA, B54)" />
  )
}

/**
 * Médicament : recherche par nom ou DCI, dans le référentiel puis dans le répertoire national. Le nom contient
 * déjà le dosage et la forme. Un produit du répertoire national est rendu en texte (`row` null).
 */
export function MedicationPicker({ selected, onChange, ...props }: PickerProps<MedicationRow, Pick<MedicationRow, 'id' | 'name'>>) {
  return (
    <ReferencePicker {...props} kind="medicines" search={searchMedicines} labelOf={(m) => m.label} noteOf={(m) => m.note}
      asText={(m) => m.row === null} textOrigin={(text) => (isNationalLabel(text) ? 'répertoire national' : 'écrit en clair')}
      onChange={({ id, freeText, row }) => onChange({ id, freeText, row: row?.row ?? null })}
      selected={selected ? { id: selected.id, label: selected.name } : null} placeholder="Nom, marque ou DCI (ex. amoxicilline 500)" />
  )
}
