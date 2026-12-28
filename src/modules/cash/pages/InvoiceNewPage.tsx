import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { invoiceDuePath } from '../components/cashPaths'
import { useOpenEncounter } from '@/modules/queue/hooks/useQueues'
import { nightsText } from '../components/nights'
import { deliveryToForfait } from '../components/deliveryBilling'
import { emergencyToForfait } from '../components/emergencyBilling'
import { InvoiceForm, type KeptEntry } from '../components/InvoiceForm'
import { stayNights, stayToForfait } from '../components/stayBilling'
import { DeceasedNotice } from '../components/DeceasedNotice'
import { useCatalog, useDeliveriesToBill, useDocumentsToBill, useEmergenciesToBill, useImagingOrdersToBill, useLabOrdersToBill, useEncounterOpenInvoice, useMyOpenSession, usePaymentMethods, useStaysToBill, useSurgeriesToBill, useVisitBilling } from '../hooks/useCash'
import type { EmergencyToBill, ForfaitToBill, StayToBill } from '../types'

/**
 * Facturation d'un patient et encaissement.
 * Depuis la file : ?patient=…&venue=…&ticket=…&suite=Consultation → encaisse et envoie à la suite.
 * Forfait du bloc : ?patient=…&intervention=… → une seule ligne, le forfait de l'intervention.
 * Forfait d'accouchement : ?patient=…&accouchement=… → le forfait du mode d'accouchement.
 * Examens : ?patient=…&examens=… → un acte par examen de la demande.
 * Séjour : ?patient=…&sejour=…(&partie=nuits|soins)(&jusqu=AAAA-MM-JJ) → ses nuits (jusqu'à cette date) et ses soins pas encore facturés.
 * Document médical : ?patient=…&document=… → le document payant ou son duplicata.
 * Complément : ?patient=…&complement=<venue>(&ticket=…) → l'écart de prix après une réorientation.
 * Urgences : ?patient=…&urgence=… → la consultation et les soins du passage pas encore facturés.
 */
