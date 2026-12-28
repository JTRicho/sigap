import { todayIso } from '@/core/format/dates'
import type { PatientFormValues } from '../types'

export interface FormProblem {
  /** Champ à corriger (attribut name du champ), pour y placer le curseur. */
  field: keyof PatientFormValues
  message: string
}

/** Chiffres utiles d'un numéro, sans l'indicatif du Bénin (même règle que app.phone_digits). */
export function phoneDigits(raw: string): string {
  return raw.replace(/\D/g, '').replace(/^(00)?229(?=\d{8,})/, '')
}

/** Vide = valide (champ facultatif) ; sinon chiffres, espaces, + ( ) . - et 8 à 15 chiffres. */
function isValidPhone(raw: string): boolean {
  const value = raw.trim()
  if (!value) return true
  const digits = phoneDigits(value).length
  return /^\+?[0-9][0-9 ().-]*$/.test(value) && digits >= 8 && digits <= 15
}

/** Contrôles faits avant l'envoi (la base refait les mêmes contrôles). */
export function validatePatientForm(v: PatientFormValues, today: string = todayIso()): FormProblem | null {
  if (!v.lastName.trim()) return { field: 'lastName', message: 'Le nom est obligatoire.' }
  if (!v.firstName.trim()) return { field: 'firstName', message: 'Le prénom est obligatoire.' }
  if (!v.gender) return { field: 'gender', message: 'Indiquez le sexe.' }
  if (!v.birthDate) return { field: 'birthDate', message: 'Indiquez la date de naissance, ou un âge estimé.' }
  if (v.birthDate > today) return { field: 'birthDate', message: 'La date de naissance ne peut pas être dans le futur.' }
  if (v.birthDate < '1900-01-01') return { field: 'birthDate', message: 'La date de naissance est trop ancienne.' }
  if (v.nationalId.trim() && !/^\d{8,15}$/.test(v.nationalId.replace(/\s/g, ''))) {
    return { field: 'nationalId', message: 'Le numéro personnel d’identification (NPI) n’a que des chiffres (8 à 15).' }
  }
  if (!isValidPhone(v.phone)) {
    return { field: 'phone', message: 'Le numéro de téléphone n’est pas valide (8 à 15 chiffres).' }
  }
  if (!v.contactName.trim() && (v.contactRelationship.trim() || v.contactPhone.trim())) {
    return { field: 'contactName', message: 'Indiquez le nom de la personne à prévenir.' }
  }
  if (!isValidPhone(v.contactPhone)) {
    return { field: 'contactPhone', message: 'Le numéro de la personne à prévenir n’est pas valide (8 à 15 chiffres).' }
  }
  return null
}
