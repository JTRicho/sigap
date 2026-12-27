import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import type { ServiceError } from '@/core/data/serviceError'
import { ageInYears } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { VitalSignsForm } from '@/modules/vitals/components/VitalSignsForm'
import { VitalsTable } from '@/modules/vitals/components/VitalsTable'
import { toFormValues } from '@/modules/vitals/components/vitalValues'
import { useCorrectVitals, usePatientVitals, useRecordVitals } from '@/modules/vitals/hooks/useVitals'
import type { VitalSignsWithAuthor } from '@/modules/vitals/types'

/** Fenêtre de saisie : nouvelle prise, ou complément de celle de l'infirmier. */
function VitalsDialog({ row, isAdult, patientId, facilityId, encounterId, onClose }: {
  /** Prise à compléter ; absente : nouvelle prise. */
  row?: VitalSignsWithAuthor
  isAdult: boolean
  patientId: string
  facilityId: string
  encounterId: string
  onClose: () => void
}) {
  const record = useRecordVitals()
  const correct = useCorrectVitals(row?.id ?? '')
  // La consultation en cours n'est pas à recharger : rouvrir cette fenêtre suffit.
  const correctError = (correct.error as ServiceError | null)?.code === '40001'
    ? 'Un collègue vient de modifier ces constantes. Fermez cette fenêtre et rouvrez-la pour repartir de ses valeurs.'
    : correct.error?.message ?? null
  const busy = record.isPending || correct.isPending
  return (
    <Dialog title={row ? 'Compléter ou corriger les constantes' : 'Prendre les constantes'} size="lg" color="vitals" locked={busy} onClose={onClose}>
      <VitalSignsForm
        initialValues={row ? toFormValues(row) : undefined}
        isAdult={isAdult}
        submitLabel="Enregistrer les constantes"
        onCancel={onClose}
        submitting={busy}
        serverError={record.error?.message ?? correctError}
        onSubmit={(measures) => {
          const sent = row
            ? correct.mutateAsync({ expectedUpdatedAt: row.updated_at, measures })
            : record.mutateAsync({ patientId, facilityId, encounterId, measures })
          sent.then(onClose, () => undefined)
        }}
      />
    </Dialog>
  )
}

/**
 * Constantes pendant la consultation : celles de la venue, que le médecin complète ou corrige sans quitter
 * son formulaire, et les précédentes pour comparer. Enregistrées tout de suite, à part du brouillon.
 */
export function ConsultationVitals({ patientId, birthDate, facilityId, encounterId }: {
  patientId: string
  birthDate: string
  facilityId: string
  encounterId: string
}) {
  const canView = useCan('vitals.view')
  const canCreate = useCan('vitals.create')
  const canUpdate = useCan('vitals.update')
  const { data, isPending, isError, error } = usePatientVitals(patientId, canView, 60_000)
  const [editing, setEditing] = useState<VitalSignsWithAuthor | 'new' | null>(null)
  if (!canView) return null
  const isAdult = ageInYears(birthDate) >= 15
  const ofVisit = (data ?? []).filter((v) => v.encounter_id === encounterId)
  const rows = [...ofVisit, ...(data ?? []).filter((v) => v.encounter_id !== encounterId)].slice(0, Math.max(3, ofVisit.length))
  return (
    <>
      {isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="text-sm text-red-800">{error.message}</p> : (
          <>
            {ofVisit.length === 0 && <p className="text-sm font-medium text-amber-900">Aucune constante prise pendant cette venue.</p>}
            {rows.length > 0 && (
              <VitalsTable rows={rows} caption="Constantes du patient" isAdult={() => isAdult}
                action={canUpdate ? (row) => row.encounter_id === encounterId && (
                  <button type="button" className="min-h-6 text-sm font-medium text-(--mod) underline" onClick={() => setEditing(row)}>Compléter ou corriger</button>
                ) : undefined} />
            )}
          </>
        )}
      {canCreate && (
        <Button variant="dark" icon="plus" onClick={() => setEditing('new')}>{ofVisit.length === 0 ? 'Prendre les constantes' : 'Nouvelle prise'}</Button>
      )}
      {editing && (
        <VitalsDialog row={editing === 'new' ? undefined : editing} isAdult={isAdult} patientId={patientId} facilityId={facilityId}
          encounterId={encounterId} onClose={() => setEditing(null)} />
      )}
    </>
  )
}
