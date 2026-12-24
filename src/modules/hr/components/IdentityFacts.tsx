import { ageInYears, formatDate } from '@/core/format/dates'
import type { Employee } from '../types'
import { MARITAL_LABELS } from './hrDisplay'
import { Fact } from './Parts'

/** Identité, coordonnées et numéros officiels, en lecture. */
export function IdentityFacts({ employee: e }: { employee: Employee }) {
  return (
    <dl className="grid max-w-5xl grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
      <Fact label="Naissance">{formatDate(e.birth_date)} ({ageInYears(e.birth_date)} ans){e.birth_place && `, ${e.birth_place}`}</Fact>
      <Fact label="Sexe">{e.sex === 'F' ? 'Femme' : 'Homme'}</Fact>
      <Fact label="Nationalité">{e.nationality}</Fact>
      <Fact label="Famille">{[e.marital_status && MARITAL_LABELS[e.marital_status], e.dependent_children > 0 && `${e.dependent_children} enfant${e.dependent_children > 1 ? 's' : ''} à charge`].filter(Boolean).join(', ')}</Fact>
      <Fact label="Téléphone du travail">{e.work_phone}</Fact>
      <Fact label="E-mail du travail">{e.work_email}</Fact>
      <Fact label="Téléphone personnel">{e.personal_phone}</Fact>
      <Fact label="E-mail personnel">{e.personal_email}</Fact>
      <Fact label="Adresse">{e.address}</Fact>
      <Fact label="Personne à prévenir">{[e.emergency_contact_name, e.emergency_contact_relation, e.emergency_contact_phone].filter(Boolean).join(', ')}</Fact>
      <Fact label="NPI">{e.national_id}</Fact>
      <Fact label="Numéro CNSS">{e.cnss_number}</Fact>
      <Fact label="Numéro IFU">{e.tax_id}</Fact>
    </dl>
  )
}
