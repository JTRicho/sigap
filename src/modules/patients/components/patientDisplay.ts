import { formatAge } from '@/core/format/dates'
import type { OpenRecord } from '@/core/workspace/openRecordsContext'
import { GENDER_LABELS, type Gender, type Patient } from '../types'

/** « HOUNKPÈ Aïcha Mireille » */
export function patientFullName(p: Pick<Patient, 'last_name' | 'first_name' | 'middle_name'>): string {
  return [p.last_name, p.first_name, p.middle_name].filter(Boolean).join(' ')
}

/** « Féminin, 36 ans » */
export function patientSexAge(p: Pick<Patient, 'gender' | 'birth_date' | 'birth_date_is_estimated'>): string {
  const gender = GENDER_LABELS[p.gender as Gender] ?? p.gender
  return `${gender}, ${formatAge(p.birth_date, p.birth_date_is_estimated)}`
}

/** Onglet « dossier ouvert » d'un patient. */
export function patientOpenRecord(
  p: Pick<Patient, 'id' | 'patient_number' | 'last_name' | 'first_name' | 'middle_name' | 'gender' | 'birth_date' | 'birth_date_is_estimated' | 'phone'>,
): OpenRecord {
  return {
    key: `patient:${p.id}`,
    title: patientFullName(p),
    shortTitle: p.last_name,
    tabLine: p.first_name,
    subtitle: p.patient_number,
    details: [patientSexAge(p), p.phone].filter((line): line is string => Boolean(line)),
    path: `/patients/${p.id}`,
  }
}
