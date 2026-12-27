import { usePatientDue } from '../hooks/useCash'
import { formatFcfa } from './money'

/**
 * Patient décédé : simple rappel, rien n'est bloqué. La famille règle avant le retrait du corps ;
 * pour une mère décédée à l'accouchement, la caisse voit d'abord avec la direction.
 */
export function DeceasedNotice({ maternal = false, due }: { maternal?: boolean; due?: number }) {
  return (
    <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      {maternal ? (
        <><strong>Mère décédée : voir avec la direction</strong> avant de solliciter la famille.</>
      ) : (
        <><strong>Patient décédé.</strong> {due === undefined ? 'La somme due est à régler par la famille avant le retrait du corps.' : `Reste dû sur ses factures : ${formatFcfa(due)}, à régler par la famille avant le retrait du corps.`}</>
      )}
    </p>
  )
}

/** Fiche du patient décédé : ce qui reste dû sur ses factures. Rien ne s'affiche si tout est réglé. */
export function DeceasedDue({ patientId }: { patientId: string }) {
  const { data } = usePatientDue(patientId, true)
  return data ? <div className="mt-2"><DeceasedNotice due={data} /></div> : null
}
