import type { ReactNode } from 'react'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { numberInput } from '@/modules/purchasing/components/purchasingChecks'
import type { AssignmentDraft, DirectoryRow, IdentityDraft, Position } from '../types'
import { MARITAL_LABELS, options, PROFILE_LABELS } from './hrDisplay'

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="space-y-2"><legend className="mb-1 font-semibold text-slate-800">{title}</legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div></fieldset>
}

export function IdentityFields({ value: d, onChange }: { value: IdentityDraft; onChange: (value: IdentityDraft) => void }) {
  const text = (key: keyof IdentityDraft, label: string, max: number, type = 'text') => (
    <TextField label={label} type={type} maxLength={type === 'date' ? undefined : max} value={d[key]} onChange={(e) => onChange({ ...d, [key]: e.target.value })} />
  )
  return (
    <>
      <Group title="Profil">
        <SelectField label="Salarié ou prestataire" placeholder="Choisir" value={d.pay_profile} options={options(PROFILE_LABELS)} onChange={(e) => onChange({ ...d, pay_profile: e.target.value })} />
        <p className="self-end pb-2 text-sm sm:col-span-1 lg:col-span-2">Un salarié reçoit un bulletin de paie. Un prestataire, par exemple un médecin de passage, présente sa facture à la fin du mois.</p>
      </Group>
      <Group title="Identité">
        {text('last_name', 'Nom', 100)}
        {text('first_name', 'Prénom', 100)}
        <SelectField label="Sexe" placeholder="Choisir" value={d.sex} options={[{ value: 'F', label: 'Femme' }, { value: 'M', label: 'Homme' }]} onChange={(e) => onChange({ ...d, sex: e.target.value })} />
        {text('birth_date', 'Date de naissance', 10, 'date')}
        {text('birth_place', 'Lieu de naissance', 100)}
        {text('nationality', 'Nationalité', 60)}
        <SelectField label="Situation de famille" placeholder="Non précisée" value={d.marital_status} options={options(MARITAL_LABELS)} onChange={(e) => onChange({ ...d, marital_status: e.target.value })} />
        <TextField label="Enfants à charge" inputMode="numeric" maxLength={2} value={d.dependent_children} onChange={(e) => onChange({ ...d, dependent_children: numberInput(e.target.value) })} />
      </Group>
      <Group title="Au travail (visible de tout le personnel dans l’annuaire)">
        {text('work_phone', 'Téléphone du travail', 30, 'tel')}
        {text('work_email', 'E-mail du travail', 150, 'email')}
      </Group>
      <Group title="Coordonnées personnelles">
        {text('personal_phone', 'Téléphone personnel', 30, 'tel')}
        {text('personal_email', 'E-mail personnel', 150, 'email')}
        {text('address', 'Adresse', 300)}
        {text('emergency_contact_name', 'Personne à prévenir', 150)}
        {text('emergency_contact_phone', 'Son téléphone', 30, 'tel')}
        {text('emergency_contact_relation', 'Son lien (conjoint, frère…)', 60)}
      </Group>
      <Group title="Numéros officiels (pour la paie et les déclarations)">
        {text('national_id', 'Numéro personnel d’identification (NPI)', 40)}
        {text('cnss_number', 'Numéro CNSS', 40)}
        {text('tax_id', 'Numéro IFU', 40)}
      </Group>
    </>
  )
}

export interface AssignmentLists {
  positions: Position[]
  services: { id: string; name: string }[]
  staff: DirectoryRow[]
}

/** Poste, service et responsable ; la valeur actuelle reste proposée même si elle a été retirée des listes. */
export function AssignmentFields({ value: d, lists, employeeId, current, onChange }: {
  value: AssignmentDraft
  lists: AssignmentLists
  employeeId?: string
  current?: { service: string | null; manager: string | null; ids: AssignmentDraft }
  onChange: (value: AssignmentDraft) => void
}) {
  const services = lists.services.map((s) => ({ value: s.id, label: s.name }))
  const managers = lists.staff.filter((s) => s.employee_id !== employeeId).map((s) => ({ value: s.employee_id, label: `${s.last_name} ${s.first_name} (${s.position_name})` }))
  if (current?.ids.service_id && !services.some((s) => s.value === current.ids.service_id)) services.push({ value: current.ids.service_id, label: current.service ?? 'Service actuel' })
  if (current?.ids.manager_id && !managers.some((m) => m.value === current.ids.manager_id)) managers.push({ value: current.ids.manager_id, label: `${current.manager ?? 'Responsable actuel'} (absent de l’annuaire)` })
  return (
    <Group title="Poste">
      <SelectField label="Poste" placeholder="Choisir" value={d.position_id} options={lists.positions.filter((p) => p.is_active || p.id === current?.ids.position_id).map((p) => ({ value: p.id, label: p.name }))} onChange={(e) => onChange({ ...d, position_id: e.target.value })} />
      <SelectField label="Service" placeholder="Aucun en particulier" value={d.service_id} options={services} onChange={(e) => onChange({ ...d, service_id: e.target.value })} />
      <SelectField label="Responsable direct" placeholder="Aucun" value={d.manager_id} options={managers} onChange={(e) => onChange({ ...d, manager_id: e.target.value })} />
    </Group>
  )
}
