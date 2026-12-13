import { todayIso } from '@/core/format/dates'
import type { PatientFormValues } from '../types'

export interface FormProblem {
  /** Champ à corriger (attribut name du champ), pour y placer le curseur. */
  field: keyof PatientFormValues
  message: string
}

/** Contrôles faits avant l'envoi (la base refait les mêmes contrôles). */
export function validatePatientForm(v: PatientFormValues, today: string = todayIso()): FormProblem | null {
  if (!v.lastName.trim()) return { field: 'lastName', message: 'Le nom est obligatoire.' }
  if (!v.firstName.trim()) return { field: 'firstName', message: 'Le prénom est obligatoire.' }
  if (!v.gender) return { field: 'gender', message: 'Indiquez le sexe.' }
  if (!v.birthDate) return { field: 'birthDate', message: 'Indiquez la date de naissance, ou un âge estimé.' }
  if (v.birthDate > today) return { field: 'birthDate', message: 'La date de naissance ne peut pas être dans le futur.' }
  if (v.birthDate < '1900-01-01') return { field: 'birthDate', message: 'La date de naissance est trop ancienne.' }
  const phone = /^\+?[0-9][0-9 ().-]*$/
  if (v.phone.trim() && (!phone.test(v.phone.trim()) || v.phone.replace(/\D/g, '').length < 8)) {
    return { field: 'phone', message: 'Le numéro de téléphone n’est pas valide (au moins 8 chiffres).' }
  }
  if (!v.contactName.trim() && (v.contactRelationship.trim() || v.contactPhone.trim())) {
    return { field: 'contactName', message: 'Indiquez le nom de la personne à prévenir.' }
  }
  if (v.contactPhone.trim() && (!phone.test(v.contactPhone.trim()) || v.contactPhone.replace(/\D/g, '').length < 8)) {
    return { field: 'contactPhone', message: 'Le numéro de la personne à prévenir n’est pas valide.' }
  }
  return null
}
