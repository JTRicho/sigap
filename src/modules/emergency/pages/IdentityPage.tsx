import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { birthDateFromAge, birthDateFromMonths, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Notice, WriteError } from '@/modules/hospitalization/components/Parts'
import { usePatientDuplicates } from '@/modules/patients/hooks/usePatients'
import { GENDER_LABELS } from '@/modules/patients/types'
import { VisitGate } from '../components/VisitGate'
import { useIdentify } from '../hooks/useEmergency'
import type { BoardRow } from '../types'

function IdentityForm({ row }: { row: BoardRow }) {
  const navigate = useNavigate()
  const identify = useIdentify()
  const [version, setVersion] = useState(row.updated_at)
  const [f, setF] = useState({
    lastName: '', firstName: '', gender: row.gender === 'U' ? '' : row.gender, birthDate: '', age: '', months: '', phone: '',
    contactName: '', contactRelationship: '', contactPhone: '',
  })
  const [problem, setProblem] = useState<string | null>(null)
  const set = (name: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [name]: e.target.value }))
  const duplicates = usePatientDuplicates({ lastName: f.lastName, firstName: f.firstName, birthDate: f.birthDate, phone: f.phone }, true)
  const others = (duplicates.data ?? []).filter((d) => d.id !== row.patient_id)

  const age = /^\d{1,3}$/.test(f.age.trim()) && Number(f.age) <= 120 ? Number(f.age) : null
  // Avant 2 ans, les mois comptent : les repères du tri changent avec l'âge.
  const baby = f.birthDate === '' && age !== null && age < 2

  function submit() {
    if (identify.isPending) return
    if (f.lastName.trim() === '' || f.firstName.trim() === '') return setProblem('Indiquez le nom et le prénom.')
    if (!f.gender) return setProblem('Indiquez le sexe.')
    const months = /^\d{1,2}$/.test(f.months.trim()) ? Number(f.months) : null
    if (f.birthDate === '' && f.age.trim() !== '' && age === null) return setProblem('Âge estimé : de 0 à 120 ans.')
    if (baby && (months === null || Math.floor(months / 12) !== age)) {
      return setProblem(age === 0 ? 'Avant 1 an, indiquez l’âge en mois, de 0 à 11.' : 'À 1 an, indiquez l’âge total en mois, de 12 à 23.')
    }
    if (f.birthDate > todayIso()) return setProblem('La date de naissance ne peut pas être dans le futur.')
    setProblem(null)
    // Ni date ni âge : on garde l'âge estimé à l'arrivée.
    const birthDate = f.birthDate || (baby && months !== null ? birthDateFromMonths(months) : age !== null ? birthDateFromAge(age) : row.birth_date)
    identify.mutate({ visit: { id: row.visit_id, updatedAt: version }, input: { ...f, birthDate, birthDateIsEstimated: f.birthDate === '' } }, {
      onSuccess: () => void navigate('/urgences', { state: { message: `Identité complétée : ${f.lastName.trim().toUpperCase()} ${f.firstName.trim()}.` } }),
    })
  }
  if (!row.identity_pending && !identify.isSuccess) {
    return <Notice tone="info">L’identité de ce patient est déjà complétée. Elle se corrige sur <Link to={`/patients/${row.patient_id}`} className="underline">sa fiche</Link>.</Notice>
  }
  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={identify.isPending} className="grid gap-4 md:grid-cols-2">
        <TextField label="Nom" maxLength={100} value={f.lastName} autoFocus onChange={set('lastName')} />
        <TextField label="Prénom(s)" maxLength={100} value={f.firstName} onChange={set('firstName')} />
        <SelectField label="Sexe" placeholder="— choisir —" value={f.gender} onChange={set('gender')}
          options={Object.entries(GENDER_LABELS).map(([value, label]) => ({ value, label }))} />
        <TextField label="Téléphone (facultatif)" maxLength={30} value={f.phone} onChange={set('phone')} />
        <TextField label="Date de naissance" type="date" max={todayIso()} value={f.birthDate} onChange={set('birthDate')} />
        <div className="flex gap-3">
          <TextField className="flex-1" label="ou âge estimé (années)" inputMode="numeric" value={f.age} disabled={f.birthDate !== ''} onChange={set('age')} />
          {baby && <TextField className="flex-1" label="Âge total en mois" inputMode="numeric" value={f.months} onChange={set('months')} />}
        </div>
        <TextField label="Personne à prévenir (facultatif)" maxLength={150} value={f.contactName} onChange={set('contactName')} />
        <TextField label="Son lien avec le patient" maxLength={50} value={f.contactRelationship} onChange={set('contactRelationship')} />
        <TextField label="Son téléphone" maxLength={30} value={f.contactPhone} onChange={set('contactPhone')} />
      </fieldset>
      {others.length > 0 && (
        <Notice tone="error">
          <p>Un dossier semblable existe déjà. Ouvrez-le pour y lire ses antécédents et prévenez l’accueil : deux dossiers ne se réunissent pas encore.</p>
          <ul className="mt-1 list-disc pl-5">
            {others.map((d) => <li key={d.id}><Link to={`/patients/${d.id}`} target="_blank" className="underline">{d.last_name} {d.first_name}</Link> · {d.patient_number}</li>)}
          </ul>
        </Notice>
      )}
      <WriteError message={problem} error={identify.error} onResume={() => { setVersion(row.updated_at); identify.reset() }} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="module" disabled={identify.isPending}>Enregistrer l’identité</Button>
        <Link to="/urgences" className="text-sm underline">Annuler</Link>
      </div>
    </form>
  )
}

/** Vrai nom d'un patient arrivé inconnu. */
export function IdentityPage() {
  return <VisitGate title="Compléter l’identité">{(row) => <IdentityForm row={row} />}</VisitGate>
}
