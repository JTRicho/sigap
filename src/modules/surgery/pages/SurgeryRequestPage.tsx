import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { Notice, TextAreaField } from '../components/Parts'
import { URGENCY_LABELS } from '../components/surgeryDisplay'
import { useProcedures, useRequestSurgery } from '../hooks/useSurgery'
import type { Urgency } from '../types'

/** Demande d'intervention pour un patient (?patient=…), depuis son dossier. */
export function SurgeryRequestPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const { user } = useAuth()
  const navigate = useNavigate()
  const patientQuery = usePatient(patientId)
  const procedures = useProcedures()
  const request = useRequestSurgery()
  const inFlight = useRef(false)
  const [procedureId, setProcedureId] = useState('')
  const [urgency, setUrgency] = useState<Urgency | ''>('')
  const [indication, setIndication] = useState('')
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const patient = patientQuery.data?.patient

  // Césarienne : seulement pour une patiente.
  const options = (procedures.data ?? [])
    .filter((p) => !p.is_caesarean || patient?.gender === 'F')
    .map((p) => ({ value: p.id, label: `${p.name} (${p.specialty})` }))

  function submit() {
    if (inFlight.current || !patient || !user?.facilityId) return
    if (!procedureId) return setFormError('Choisissez l’intervention.')
    if (!urgency) return setFormError('Indiquez le degré d’urgence.')
    if (indication.trim() === '') return setFormError('Indiquez l’indication opératoire.')
    setFormError(null)
    inFlight.current = true
    request
      .mutateAsync({ patientId: patient.id, facilityId: user.facilityId, procedureId, urgency, indication, notes })
      .then((s) => navigate(`/bloc/${s.id}`, { replace: true }), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <ModulePage color="surgery" title="Demander une intervention" icon="scalpel">
      {!patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>), puis
          « Demander une intervention ».
        </p>
      ) : patientQuery.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Ce patient est décédé : aucune intervention ne peut être demandée.</p>
      ) : (
        <form className="max-w-2xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
            </h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          <fieldset disabled={request.isPending} className="space-y-4">
            <SelectField label="Intervention" placeholder="— choisir —" options={options} value={procedureId}
              onChange={(e) => setProcedureId(e.target.value)} />
            {procedures.isError && <p role="alert" className="text-sm text-red-800">{procedures.error.message}</p>}
            <SelectField label="Degré d’urgence" placeholder="— choisir —" value={urgency}
              options={(Object.keys(URGENCY_LABELS) as Urgency[]).map((u) => ({ value: u, label: URGENCY_LABELS[u] }))}
              onChange={(e) => setUrgency(e.target.value as Urgency | '')} />
            <TextAreaField label="Indication opératoire" maxLength={500} value={indication}
              onChange={(e) => setIndication(e.target.value)} />
            <TextAreaField label="Remarques (facultatif)" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </fieldset>
          {(formError || request.error) && <Notice tone="error">{formError ?? request.error?.message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="module" disabled={request.isPending}>Envoyer la demande au bloc</Button>
            <Link to={`/patients/${patient.id}`} className="ml-auto inline-flex items-center text-sm underline">Annuler</Link>
          </div>
        </form>
      )}
    </ModulePage>
  )
}
