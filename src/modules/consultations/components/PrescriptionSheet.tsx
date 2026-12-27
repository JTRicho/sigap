import { DEMO_FACILITY_NAME, DEMO_TIMEZONE } from '@/core/config/app'
import { formatAge, formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import type { Patient } from '@/modules/patients/types'

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE })

interface PrescriptionSheetProps {
  patient: Patient
  facilityName: string | null | undefined
  doctorName: string | null
  /** Absents : aperçu d'une ordonnance pas encore signée. */
  number?: string | null
  date?: string | null
  lines: { key: string; name: string; posology: string }[]
  instructions: string | null
  followUpDate: string | null
}

/** L'ordonnance telle que le patient la reçoit : aperçu pendant la consultation, puis impression une fois signée. */
export function PrescriptionSheet({ patient, facilityName, doctorName, number, date, lines, instructions, followUpDate }: PrescriptionSheetProps) {
  return (
    <article className="sigap-print mx-auto max-w-xl space-y-5 text-sm text-slate-900">
      <header className="flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
        <div>
          <p className="text-base font-semibold">{DEMO_FACILITY_NAME}</p>
          {facilityName && <p className="text-slate-600">{facilityName}</p>}
          <p className="mt-1 font-semibold">{doctorName}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">Ordonnance</p>
          {number && date ? (
            <>
              <p className="font-mono">{number}</p>
              <p>Le {formatTimestampDate(date)} à {timeFormat.format(new Date(date))}</p>
            </>
          ) : <p className="font-semibold text-amber-900">Aperçu, pas encore signée</p>}
        </div>
      </header>
      <p>
        <span className="text-slate-600">Patient : </span>
        <span className="font-semibold">{patientFullName(patient)}</span>
        {' · '}{/* Âge au jour de l'ordonnance (une réimpression garde l'âge d'alors). */}
        {formatAge(patient.birth_date, patient.birth_date_is_estimated, date ? todayIso(new Date(date)) : undefined)}
        {' · '}<span className="font-mono">{patient.patient_number}</span>
      </p>
      <ol className="list-decimal space-y-2 pl-5">
        {lines.map((l) => (
          <li key={l.key}>
            <p className="font-semibold">{l.name}</p>
            {l.posology && <p>{l.posology}</p>}
          </li>
        ))}
      </ol>
      {instructions && <p className="whitespace-pre-line">{instructions}</p>}
      {followUpDate && <p>À revoir le {formatDate(followUpDate)}.</p>}
      <footer className="flex justify-end pt-8">
        <div className="w-56 border-t border-slate-400 pt-1 text-center text-slate-600">Signature et cachet</div>
      </footer>
    </article>
  )
}
