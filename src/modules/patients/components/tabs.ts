export type RecordTab = 'resume' | 'chronologie' | 'consultations' | 'examens' | 'traitements' | 'documents' | 'administratif'

export const RECORD_TABS: { key: RecordTab; label: string }[] = [
  { key: 'resume', label: 'Résumé médical' },
  { key: 'chronologie', label: 'Chronologie' },
  { key: 'consultations', label: 'Consultations et séjours' },
  { key: 'examens', label: 'Examens' },
  { key: 'traitements', label: 'Traitements et soins' },
  { key: 'documents', label: 'Documents' },
  { key: 'administratif', label: 'Administratif' },
]

export function parseRecordTab(value: string | null, fallback: RecordTab): RecordTab {
  return RECORD_TABS.find((t) => t.key === value)?.key ?? fallback
}
