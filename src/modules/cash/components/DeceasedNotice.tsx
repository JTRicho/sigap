import { useMaternalDeath, usePatientDue } from '../hooks/useCash'
import { formatFcfa } from './money'

/**
 * Patient décédé : la famille règle avant le retrait du corps, bloqué jusque-là sur sa fiche (BodyReleaseCard) ;
 * pour une mère décédée en maternité, la caisse voit d'abord avec la direction, quelle que soit la facture.
 */
export function DeceasedNotice({ patientId, due }: { patientId: string; due?: number }) {
  const maternal = useMaternalDeath(patientId)
  if (maternal.isPending) return null
  return (
    <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      {/* En cas de doute (lecture impossible), on ne sollicite pas la famille sans avis. */}
      {maternal.data || maternal.isError ? (
        <><strong>{maternal.data ? 'Mère décédée' : 'Patient décédé'} : voir avec la direction</strong> avant de solliciter la famille.</>
      ) : (
        <><strong>Patient décédé.</strong> {due === undefined ? 'La somme due est à régler par la famille avant le retrait du corps.' : `Reste dû sur ses factures : ${formatFcfa(due)}, à régler par la famille avant le retrait du corps. Les actes pas encore facturés s’y ajoutent.`}</>
      )}
    </p>
  )
}

/** Fiche du patient décédé : ce qui reste dû sur ses factures. Rien ne s'affiche si tout est réglé. */
export function DeceasedDue({ patientId }: { patientId: string }) {
  const { data } = usePatientDue(patientId, true)
  return data ? <div className="mt-2"><DeceasedNotice patientId={patientId} due={data} /></div> : null
}
