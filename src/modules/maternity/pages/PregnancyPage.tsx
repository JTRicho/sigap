import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { AddendaSection, type AddendumTarget } from '../components/AddendaSection'
import { ClosePregnancySection } from '../components/ClosePregnancySection'
import {
  END_TYPE_LABELS, formatGestationalAge, formatGravidaParity, gestationalAgeDays, MODE_LABELS,
} from '../components/maternityDisplay'
import { DeliveryBadge, Field, HighRiskBadge, LINK_BUTTON_MAIN, Notice, PregnancyBadge, Section } from '../components/Parts'
import { PregnancyForm } from '../components/PregnancyForm'
import { ScreeningSection } from '../components/ScreeningSection'
import { VisitsSection } from '../components/VisitsSection'
import { useCompleteTicket, usePregnancy, useUpdatePregnancy } from '../hooks/useMaternity'
import type { EndType, PregnancyDetail, PregnancyStatus, RiskLevel } from '../types'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import { ImagingOrdersCard } from '@/modules/imaging/components/ImagingOrdersCard'
import { LabOrdersCard } from '@/modules/laboratory/components/LabOrdersCard'

/** Fin du passage au poste de consultation, une fois la CPN enregistrée. */
function PassageBanner({ ticketId, visitDone }: { ticketId: string; visitDone: boolean }) {
  const complete = useCompleteTicket()
  const navigate = useNavigate()
  const inFlight = useRef(false)
  function finish() {
    if (inFlight.current) return
    inFlight.current = true
    complete.mutateAsync(ticketId).then(() => navigate('/file-attente'), () => undefined)
      .finally(() => { inFlight.current = false })
  }
  return (
    <div className="space-y-2 rounded-sm border border-(--mod) p-3">
      {visitDone ? (
        <>
          <p className="text-sm text-slate-800">CPN enregistrée pour ce passage. Vous pouvez terminer le passage de la patiente.</p>
          <Button variant="module" disabled={complete.isPending} onClick={finish}>Terminer le passage</Button>
        </>
      ) : (
        <p className="text-sm text-slate-800">
          Patiente appelée depuis la file d’attente : la CPN enregistrée ici sera rattachée à ce passage.
        </p>
      )}
      {complete.error && <Notice tone="error">{complete.error.message}</Notice>}
    </div>
  )
}

function Summary({ detail, canEdit }: { detail: PregnancyDetail; canEdit: boolean }) {
  const p = detail.pregnancy
  const update = useUpdatePregnancy(p.id)
  const [editing, setEditing] = useState(false)
  // Version lue à l'ouverture du formulaire : un changement fait entre-temps provoque un conflit (pas d'écrasement).
  const [version, setVersion] = useState(p.updated_at)
  const ga = p.status === 'ONGOING' ? formatGestationalAge(gestationalAgeDays(p.lmp_date, p.expected_due_date, todayIso())) : ''
  return (
    <Section
      title="Grossesse"
      aside={canEdit && !editing && <Button variant="outline" onClick={() => { update.reset(); setVersion(p.updated_at); setEditing(true) }}>Modifier</Button>}
    >
      {editing ? (
        <PregnancyForm
          initial={p}
          submitLabel="Enregistrer"
          pending={update.isPending}
          serverError={update.error?.message ?? null}
          onCancel={() => setEditing(false)}
          onSubmit={(input) => update.mutateAsync({ version, input }).then(() => setEditing(false))}
        />
      ) : (
        <dl className="grid gap-3 sm:grid-cols-3">
          <Field label="Terme aujourd’hui" value={ga} />
          <Field label="Terme prévu" value={p.expected_due_date ? `${formatDate(p.expected_due_date)}${p.due_date_is_estimated ? ' (estimé)' : ''}` : ''} />
          <Field label="Dernières règles" value={formatDate(p.lmp_date)} />
          <Field label="Gestité / parité" value={formatGravidaParity(p.gravida, p.parity)} />
          <Field label="Référent" value={detail.referentName} />
          <Field label="CPN faites ailleurs" value={p.prior_visits_elsewhere} />
          <Field label="Risque" value={p.risk_level === 'HIGH' ? 'Grossesse à risque' : 'Normal'} />
          <div className="sm:col-span-2"><Field label="Facteurs de risque" value={p.risk_factors} /></div>
          <div className="sm:col-span-3"><Field label="Remarques" value={p.notes} /></div>
        </dl>
      )}
    </Section>
  )
}