export function InvoiceNewPage() {
  const [params, setParams] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const encounterId = params.get('venue') ?? undefined
  const ticketId = params.get('ticket') ?? undefined
  const nextName = params.get('suite')
  const complementId = params.get('complement') ?? ''
  const surgeryId = complementId ? '' : (params.get('intervention') ?? '')
  const deliveryId = complementId || surgeryId ? '' : (params.get('accouchement') ?? '')
  const labOrderId = complementId || surgeryId || deliveryId ? '' : (params.get('examens') ?? '')
  const imagingOrderId = complementId || surgeryId || deliveryId || labOrderId ? '' : (params.get('radiologie') ?? '')
  const documentId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId ? '' : (params.get('document') ?? '')
  const stayId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId || documentId ? '' : (params.get('sejour') ?? '')
  const partParam = params.get('partie')
  const stayPart = partParam === 'nuits' ? 'nights' : partParam === 'soins' ? 'cares' : 'all'
  const stayUntil = params.get('jusqu') ?? undefined
  const emergencyId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId || documentId || stayId ? '' : (params.get('urgence') ?? '')
  // Séjour ou passage : des soins peuvent s'ajouter pendant l'encaissement, la liste se relit.
  const liveId = stayId || emergencyId
  const forfaitId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId || documentId || liveId
  const { user } = useAuth()
  const session = useMyOpenSession(user?.userId ?? '')
  // Liste de l'établissement de la session de caisse (c'est là que la base facture).
  const sessionFacility = session.data?.facility_id ?? ''
  const surgeries = useSurgeriesToBill(surgeryId ? sessionFacility : '')
  const deliveries = useDeliveriesToBill(deliveryId ? sessionFacility : '')
  const labOrders = useLabOrdersToBill(labOrderId ? sessionFacility : '')
  const imagingOrders = useImagingOrdersToBill(imagingOrderId ? sessionFacility : '')
  const documents = useDocumentsToBill(documentId ? sessionFacility : '')
  const stays = useStaysToBill(stayId ? sessionFacility : '')
  const emergencies = useEmergenciesToBill(emergencyId ? sessionFacility : '')
  // Acte du type de venue (proposé d'office), ou complément dû après une réorientation.
  const complementBilling = useVisitBilling(complementId)
  const complementDue = complementBilling.data?.complement
  const toBill = complementId ? complementBilling : surgeryId ? surgeries : deliveryId ? deliveries : stayId ? stays : emergencyId ? emergencies : imagingOrderId ? imagingOrders : documentId ? documents : labOrders
  const emergencyFound = emergencies.data?.find((t) => t.visit_id === emergencyId && t.patient_id === patientId)
  const stayFound = stays.data?.find((t) => t.admission_id === stayId && t.patient_id === patientId)
  const surgeryFound = surgeries.data?.find((t) => t.surgery_id === surgeryId && t.patient_id === patientId)
  const deliveryFound = deliveries.data?.find((t) => t.delivery_id === deliveryId && t.patient_id === patientId)
  const labFound = labOrders.data?.find((t) => t.lab_order_id === labOrderId && t.patient_id === patientId)
  const imagingFound = imagingOrders.data?.find((t) => t.imaging_order_id === imagingOrderId && t.patient_id === patientId)
  const documentFound = documents.data?.find((t) => t.charge_id === documentId && t.patient_id === patientId)
  const foundRow: ForfaitToBill | undefined = complementDue
    ? { kind: 'complement', id: complementId, number: complementBilling.data?.visit_type_name ?? '', serviceIds: [complementDue.service_id] }
    : surgeryFound
    ? { kind: 'surgery', id: surgeryFound.surgery_id, number: surgeryFound.surgery_number, serviceIds: surgeryFound.service_id ? [surgeryFound.service_id] : [] }
    : deliveryFound
      ? deliveryToForfait(deliveryFound)
      : labFound
        ? { kind: 'lab', id: labFound.lab_order_id, number: labFound.order_number, serviceIds: labFound.items.map((i) => i.service_id) }
        : imagingFound
          ? {
              kind: 'imaging', id: imagingFound.imaging_order_id, number: imagingFound.order_number,
              serviceIds: imagingFound.items.map((i) => i.service_id),
              quantities: Object.fromEntries(imagingFound.items.map((i) => [i.service_id, i.quantity])),
              details: Object.fromEntries(imagingFound.items.filter((i) => i.quantity > 1).map((i) => [i.service_id, 'les deux côtés'])),
            }
          : documentFound
            ? { kind: 'document', id: documentFound.charge_id, number: documentFound.document_number, serviceIds: [documentFound.service_id] }
            : undefined
  // Gardée une fois trouvée : la ligne ne disparaît pas de l'écran quand la liste est rafraîchie
  // (pendant l'encaissement) ; si un autre poste l'a facturée entre-temps, la base le dira.
  const [keptRow, setKeptRow] = useState<ForfaitToBill | undefined>(undefined)
  // Complément : le patient a pu être réorienté de nouveau, vers un autre acte.
  if (foundRow && (foundRow.id !== keptRow?.id || (foundRow.kind === 'complement' && foundRow.serviceIds[0] !== keptRow.serviceIds[0]))) setKeptRow(foundRow)
  // Séjour ou passage aux urgences : même règle, avec une relecture demandée par le caissier quand la base refuse un total dépassé.
  // « count » fait repartir le formulaire des lignes à jour ; « entry » lui rend ce qui était déjà saisi.
  const [keptStay, setKeptStay] = useState<StayToBill | undefined>(undefined)
  const [reread, setReread] = useState<{ id: string; count: number; entry: KeptEntry | null; error: string | null }>({ id: '', count: 0, entry: null, error: null })
  if (stayFound && stayFound.admission_id !== keptStay?.admission_id && reread.id !== stayId) setKeptStay(stayFound)
  const [keptEmergency, setKeptEmergency] = useState<EmergencyToBill | undefined>(undefined)
  if (emergencyFound && emergencyFound.visit_id !== keptEmergency?.visit_id && reread.id !== emergencyId) setKeptEmergency(emergencyFound)
  const emergencyRow = keptEmergency?.visit_id === emergencyId && emergencyId !== '' ? keptEmergency : undefined
  const stayRow = keptStay?.admission_id === stayId && stayId !== '' ? keptStay : undefined
  const reloadLive = (entry: KeptEntry) => {
    const failed = (error: Error) => setReread((r) => ({ ...r, error: error.message }))
    const done = () => setReread((r) => ({ id: liveId, count: r.count + 1, entry, error: null }))
    if (emergencyId) {
      void emergencies.refetch().then(({ data, error }) => {
        if (error) return failed(error)
        setKeptEmergency(data?.find((t) => t.visit_id === emergencyId && t.patient_id === patientId))
        done()
      })
      return
    }
    void stays.refetch().then(({ data, error }) => {
      if (error) return failed(error)
      setKeptStay(data?.find((t) => t.admission_id === stayId && t.patient_id === patientId))
      done()
    })
  }
  // Demande d'examens : un examen a pu être noté non réalisé (il n'est plus facturé).
  const orderId = labOrderId || imagingOrderId
  const reloadOrder = (entry: KeptEntry) => {
    void (labOrderId ? labOrders : imagingOrders).refetch().then(({ error }) => {
      if (error) return setReread((r) => ({ ...r, error: error.message }))
      setKeptRow(undefined)
      setReread((r) => ({ id: orderId, count: r.count + 1, entry, error: null }))
    })
  }
  const nights = stayRow && stayPart !== 'cares' ? stayNights(stayRow) : []
  const forfaitRow = stayRow ? stayToForfait(stayRow, stayPart, stayUntil) : emergencyRow ? emergencyToForfait(emergencyRow) : keptRow?.id === forfaitId && forfaitId !== '' ? keptRow : foundRow
  const patientQuery = usePatient(patientId)
  const catalog = useCatalog()
  const methods = usePaymentMethods()
  const backTo = ticketId ? '/file-attente' : forfaitId || !patientId || params.get('retour') === 'caisse' ? '/caisse' : `/patients/${patientId}`
  const patient = patientQuery.data?.patient
  // La venue a déjà une facture à payer (dispense en attente, reste à payer) : on la reprend.
  // Hors file (fiche patient) : la venue en cours du patient, comme le fait la base.
  // Forfait : jamais rattaché à une venue, donc pas de reprise d'une facture de venue.
  const openEncounter = useOpenEncounter(encounterId || forfaitId ? '' : patientId)
  // Le complément, lui, appartient à la venue.
  const lookupEncounter = complementId ? complementId : forfaitId ? '' : (encounterId ?? openEncounter.data?.encounter.id ?? '')
  const openInvoice = useEncounterOpenInvoice(lookupEncounter)
  const visitBilling = useVisitBilling(forfaitId ? '' : lookupEncounter)
  const loadError = (visitBilling.data ? null : visitBilling.error) ?? patientQuery.error ?? session.error ?? catalog.error ?? methods.error ?? openInvoice.error ?? (openEncounter.data === undefined ? openEncounter.error : null)
    // Une relecture automatique ratée ne ferme pas un encaissement commencé.
    ?? (forfaitRow ? null : toBill.error)
  // Relue à l'ouverture de l'écran : une facture annulée entre-temps ne renvoie pas vers elle.
  if (openInvoice.data && openInvoice.isFetchedAfterMount) {
    return <Navigate to={invoiceDuePath(openInvoice.data, ticketId, nextName, backTo)} replace />
  }

  // Déjà payé puis réorienté : seulement la différence, d'où que vienne le caissier (fiche patient, facture annulée…).
  if (!forfaitId && visitBilling.data?.complement) {
    const next = new URLSearchParams(params)
    next.set('patient', patientId)
    next.set('complement', lookupEncounter)
    return <Navigate to={`/caisse/facturer?${next.toString()}`} replace />
  }

  return (
    <ModulePage color="cash" title="Facturer et encaisser" icon="cash">
      {!patientId ? (
        <p className="text-slate-700">Aucun patient choisi. <Link to="/file-attente" className="underline">Aller à la file d’attente</Link></p>
      ) : !user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : loadError ? (
        <p role="alert" className="text-red-800">{loadError.message}</p>
      ) : patientQuery.isPending || session.isPending || catalog.isPending || methods.isPending || (!encounterId && !forfaitId && patientId !== '' && openEncounter.isPending)
        || (lookupEncounter !== '' && !openInvoice.isFetchedAfterMount) || (!forfaitId && lookupEncounter !== '' && visitBilling.isPending) || (forfaitId !== '' && session.data && toBill.isPending) ? (
        <p className="text-slate-600">Chargement…</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : !session.data ? (
        <p className="text-slate-700">
          Votre session de caisse n’est pas ouverte. <Link to="/caisse" className="font-medium text-(--mod) underline">Ouvrir ma session</Link>, puis revenez facturer depuis la file d’attente.
        </p>
      ) : forfaitId && !forfaitRow ? (
        <p className="text-slate-700">
          {complementId ? 'Il n’y a pas (ou plus) de complément à encaisser pour cette venue.'
            : surgeryId ? 'Cette intervention n’est plus à facturer (déjà facturée ou annulée).'
            : deliveryId ? 'Cet accouchement n’est pas (ou plus) à facturer dans votre établissement.'
              : stayId ? 'Cette hospitalisation n’a rien à encaisser pour l’instant.'
              : emergencyId ? 'Ce passage aux urgences n’a rien à encaisser pour l’instant.'
              : documentId ? 'Ce document n’est pas (ou plus) à facturer (déjà facturé ou annulé).'
              : 'Ces examens ne sont pas (ou plus) à encaisser dans votre établissement (déjà facturés ou demande annulée).'}{' '}
          <Link to="/caisse" className="font-medium text-(--mod) underline">Revenir à la caisse</Link>
        </p>
      ) : forfaitRow && (forfaitRow.serviceIds.length === 0 || !forfaitRow.serviceIds.every((id) => catalog.data?.some((c) => c.id === id))) ? (
        <p className="text-slate-700">
          {forfaitRow.kind === 'lab' || forfaitRow.kind === 'imaging'
            ? 'Un examen de cette demande n’est plus au catalogue des prix'
            : forfaitRow.kind === 'stay' ? 'Une nuit ou un soin de ce séjour n’a pas de prix au catalogue'
            : forfaitRow.kind === 'emergency' ? 'La consultation ou un soin de ce passage n’a pas de prix au catalogue'
            : forfaitRow.kind === 'document' ? 'L’acte de ce document n’est plus au catalogue des prix'
            : forfaitRow.kind === 'complement' ? 'Cette consultation n’est plus au catalogue des prix'
            : `Le forfait ${forfaitRow.kind === 'surgery' ? 'de cette intervention' : 'de cet accouchement'} n’est plus au catalogue des prix`} : prévenez le directeur financier.
        </p>
      ) : (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          {patient.status === 'DECEASED' && <DeceasedNotice patientId={patientId} />}
          {nights.length > 1 && (
            <SelectField label="Nuits à payer maintenant" className="max-w-md" value={stayUntil && nights.includes(stayUntil) ? stayUntil : nights.at(-1)}
              options={nights.map((n, i) => ({ value: n, label: `${i + 1} nuit${i > 0 ? 's' : ''} sur ${nights.length}, ${nightsText(nights.slice(0, i + 1))}` }))}
              onChange={(e) => {
                const next = new URLSearchParams(params)
                next.set('jusqu', e.target.value)
                setReread((r) => ({ ...r, entry: null }))
                setParams(next, { replace: true })
              }} />
          )}
          <InvoiceForm
            // Un autre forfait (lien suivi sans quitter la page) : formulaire neuf, avec sa ligne et ses identifiants.
            key={forfaitRow ? `${forfaitRow.kind}:${forfaitRow.id}:${forfaitRow.kind === 'complement' ? forfaitRow.serviceIds[0] : ''}:${stayPart}:${stayUntil ?? ''}:${reread.count}` : 'actes'}
            onReload={liveId ? reloadLive : orderId ? reloadOrder : undefined}
            kept={reread.id === (liveId || orderId) ? reread.entry : null}
            reloadError={reread.error}
            userId={user.userId}
            patientId={patientId}
            facilityId={user.facilityId}
            encounterId={encounterId}
            ticketId={ticketId}
            nextName={nextName}
            catalog={catalog.data ?? []}
            methods={methods.data ?? []}
            backTo={backTo}
            forfait={forfaitRow}
            visitType={visitBilling.data?.visit_type_name ? { name: visitBilling.data.visit_type_name, serviceId: visitBilling.data.service_id } : undefined}
          />
        </div>
      )}
    </ModulePage>
  )
}
