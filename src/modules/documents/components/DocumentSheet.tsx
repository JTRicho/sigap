import type { ReactNode } from 'react'
import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import type { MedicalDocument, PrintKind } from '../types'
import { KIND_LABELS, birthText, babyText, dayAndTime, feminine, isReport, pregnancyAge, presenceText } from './documentDisplay'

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
    case 'PREGNANCY':
      return (
        <Line>
          certifie avoir examiné le {formatDate(f.examined_on)} {who}, et qu’elle était enceinte à cette date. La grossesse était alors de{' '}
          <strong>{pregnancyAge(f.gestational_days ?? 0)}</strong>, pour un terme prévu {f.due_is_estimated ? 'vers le' : 'le'} <strong>{formatDate(f.due_on)}</strong>.
        </Line>
      )
    case 'DELIVERY':
      return (
        <>
          <Line>
            certifie, d’après le dossier d’accouchement n° {f.delivery_number}, que {who}, a accouché {f.outside ? 'hors de notre établissement' : 'dans notre établissement'} le{' '}
            <strong>{formatTimestampDate(f.delivered_at)}</strong>{f.outside && ', selon les déclarations recueillies, avant d’être prise en charge ici'}. Elle a mis au monde :
          </Line>
          <ul className="list-disc space-y-0.5 pl-6">{f.babies?.map((b, i) => <li key={i}>{babyText(b)}</li>)}</ul>
          <Line>Ce certificat ne remplace pas la déclaration à l’état civil.</Line>
        </>
      )
    case 'FITNESS': {
      const what = f.purpose === 'WORK' ? 'au poste de travail suivant' : 'à la pratique du sport suivant'
      return (
        <>
          <Line>certifie avoir examiné le {formatDate(f.examined_on)} {who}, et conclut qu’au jour de l’examen cette personne est :</Line>
          <Line><strong>{f.conclusion === 'UNFIT' ? 'INAPTE' : f.conclusion === 'LIMITED' ? 'APTE AVEC RÉSERVES' : 'APTE'}</strong> {what} : <strong>{f.activity}</strong>.</Line>
          {f.limits && <p className="whitespace-pre-wrap break-words leading-relaxed">Réserves : {f.limits}</p>}
        </>
      )
    }
    case 'WORK_RETURN':
      return (
        <>
          <Line>certifie avoir examiné le {formatDate(f.examined_on)} {who}, et que son état de santé permet la reprise du travail à partir du <strong>{formatDate(f.return_on)}</strong>{f.limits ? ', avec les réserves suivantes :' : '.'}</Line>
          {f.limits && <p className="whitespace-pre-wrap break-words leading-relaxed">{f.limits}</p>}
        </>
      )
    case 'INJURY':
    case 'WORK_ACCIDENT':
      return (
        <>
          <Line>
            certifie avoir examiné le <strong>{f.examined_at && dayAndTime(f.examined_at)}</strong> {who}
            {f.occurred_on && <>, qui déclare un accident du travail survenu le <strong>{formatDate(f.occurred_on)}</strong></>}.
          </Line>
          <div>
            <h3 className="font-semibold">Déclarations recueillies</h3>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{f.declared}</p>
          </div>
          <div>
            <h3 className="font-semibold">Constatations du médecin</h3>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{f.body}</p>
          </div>
          <Line>
            Incapacité totale de travail : {f.incapacity_days === undefined ? <strong>non évaluée à ce jour</strong>
              : <><strong>{f.incapacity_days === 0 ? 'aucune' : `${f.incapacity_days} jour${f.incapacity_days > 1 ? 's' : ''}`}</strong>, sauf complication</>}.
          </Line>
        </>
      )
    case 'MEDICAL_REPORT':
    case 'OPERATIVE_REPORT':
      return (
        <>
          <Line>Patient{e} : {who}.</Line>
          <Line>{f.surgery_number ? <>Intervention n° {f.surgery_number} du <strong>{formatDate(f.examined_on)}</strong></> : <>Consultation du <strong>{formatDate(f.examined_on)}</strong></>}.</Line>
          {f.sections?.map((x) => (
            <div key={x.title}>
              <h3 className="break-after-avoid font-semibold">{x.title}</h3>
              <p className="whitespace-pre-wrap break-words leading-relaxed">{x.text}</p>
            </div>
          ))}
          {f.addenda?.map((a) => (
            <div key={a.at}>
              <h3 className="break-after-avoid font-semibold">Avenant du {dayAndTime(a.at)}, {a.author}</h3>
              <p className="whitespace-pre-wrap break-words leading-relaxed">{a.text}</p>
            </div>
          ))}
        </>
      )
    case 'DEATH':
      return (
        <>
          <Line>
            certifie avoir constaté dans notre établissement, le <strong>{f.examined_at && dayAndTime(f.examined_at)}</strong>, le décès de {who}
            {patient.national_id ? `, numéro personnel d’identification (NPI) ${patient.national_id}` : ''}.{' '}
            {f.before_arrival ? `Le décès serait survenu avant l’arrivée, le ` : 'Le décès est survenu le '}
            <strong>{f.died_at && dayAndTime(f.died_at)}</strong>{f.before_arrival && ', selon les déclarations recueillies'}.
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
    <article className={`${printing ? 'sigap-print' : ''} mx-auto max-w-2xl rounded-sm border border-slate-300 p-8 text-[15px] text-slate-900 print:border-0 print:p-0`}>
      {/* Un tableau : son en-tête se répète en haut de chaque page imprimée. */}
      <table role="presentation" className="w-full">
        <thead><tr><td className="pb-5">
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
        </td></tr></thead>
        <tbody><tr className="break-inside-auto!"><td className="space-y-5">
      {d.status === 'CANCELLED' && <p className="border-2 border-red-700 p-2 text-center font-bold uppercase text-red-800">Document annulé</p>}
      <h2 className="pt-2 text-center text-xl font-semibold uppercase tracking-wide">
        {KIND_LABELS[d.kind]}{facts.extends_number ? ' (prolongation)' : ''}
      </h2>
      <div className="space-y-3">
        <Line>
          {isReport(d.kind) ? 'Compte rendu établi par ' : 'Je soussigné(e), '}<strong>{signer.name ?? '—'}</strong>{medical ? signer.title && `, ${signer.title.toLowerCase()}` : ', membre du personnel de l’établissement'}
          {medical && <>, inscrit(e) à l’Ordre sous le n° <span className="whitespace-nowrap">{signer.license ?? '……………………'}</span></>}{isReport(d.kind) ? '.' : ','}
        </Line>
        <Body document={d} />
        {facts.diagnosis && <Line>Diagnostic, écrit à la demande du patient : {facts.diagnosis}.</Line>}
        {facts.replaces_number && <Line>Ce document annule et remplace le n° {facts.replaces_number}.</Line>}
        <Line>
          {d.kind === 'DEATH'
            ? 'Certificat remis à la famille pour servir et valoir ce que de droit.'
            : isReport(d.kind)
              ? 'Copie du compte rendu signé dans le dossier, remise au patient ou à son représentant légal pour son suivi médical.'
            : facts.requisition
              ? `Document établi sur réquisition (${facts.requisition}), et remis à l’autorité qui l’a demandé.`
            : patient.deceased
              ? `Document établi à la demande d’un ayant droit ${patient.gender === 'F' ? 'de la défunte' : 'du défunt'}, pour servir et valoir ce que de droit.`
              : 'Document établi à la demande de la personne concernée ou de son représentant légal, et remis en main propre pour servir et valoir ce que de droit.'}
        </Line>
      </div>
      <footer className="break-inside-avoid space-y-1 pt-2">
        <p className="text-right">Fait le {formatTimestampDate(d.signed_at)}</p>
        <p className="pb-24 text-right">Signature manuscrite et cachet :</p>
        <p className="border-t border-slate-300 pt-2 text-xs text-slate-700">
          Pour vérifier ce document, appelez {facility.name}{facility.phone ? ` au ${facility.phone}` : ''} et donnez son numéro
          {d.document_number ? ` : ${d.document_number}` : ''}. Il n’est valable que signé à la main.
        </p>
      </footer>
        </td></tr></tbody>
      </table>
    </article>
  )
}