/** Dossier d'une grossesse : suivi, CPN, dépistages, accouchement, avenants. */
export function PregnancyPage() {
  const { pregnancyId = '' } = useParams()
  const [params] = useSearchParams()
  const ticketId = params.get('ticket')
  const venueId = params.get('venue')
  const { user } = useAuth()
  const mayFollow = useCan('maternity.follow_pregnancy')
  const mayDeliver = useCan('maternity.record_delivery')
  const { data, isPending, isError, error, refetch } = usePregnancy(pregnancyId)

  if (isPending) return <ModulePage color="maternity" title="Grossesse" icon="baby"><p className="text-slate-600">Chargement…</p></ModulePage>
  if (isError || !data) {
    return (
      <ModulePage color="maternity" title="Grossesse" icon="baby">
        {isError ? <p role="alert" className="text-red-800">{error.message}</p> : <p className="text-slate-700">Cette grossesse est introuvable.</p>}
      </ModulePage>
    )
  }

  const p = data.pregnancy
  // Dossier tenu par un autre site : lecture seule (seul le site qui le tient écrit).
  const otherSite = p.facility_id !== user?.facilityId
  const canFollow = mayFollow && !otherSite
  const canDeliver = mayDeliver && !otherSite
  const ongoing = p.status === 'ONGOING'
  const openDelivery = data.deliveries.find((d) => d.status === 'IN_LABOR' || d.status === 'DELIVERED')
  const passage = Boolean(ticketId && venueId) && ongoing
  // CPN déjà notée pour ce passage (même après un rechargement de la page).
  const visitDone = passage && data.visits.some((v) => v.encounter_id === venueId)
  // Avenants possibles : sur chaque CPN (suivi de grossesse).
  const targets: AddendumTarget[] = canFollow
    ? data.visits.map((v) => ({ document: 'ANTENATAL_VISIT', documentId: v.id, label: `CPN ${v.visit_number} du ${formatDayTime(v.visited_at)}` }))
    : []
  const visitNumber = new Map(data.visits.map((v) => [v.id, v.visit_number]))
  const lastVisit = data.visits.reduce<(typeof data.visits)[number] | undefined>(
    (last, v) => (!last || v.visited_at > last.visited_at ? v : last), undefined)
  const deliveryNumber = new Map(data.deliveries.map((d) => [d.id, d.delivery_number]))

  return (
    <ModulePage color="maternity" title={`Grossesse ${p.pregnancy_number}`} icon="baby">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              {data.patient ? (
                <Link to={`/patients/${data.patient.id}`} className="hover:underline">
                  {data.patient.last_name} {data.patient.first_name}
                </Link>
              ) : p.pregnancy_number}
            </h2>
            <p className="text-sm text-slate-700">
              {data.patient && <span className="font-mono">{data.patient.patient_number}</span>} · ouvert le {formatDayTime(p.created_at)}
              {p.opened_at_admission && ' (à l’admission en salle de naissance)'}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <HighRiskBadge high={p.risk_level === 'HIGH'} />
            <PregnancyBadge status={p.status as PregnancyStatus} />
            {data.patient && ongoing && <IssueDocumentLink patientId={data.patient.id} grossesse={p.id} />}
          </div>
        </div>

        {otherSite && (
          <Notice tone="info">Ce dossier est tenu par un autre site de la clinique : vous pouvez le lire, pas le modifier (si vous travaillez aussi sur ce site, changez de site). Une admission en salle de naissance ici fait passer le suivi sur votre site.</Notice>
        )}
        {passage && ticketId && <PassageBanner ticketId={ticketId} visitDone={visitDone} />}

        {!ongoing && p.ended_at && (
          <Notice tone="info">
            {p.status === 'TRANSFERRED' ? 'Suivie ailleurs' : p.status === 'CANCELLED' ? 'Dossier annulé' : `Arrêt : ${END_TYPE_LABELS[p.end_type as EndType] ?? ''}`}
            {' '}le {formatDayTime(p.ended_at)}{data.endedByName ? ` par ${data.endedByName}` : ''}. Motif : {p.end_reason}
          </Notice>
        )}

        <Summary detail={data} canEdit={canFollow && ongoing} />

        <VisitsSection
          pregnancyId={p.id}
          visits={data.visits}
          currentRisk={p.risk_level as RiskLevel}
          canRecord={canFollow && ongoing && !openDelivery && !(passage && visitDone)}
          encounterId={passage ? venueId : null}
          startOpen={passage && !visitDone}
          onRecorded={() => void refetch()}
        />

        {data.patient && (
          <LabOrdersCard
            patientId={data.patient.id}
            deceased={data.patient.status === 'DECEASED'}
            title="Examens prénatals"
            // Demande rattachée à la dernière CPN ; la liste montre les examens de toutes les CPN de cette grossesse.
            // Sans CPN (ou grossesse terminée) : demander depuis la fiche de la patiente.
            origin={lastVisit ? { antenatalVisitId: lastVisit.id } : {}}
            canRequestHere={ongoing && lastVisit !== undefined}
            note={lastVisit ? `La demande sera rattachée à la CPN ${lastVisit.visit_number} du ${formatDayTime(lastVisit.visited_at)}.` : undefined}
            filter={(o) => o.antenatal_visit_id !== null && visitNumber.has(o.antenatal_visit_id)}
          />
        )}

        {data.patient && (
          <ImagingOrdersCard
            patientId={data.patient.id}
            deceased={data.patient.status === 'DECEASED'}
            title="Échographies et radiologie"
            origin={lastVisit ? { antenatalVisitId: lastVisit.id } : {}}
            canRequestHere={ongoing && lastVisit !== undefined}
            note={lastVisit ? `La demande sera rattachée à la CPN ${lastVisit.visit_number} du ${formatDayTime(lastVisit.visited_at)}.` : undefined}
            filter={(o) => o.antenatal_visit_id !== null && visitNumber.has(o.antenatal_visit_id)}
          />
        )}

        <ScreeningSection
          pregnancy={p}
          canEdit={(canFollow || canDeliver) && (ongoing || (p.status === 'DELIVERED' && data.deliveries.some((d) => d.status === 'DELIVERED')))}
          onSaved={() => void refetch()}
        />

        <Section
          title="Salle de naissance"
          aside={mayDeliver && ongoing && !openDelivery && data.patient && (
            <Link to={`/maternite/admission?patient=${data.patient.id}`} className={LINK_BUTTON_MAIN}>
              Admettre en salle de naissance
            </Link>
          )}
        >
          {data.deliveries.length === 0 ? (
            <p className="text-sm text-slate-600">Pas d’admission en salle de naissance.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.deliveries.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <Link to={`/maternite/accouchements/${d.id}`} className="font-mono text-(--mod) underline">{d.delivery_number}</Link>
                  <span className="text-slate-700">admise le {formatDayTime(d.admitted_at)}</span>
                  {d.delivery_mode && <span className="text-slate-700">· {MODE_LABELS[d.delivery_mode]}</span>}
                  <span className="ml-auto"><DeliveryBadge status={d.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {canFollow && ongoing && !openDelivery && !data.deliveries.some((d) => d.status !== 'CANCELLED') && (
          <ClosePregnancySection pregnancyId={p.id} onClosed={() => void refetch()} />
        )}

        <AddendaSection
          addenda={data.addenda}
          targets={targets}
          labelOf={(a) => a.document === 'ANTENATAL_VISIT'
            ? `CPN ${visitNumber.get(a.document_id) ?? ''}`
            : a.document === 'DELIVERY' ? `Accouchement ${deliveryNumber.get(a.document_id) ?? ''}` : 'Nouveau-né'}
        />
      </div>
    </ModulePage>
  )
}
