import { todayIso } from '@/core/format/dates'
import type { PatientFormValues } from '../types'

/** Contrôles faits avant l'envoi (la base refait les mêmes contrôles). */
export function validatePatientForm(v: PatientFormValues, today: string = todayIso()): string | null {
  if (!v.lastName.trim() || !v.firstName.trim()) return 'Le nom et le prénom sont obligatoires.'
  if (!v.gender) return 'Indiquez le sexe.'
  if (!v.birthDate) return 'Indiquez la date de naissance, ou un âge estimé.'
  if (v.birthDate > today) return 'La date de naissance ne peut pas être dans le futur.'
  if (v.birthDate < '1900-01-01') return 'La date de naissance est trop ancienne.'
  return null
}
