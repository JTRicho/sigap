import { ReferencePicker, type ReferenceChoice, type ReferenceValue } from './ReferencePicker'
import { searchDiagnoses, searchMedications, type DiagnosisRow, type MedicationRow } from './referenceService'

interface PickerProps<T, S> {
  label: string
  value: ReferenceValue
  /** Ligne déjà enregistrée, lue avec le dossier. */
  selected?: S | null
  onChange: (choice: ReferenceChoice<T>) => void
  /** Texte tapé mais pas encore choisi (chaîne vide quand tout est choisi). */
  onPendingText?: (text: string) => void
  className?: string
}

const diagnosisLabel = (d: Pick<DiagnosisRow, 'code' | 'name'>) => `${d.code} — ${d.name}`

/** Diagnostic : recherche par nom, abréviation ou code CIM-10. */
export function DiagnosisPicker({ selected, ...props }: PickerProps<DiagnosisRow, Pick<DiagnosisRow, 'code' | 'name'>>) {
  return (
    <ReferencePicker {...props} kind="diagnoses" search={searchDiagnoses} labelOf={diagnosisLabel}
      selectedLabel={selected ? diagnosisLabel(selected) : null} placeholder="Nom, abréviation ou code (ex. palu, HTA, B54)" />
  )
}

/** Médicament : recherche par nom ou DCI. Le nom contient déjà le dosage et la forme. */
export function MedicationPicker({ selected, ...props }: PickerProps<MedicationRow, Pick<MedicationRow, 'name'>>) {
  return (
    <ReferencePicker {...props} kind="medications" search={searchMedications} labelOf={(m) => m.name}
      selectedLabel={selected?.name ?? null} placeholder="Nom ou DCI (ex. amoxicilline 500)" />
  )
}
