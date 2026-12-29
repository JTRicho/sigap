import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { medicationLabel, posology } from '../components/consultationForm'
import { PrescriptionSheet } from '../components/PrescriptionSheet'
import { useConsultation } from '../hooks/useConsultations'

/** Ordonnance signée, prévue pour l'impression depuis le navigateur. */
export function PrescriptionPrintPage() {
  const { consultationId = '' } = useParams()
  const { user } = useAuth()
  const { data, isPending, isError, error } = useConsultation(consultationId)
  const patientQuery = usePatient(data?.consultation.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const prescription = data?.prescription
  const printable = data?.consultation.status === 'SIGNED' && prescription?.prescription_number

  return (
    <ModulePage
      color="consultation"
      title="Ordonnance"
      icon="stethoscope"
      actions={printable && patient ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={`/consultations/${consultationId}`} className="text-sm font-medium text-(--mod) underline">Retour à la consultation</Link>}
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !prescription ? (
        <p className="text-slate-700">Cette consultation n’a pas d’ordonnance.</p>
      ) : !printable ? (
        <p className="text-slate-700">
          {data.consultation.status === 'ABANDONED'
            ? 'Cette consultation a été abandonnée : son ordonnance n’a pas été délivrée.'
            : 'L’ordonnance sera imprimable une fois la consultation signée.'}
        </p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-600">Chargement…</p>
      ) : (
        <PrescriptionSheet
          patient={patient}
          facilityName={user?.facilityName}
          doctorName={data.signerName}
          number={prescription.prescription_number}
          date={prescription.prescription_date}
          lines={prescription.items.map((i) => ({ key: i.id, name: medicationLabel(i).replace(' (DCI : non précisée)', ''), posology: posology(i) }))}
          instructions={prescription.instructions}
          followUpDate={data.consultation.follow_up_date}
        />
      )}
    </ModulePage>
  )
}
