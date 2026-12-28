import type { ReactNode } from 'react'
import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import type { MedicalDocument, PrintKind } from '../types'
import { KIND_LABELS, birthText, dayAndTime, feminine, presenceText } from './documentDisplay'

const Line = ({ children }: { children: ReactNode }) => <p className="leading-relaxed">{children}</p>

/** Phrase propre à chaque document, écrite avec les seuls faits figés à la signature. */
function Body({ document: d }: { document: MedicalDocument }) {
  const { patient, facts: f } = d.content
  const e = feminine(patient.gender)
  const who = <><strong>{patientFullName({ ...patient, middle_name: patient.middle_name ?? null })}</strong>, {birthText(patient)}</>
  switch (d.kind) {
    case 'GENERAL':
      return (
        <>
          <Line>certifie avoir examiné le {formatDate(f.examined_on)} {who}, et avoir constaté ce qui suit :</Line>
          <p className="whitespace-pre-wrap break-words leading-relaxed">{f.body}</p>
        </>
      )
    case 'REST':
      return (
        <>
          <Line>
            certifie avoir examiné le {formatDate(f.examined_on)} {who}, et que son état de santé nécessite {f.extends_number ? 'une prolongation du repos' : 'un repos'} de{' '}
            <strong>{f.rest_days} jour{(f.rest_days ?? 0) > 1 ? 's' : ''}</strong>, du <strong>{formatDate(f.rest_from)}</strong> au <strong>{formatDate(f.rest_until)}</strong> inclus, sauf complication.
          </Line>
          {f.extends_number && <Line>Cette prolongation fait suite au certificat n° {f.extends_number}.</Line>}
        </>
      )
    case 'HOSPITALIZATION':
      return (
        <Line>
          atteste que {who}, {f.discharged_at
            ? <>a été hospitalisé{e} dans notre établissement{f.service ? ` (service : ${f.service})` : ''} du <strong>{formatTimestampDate(f.admitted_at)}</strong> au <strong>{formatTimestampDate(f.discharged_at)}</strong>.</>
            : <>est hospitalisé{e} dans notre établissement{f.service ? ` (service : ${f.service})` : ''} depuis le <strong>{formatTimestampDate(f.admitted_at)}</strong>, et y est toujours hospitalisé{e} à ce jour.</>}
        </Line>
      )
    case 'CARE':
      return (
        <>
          <Line>atteste que {who}, a reçu des soins dans notre établissement :</Line>
          <ul className="list-disc space-y-0.5 pl-6">
            {f.care_days?.map((c) => <li key={`${c.day}-${c.label}`}>le {formatDate(c.day)} : {c.label.toLowerCase()}</li>)}
          </ul>
        </>
      )
    case 'PRESENCE':
      return <Line>atteste que {who}, était présent{e} dans notre établissement {presenceText(f)}.</Line>
    case 'DEATH':
      return (
        <>
          <Line>
            certifie que {who}{patient.national_id ? `, numéro personnel d’identification (NPI) ${patient.national_id}` : ''}, est décédé{e} le{' '}
            <strong>{f.died_at && dayAndTime(f.died_at)}</strong>, et avoir constaté ce décès dans notre établissement le <strong>{f.examined_at && dayAndTime(f.examined_at)}</strong>.
          </Line>
          <Line>Obstacle judiciaire à l’inhumation : <strong>{f.legal_obstacle ? 'OUI' : 'NON'}</strong>.</Line>
        </>
      )
  }
}

/** Le document tel qu'il s'imprime. Sans numéro : aperçu avant la signature. */
export function DocumentSheet({ document: d, printKind, printing = false }: { document: MedicalDocument; printKind?: PrintKind | null; printing?: boolean }) {
  const { facility, signer, patient, facts } = d.content
  const medical = d.kind !== 'PRESENCE'
  return (
    <article className={`${printing ? 'sigap-print' : ''} mx-auto max-w-2xl space-y-5 rounded-sm border border-slate-300 p-8 text-[15px] text-slate-900 print:border-0 print:p-0`}>
      <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2 text-sm">
        <div>
          <p className="text-base font-semibold">{facility.name}</p>
          {facility.address && <p className="text-slate-700">{facility.address}</p>}
          {facility.phone && <p className="text-slate-700">Tél. {facility.phone}</p>}
        </div>
        <div className="text-right">
          <p className="font-mono">{d.document_number ?? 'Numéro donné à la signature'}</p>
          <p className="text-slate-700">Dossier {patient.patient_number}</p>
          {printKind === 'DUPLICATE' && <p className="font-bold uppercase tracking-widest">Duplicata</p>}
        </div>
      </header>
      {d.status === 'CANCELLED' && <p className="border-2 border-red-700 p-2 text-center font-bold uppercase text-red-800">Document annulé</p>}
      <h2 className="pt-2 text-center text-xl font-semibold uppercase tracking-wide">
        {KIND_LABELS[d.kind]}{facts.extends_number ? ' (prolongation)' : ''}
      </h2>
      <div className="space-y-3">
        <Line>
          Je soussigné(e), <strong>{signer.name ?? '—'}</strong>{signer.title ? `, ${signer.title.toLowerCase()}` : ''}
          {medical && <>, inscrit(e) à l’Ordre sous le n° <span className="whitespace-nowrap">{signer.license ?? '……………………'}</span></>},
        </Line>
        <Body document={d} />
        {facts.diagnosis && <Line>Diagnostic, écrit à la demande du patient : {facts.diagnosis}.</Line>}
        {facts.replaces_number && <Line>Ce document annule et remplace le n° {facts.replaces_number}.</Line>}
        <Line>
          {d.kind === 'DEATH'
            ? 'Certificat remis à la famille pour servir et valoir ce que de droit.'
            : 'Document établi à la demande de la personne concernée ou de son représentant légal, et remis en main propre pour servir et valoir ce que de droit.'}
        </Line>
      </div>
      <footer className="space-y-1 pt-2">
        <p className="text-right">Fait le {formatTimestampDate(d.signed_at)}</p>
        <p className="pb-24 text-right">Signature manuscrite et cachet :</p>
        <p className="border-t border-slate-300 pt-2 text-xs text-slate-700">
          Pour vérifier ce document, appelez {facility.name}{facility.phone ? ` au ${facility.phone}` : ''} et donnez son numéro
          {d.document_number ? ` : ${d.document_number}` : ''}. Il n’est valable que signé à la main.
        </p>
      </footer>
    </article>
  )
}
