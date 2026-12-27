import { formatDate, formatDayTime, formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { CONSCIOUSNESS_LABELS, LEVEL_COLORS } from '@/modules/emergency/components/emergencyDisplay'
import { OUTCOME_LABELS, VISIT_STATUS_LABELS, recordPath } from '@/modules/emergency/components/recordDisplay'
import { DISCHARGE_LABELS, reportPath, stayPath } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { ORDER_STATUS_LABELS as IMAGING_STATUS_LABELS, examLabel } from '@/modules/imaging/components/imagingDisplay'
import { imagingOrderPath, imagingReportPath } from '@/modules/imaging/components/imagingPaths'
import { isRetracted } from '@/modules/imaging/components/seenRules'
import type { ImagingItemStatus, ImagingSide } from '@/modules/imaging/types'
import { ORDER_STATUS_LABELS as LAB_STATUS_LABELS } from '@/modules/laboratory/components/labDisplay'
import { labOrderPath, labReportPath } from '@/modules/laboratory/components/labPaths'
import { FLAG_LABELS, formatNumber, isCritical } from '@/modules/laboratory/components/labResults'
import type { LabResultFlag } from '@/modules/laboratory/types'
import {
  CANCEL_TYPE_LABELS, END_TYPE_LABELS, MODE_LABELS, PERINEUM_LABELS, PREGNANCY_STATUS_LABELS, PRESENTATION_LABELS, SEX_LABELS, URINE_PROTEIN_LABELS,
} from '@/modules/maternity/components/maternityDisplay'
import { DESTINATION_LABELS, STATUS_LABELS as SURGERY_STATUS_LABELS } from '@/modules/surgery/components/surgeryDisplay'
import type { Addendum, PrescribedItem, TimelineDetails, TimelineEvent, TimelineKind } from '../timelineTypes'

export interface TimelineGroup {
  key: string
  label: string
  kinds: TimelineKind[]
  /** Un de ces droits suffit pour y lire quelque chose (la base décide ligne par ligne). */
  anyOf: string[]
  /** Sources lues avec des droits différents : ce qui manque est nommé, même si le reste se lit. */
  parts?: { label: string; permission: string }[]
}
export const TIMELINE_GROUPS: TimelineGroup[] = [
  { key: 'consultations', label: 'Consultations', kinds: ['CONSULTATION'], anyOf: ['consultation.view'] },
  { key: 'ordonnances', label: 'Ordonnances', kinds: ['PRESCRIPTION'], anyOf: ['consultation.view'] },
  { key: 'laboratoire', label: 'Laboratoire', kinds: ['LAB'], anyOf: ['lab.view'] },
  { key: 'radiologie', label: 'Radiologie', kinds: ['IMAGING'], anyOf: ['imaging.view'] },
  { key: 'urgences', label: 'Urgences', kinds: ['EMERGENCY'], anyOf: ['emergency.view_record'] },
  { key: 'hospitalisation', label: 'Hospitalisation', kinds: ['ADMISSION', 'WARD_VISIT', 'NURSING_NOTE', 'DISCHARGE'], anyOf: ['hospitalization.view_record'] },
  { key: 'bloc', label: 'Bloc opératoire', kinds: ['SURGERY'], anyOf: ['surgery.view'] },
  { key: 'maternite', label: 'Maternité', kinds: ['PREGNANCY', 'ANTENATAL', 'PREGNANCY_END', 'DELIVERY', 'BIRTH'], anyOf: ['maternity.view'] },
  {
    key: 'soins', label: 'Soins', kinds: ['CARE'], anyOf: ['consultation.view', 'hospitalization.view_record', 'emergency.view_record'],
    parts: [
      { label: 'Soins prescrits en consultation', permission: 'consultation.view' }, { label: 'Soins d’hospitalisation', permission: 'hospitalization.view_record' },
      { label: 'Soins des urgences', permission: 'emergency.view_record' },
    ],
  },
  {
    key: 'produits', label: 'Produits donnés', kinds: ['MEDICATION'], anyOf: ['pharmacy.administer', 'pharmacy.dispense', 'pharmacy.view'],
  },
  { key: 'constantes', label: 'Constantes', kinds: ['VITALS'], anyOf: ['vitals.view'] },
]

/** Rubriques, ou parties de rubrique, qui ne passent pas ce contrôle de droit. */
export const missingGroups = (can: (permission: string) => boolean): string[] => TIMELINE_GROUPS.flatMap((g) =>
  !g.anyOf.some(can) ? [g.label] : (g.parts ?? []).filter((p) => !can(p.permission)).map((p) => p.label))

export interface EventText {
  title: string
  lines: string[]
  /** État à remarquer : brouillon, annulée, abandonnée… */
  badge?: string
  /** Ce qui doit sauter aux yeux : résultat grave, complication, décès. */
  alert?: string
  to?: string
}

const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ')
const lookup = (labels: Record<string, string>, code: string | null) => (code ? labels[code] ?? code : null)
const only = (lines: (string | null | undefined | false)[]) => lines.filter((l): l is string => Boolean(l))

/** « Artéméther 20/120 mg : 4 comprimés, 2 fois par jour, pendant 3 jours ». */
export function prescribedText(i: PrescribedItem): string {
  const how = [i.dosage, i.frequency, i.route, i.duration && `durée : ${i.duration}`, i.quantity && `quantité : ${i.quantity}`, i.instructions]
    .filter(Boolean).join(', ')
  return how ? `${i.label} : ${how}` : i.label ?? ''
}

interface ResultLine { name: string; value_numeric: number | null; value_text: string | null; unit: string | null; flag: string | null }
export function resultText(r: ResultLine): string {
  const value = r.value_numeric !== null ? formatNumber(r.value_numeric) : r.value_text ?? ''
  return `${r.name} ${value}${r.unit ? ` ${r.unit}` : ''}${r.flag ? ` (${(FLAG_LABELS[r.flag as LabResultFlag] ?? r.flag).toLowerCase()})` : ''}`
}

const weeks = (days: number | null) => (days === null ? null : `${Math.floor(days / 7)} semaines`)
const pressure = (high: number | null, low: number | null) => high !== null && low !== null && `tension ${high}/${low}`

const addendaText = (addenda: Addendum[] | null) =>
  (addenda ?? []).map((a) => `Avenant du ${formatFullDayTime(a.at)} : ${a.content}`)

function newbornText(n: { sex: string; outcome: string; weight_g: number | null }): string {
  const who = n.outcome === 'STILLBIRTH' ? 'Enfant mort-né' : 'Enfant né vivant'
  return [who, lookup(SEX_LABELS, n.sex)?.toLowerCase(), n.weight_g !== null && `${formatNumber(n.weight_g)} g`].filter(Boolean).join(', ')
}

function careText(i: TimelineDetails['CARE']['items'][number]): string {
  const counts = [i.done > 0 && `fait ${i.done} fois`, i.not_done > 0 && `non fait ${i.not_done} fois`].filter(Boolean).join(', ')
  const remarks = (i.remarks ?? []).map((r) =>
    ` ; ${formatDayTime(r.at).split(' ').at(-1)} : ${[r.result, r.not_done_reason && `non fait, ${r.not_done_reason}`, r.products && `produit donné : ${r.products}`, r.note].filter(Boolean).join(', ')}`)
  return `${i.label}${i.dose ? ` ${i.dose}` : ''} : ${counts}${remarks.join('')}`
}

export const pendingText = (c: { label: string; dose: string | null; route: string | null; instructions: string | null }) =>
  [c.label, c.dose, c.route, c.instructions].filter(Boolean).join(', ')

/** Un événement dit en français. `here` : page du dossier où revenir. */
export function describeEvent(e: TimelineEvent, here: string): EventText {
  switch (e.kind) {
    case 'CONSULTATION': {
      const d = e.details
      const primary = d.diagnoses.filter((x) => x.type === 'PRIMARY').map((x) => (x.code ? `${x.label} (${x.code})` : x.label))
      const others = d.diagnoses.filter((x) => x.type !== 'PRIMARY').map((x) => (x.code ? `${x.label} (${x.code})` : x.label))
      return {
        title: 'Consultation', to: `/consultations/${e.ref_id}`,
        badge: e.status === 'DRAFT' ? 'Brouillon, non signée' : e.status === 'ABANDONED' ? 'Abandonnée' : undefined,
        lines: only([
          e.status === 'ABANDONED' && `Motif de l’abandon : ${d.abandon_reason ?? 'non précisé'}`,
          d.reason && `Motif : ${d.reason}`,
          primary.length > 0 && `Diagnostic : ${primary.join(', ')}`,
          others.length > 0 && `Diagnostics associés : ${others.join(', ')}`,
          d.follow_up_date && `À revoir le ${formatDate(d.follow_up_date)}`,
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'PRESCRIPTION':
      return { title: 'Ordonnance', to: `/consultations/${e.details.consultation_id}/ordonnance`, lines: only([...e.details.items.map(prescribedText), e.details.instructions]) }
    case 'VITALS': {
      const d = e.details
      return {
        title: 'Constantes',
        lines: only([
          joined(
            d.temperature !== null && `${formatNumber(d.temperature)} °C`, pressure(d.systolic_bp, d.diastolic_bp),
            d.heart_rate !== null && `pouls ${d.heart_rate}`, d.respiratory_rate !== null && `respiration ${d.respiratory_rate}/min`,
            d.oxygen_saturation !== null && `saturation ${formatNumber(d.oxygen_saturation)} %`,
            d.weight !== null && `${formatNumber(d.weight)} kg`, d.height !== null && `${formatNumber(d.height)} cm`),
          d.notes,
        ]),
      }
    }
    case 'LAB': {
      const d = e.details
      const critical = d.results.filter((r) => isCritical(r.flag))
      const abnormal = d.results.filter((r) => r.flag && !isCritical(r.flag))
      const unrated = d.results.filter((r) => !r.flag)
      const validated = d.tests.some((t) => t.status === 'VALIDATED')
      return {
        title: 'Examens de laboratoire', to: labOrderPath(e.ref_id, here),
        badge: e.status === 'COMPLETED' ? undefined : lookup(LAB_STATUS_LABELS, e.status) ?? undefined,
        alert: critical.length > 0 ? `Valeur critique : ${critical.map(resultText).join(', ')}` : undefined,
        lines: only([
          d.tests.map((t) => (t.status === 'NOT_DONE' ? `${t.name} (non réalisé)` : t.name)).join(', '),
          abnormal.length > 0 && `Hors des normes : ${abnormal.map(resultText).join(', ')}`,
          unrated.length > 0 && `Sans norme pour ce patient, à interpréter : ${unrated.map(resultText).join(', ')}`,
          validated && d.results.length === 0 && 'Tous les résultats validés sont dans les normes',
          ...d.tests.filter((t) => t.version > 1 && e.status !== 'CANCELLED').map((t) => (t.status === 'VALIDATED'
            ? `${t.name} : résultat corrigé${t.correction_reason ? ` (${t.correction_reason})` : ''}`
            : `${t.name} : résultat précédent en cours de correction, ne plus en tenir compte`)),
          d.external_prescriber && `Prescrit par ${d.external_prescriber} (extérieur)`,
          d.cancel_reason && `Annulée : ${d.cancel_reason}`,
        ]),
      }
    }
    case 'IMAGING': {
      const d = e.details
      const critical = d.exams.filter((x) => x.critical)
      const retracted = e.status === 'CANCELLED' ? [] : d.exams.filter((x) => isRetracted({ status: x.status as ImagingItemStatus, version: x.version }))
      const name = (x: (typeof d.exams)[number]) => examLabel(x.name, x.side as ImagingSide | null)
      return {
        title: 'Radiologie', to: imagingOrderPath(e.ref_id, here),
        badge: e.status === 'COMPLETED' ? undefined : lookup(IMAGING_STATUS_LABELS, e.status) ?? undefined,
        alert: only([
          critical.length > 0 && `Résultat grave : ${critical.map(name).join(', ')}`,
          retracted.length > 0 && `Compte rendu précédent ANNULÉ : ${retracted.map(name).join(', ')}`,
        ]).join('\n') || undefined,
        lines: only([
          ...d.exams.map((x) => `${name(x)}${x.status === 'NOT_DONE' ? ' (non réalisé)' : ''}${x.conclusion ? ` : ${x.conclusion}` : ''}`
            + (x.files > 0 ? ` (${x.files} image${x.files > 1 ? 's' : ''} ou document${x.files > 1 ? 's' : ''} joint${x.files > 1 ? 's' : ''})` : '')),
          d.external_prescriber && `Prescrit par ${d.external_prescriber} (extérieur)`,
          d.cancel_reason && `Annulée : ${d.cancel_reason}`,
        ]),
      }
    }
    case 'ADMISSION': {
      const d = e.details
      const cancelled = e.status === 'CANCELLED'
      return {
        title: d.admitted_at ? 'Entrée en hospitalisation' : 'Hospitalisation demandée', to: stayPath(e.ref_id),
        badge: cancelled ? 'Annulée' : e.status === 'REQUESTED' ? 'Attend un lit' : e.status === 'DISCHARGED' ? undefined : 'Séjour en cours',
        lines: only([d.service, `Motif : ${d.reason}`, d.notes, d.cancel_reason && `Annulée : ${d.cancel_reason}`]),
      }
    }
    case 'DISCHARGE': {
      const d = e.details
      const dead = e.status === 'DECEASED'
      return {
        title: 'Sortie d’hospitalisation', to: reportPath(e.ref_id),
        badge: d.departed || dead ? undefined : 'Sortie signée, patient encore présent',
        alert: dead ? `Décès le ${formatFullDayTime(d.died_at ?? e.occurred_at)}` : undefined,
        lines: only([
          !dead && joined(lookup(DISCHARGE_LABELS, e.status), d.destination),
          `Diagnostic de sortie : ${d.final_diagnosis}`,
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'SURGERY': {
      const d = e.details
      return {
        title: `Intervention : ${d.procedure}`, to: `/bloc/${e.ref_id}`,
        badge: e.status === 'CLOSED' || e.status === 'COMPLETED' ? undefined : lookup(SURGERY_STATUS_LABELS, e.status) ?? undefined,
        alert: d.destination === 'DECEASED' ? 'Décès au bloc opératoire' : d.complications ? `Complications : ${d.complications}` : undefined,
        lines: only([
          `Indication : ${d.indication}`,
          d.procedure_performed && `Geste réalisé : ${d.procedure_performed}`,
          d.aborted_reason && `Intervention interrompue : ${d.aborted_reason}`,
          d.destination && d.destination !== 'DECEASED' && `Ensuite : ${lookup(DESTINATION_LABELS, d.destination)}`,
          !d.started_at && d.planned_at && e.status !== 'CANCELLED' && `Prévue le ${formatFullDayTime(d.planned_at)}`,
          d.cancel_reason && `Annulée : ${d.cancel_reason}`,
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'EMERGENCY': {
      const d = e.details
      return {
        title: 'Passage aux urgences', to: recordPath(e.ref_id),
        badge: e.status === 'CLOSED' ? undefined : lookup(VISIT_STATUS_LABELS, e.status) ?? undefined,
        alert: d.outcome === 'DECEASED' ? 'Décès aux urgences' : undefined,
        lines: only([
          `Motif : ${d.reason}`,
          d.triage_level !== null && `Tri : niveau ${d.triage_level} (${(LEVEL_COLORS[d.triage_level] ?? '').toLowerCase()})`,
          d.triage && joined(lookup(CONSCIOUSNESS_LABELS, d.triage.consciousness), d.triage.pain_score !== null && `douleur ${d.triage.pain_score}/10`, d.triage.notes),
          d.outcome && d.outcome !== 'DECEASED' && `Suite : ${joined(lookup(OUTCOME_LABELS, d.outcome), d.destination)}`,
          d.outcome_notes,
          d.pending_cares && `Soins prescrits, pas encore faits : ${d.pending_cares.map(pendingText).join(' ; ')}`,
          d.cancel_reason && `Annulée : ${d.cancel_reason}`,
        ]),
      }
    }
    case 'PREGNANCY': {
      const d = e.details
      const risk = d.risk_level === 'HIGH' && `Grossesse à risque${d.risk_factors ? ` : ${d.risk_factors}` : ''}`
      return {
        title: 'Grossesse déclarée', to: `/maternite/grossesses/${e.ref_id}`, badge: lookup(PREGNANCY_STATUS_LABELS, e.status) ?? undefined,
        alert: e.status === 'ONGOING' ? only(['Grossesse en cours', risk]).join('. ') : undefined,
        lines: only([
          joined(d.lmp_date && `dernières règles le ${formatDate(d.lmp_date)}`,
            d.expected_due_date && `terme prévu le ${formatDate(d.expected_due_date)}${d.due_date_is_estimated ? ' (estimé)' : ''}`,
            d.gravida !== null && `${d.gravida}e grossesse`.replace(/^1e/, '1re'), d.parity !== null && `${d.parity} accouchement${d.parity > 1 ? 's' : ''} avant`),
          e.status !== 'ONGOING' && risk, d.risk_level !== 'HIGH' && d.risk_factors && `Facteurs de risque : ${d.risk_factors}`, d.notes,
        ]),
      }
    }
    case 'ANTENATAL': {
      const d = e.details
      return {
        title: `Consultation prénatale n° ${d.visit_number}`, to: `/maternite/grossesses/${e.ref_id}`,
        lines: only([
          joined(weeks(d.gestational_age_days), pressure(d.systolic_bp, d.diastolic_bp), d.weight !== null && `${formatNumber(d.weight)} kg`,
            d.fetal_heart_rate !== null && `cœur du bébé ${d.fetal_heart_rate}/min`,
            d.fundal_height_cm !== null && `hauteur utérine ${d.fundal_height_cm} cm`,
            d.fetal_presentation && `présentation : ${lookup(PRESENTATION_LABELS, d.fetal_presentation)?.toLowerCase()}`,
            d.fetal_movements === false && 'ne sent pas le bébé bouger', d.edema && 'œdèmes',
            d.urine_protein && `protéines dans les urines : ${lookup(URINE_PROTEIN_LABELS, d.urine_protein)?.toLowerCase()}`),
          d.notes, d.next_visit_date && `Prochaine visite le ${formatDate(d.next_visit_date)}`,
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'PREGNANCY_END':
      return {
        title: e.status === 'TRANSFERRED' ? 'Grossesse suivie ailleurs' : `Fin de grossesse : ${lookup(END_TYPE_LABELS, e.status)?.toLowerCase()}`,
        alert: e.status === 'MATERNAL_DEATH' ? 'Décès de la mère' : undefined,
        to: `/maternite/grossesses/${e.ref_id}`, lines: only([e.details.reason]),
      }
    case 'DELIVERY': {
      const d = e.details
      const born = d.mode !== null
      return {
        title: born ? 'Accouchement' : 'Admission en salle de naissance', to: `/maternite/accouchements/${e.ref_id}`,
        badge: e.status === 'CANCELLED' ? 'Sortie sans accouchement' : e.status === 'IN_LABOR' ? 'En travail' : undefined,
        alert: only([
          d.cancel_type === 'MATERNAL_DEATH' && 'Décès de la mère avant l’accouchement',
          d.destination === 'DECEASED' && `Décès de la mère${d.discharged_at ? ` le ${formatFullDayTime(d.discharged_at)}` : ''}`,
          ...d.newborns.map((n) => n.outcome === 'STILLBIRTH' && 'Enfant mort-né'),
          ...d.newborns.map((n) => n.discharge_outcome === 'DECEASED' && `Décès du nouveau-né${n.discharge_at ? ` le ${formatFullDayTime(n.discharge_at)}` : ''}`),
          d.complications && `Complications : ${d.complications}`,
        ]).join('\n') || undefined,
        lines: only([
          joined(lookup(MODE_LABELS, d.mode), d.gestational_age_weeks !== null && `${d.gestational_age_weeks} semaines`),
          joined(d.blood_loss_ml !== null && `saignement ${formatNumber(d.blood_loss_ml)} ml`, d.perineum && `périnée : ${lookup(PERINEUM_LABELS, d.perineum)?.toLowerCase()}`,
            d.placenta_complete === false && 'placenta incomplet'),
          ...d.newborns.map(newbornText), d.notes,
          d.cancel_type && joined(lookup(CANCEL_TYPE_LABELS, d.cancel_type), d.cancel_reason),
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'BIRTH': {
      const d = e.details
      const apgar = [d.apgar_1, d.apgar_5, d.apgar_10].filter((v) => v !== null)
      return {
        title: 'Naissance', to: `/maternite/accouchements/${e.ref_id}`,
        alert: d.discharge_outcome === 'DECEASED' ? `Décès${d.discharge_at ? ` le ${formatFullDayTime(d.discharge_at)}` : ''}` : undefined,
        lines: only([
          joined(lookup(MODE_LABELS, d.mode), d.gestational_age_weeks !== null && `${d.gestational_age_weeks} semaines`,
            d.weight_g !== null && `${formatNumber(d.weight_g)} g`, apgar.length > 0 && `Apgar ${apgar.join(' / ')}`),
          d.resuscitation && 'Réanimation à la naissance', d.notes,
          ...addendaText(d.addenda),
        ]),
      }
    }
    case 'WARD_VISIT':
      return {
        title: 'Visite du médecin', to: stayPath(e.ref_id),
        lines: only([e.details.observations, e.details.plan && `Conduite à tenir : ${e.details.plan}`]),
      }
    case 'NURSING_NOTE':
      return {
        title: 'Transmission infirmière', to: stayPath(e.ref_id), badge: e.details.important ? 'Important' : undefined,
        lines: only([joined(e.details.topic, e.details.content)]),
      }
    case 'CARE':
      return {
        title: e.status === 'EMERGENCY' ? 'Soins aux urgences' : e.status === 'CONSULTATION' ? 'Soins prescrits en consultation' : 'Soins d’hospitalisation',
        to: e.status === 'EMERGENCY' ? recordPath(e.ref_id) : e.status === 'CONSULTATION' ? `/consultations/${e.ref_id}` : stayPath(e.ref_id), lines: e.details.items.map(careText),
      }
    case 'MEDICATION':
      return {
        title: 'Produit donné',
        lines: only([`${e.details.product} : ${formatNumber(e.details.quantity)} ${e.details.unit}`, e.details.note]),
      }
  }
}

export interface RecordDocument {
  key: string
  type: 'Ordonnance' | 'Laboratoire' | 'Radiologie' | 'Hospitalisation' | 'Bloc opératoire'
  title: string
  number: string | null
  at: string
  author: string | null
  detail: string
  to: string
}
export const DOCUMENT_KINDS: TimelineKind[] = ['PRESCRIPTION', 'LAB', 'IMAGING', 'DISCHARGE', 'SURGERY']

const prescribedBy = (name: string | null) => name && `prescrit par ${name}`
const latest = (dates: (string | null)[]) => dates.filter((d): d is string => d !== null).sort().at(-1)

/** Le document imprimable d'un événement, s'il en a un : seulement ce qui est signé ou validé. */
export function documentOf(e: TimelineEvent, here: string): RecordDocument | null {
  const base = { key: `${e.kind}-${e.ref_id}-${e.occurred_at}`, number: e.ref_number, author: e.author_name }
  switch (e.kind) {
    case 'PRESCRIPTION':
      return {
        ...base, type: 'Ordonnance', title: 'Ordonnance', at: e.occurred_at, to: `/consultations/${e.details.consultation_id}/ordonnance`,
        detail: e.details.items.map((i) => i.label).join(' ; '),
      }
    case 'LAB': {
      const done = e.details.tests.filter((t) => t.status === 'VALIDATED')
      const missing = e.details.tests.some((t) => t.status !== 'VALIDATED' && t.status !== 'NOT_DONE')
      if (done.length === 0) return null
      return {
        ...base, type: 'Laboratoire', title: missing && e.status !== 'CANCELLED' ? 'Résultats de laboratoire, partiels' : 'Résultats de laboratoire',
        author: prescribedBy(e.author_name ?? e.details.external_prescriber), at: latest(done.map((t) => t.validated_at)) ?? e.occurred_at,
        to: labReportPath(e.ref_id, here), detail: done.map((t) => t.name).join(', '),
      }
    }
    case 'IMAGING': {
      const done = e.details.exams.filter((x) => x.status === 'VALIDATED')
      if (done.length === 0) return null
      const files = done.reduce((n, x) => n + x.files, 0)
      return {
        ...base, type: 'Radiologie', title: 'Compte rendu de radiologie', author: prescribedBy(e.author_name ?? e.details.external_prescriber),
        at: latest(done.map((x) => x.validated_at)) ?? e.occurred_at, to: imagingReportPath(e.ref_id, imagingOrderPath(e.ref_id, here)),
        detail: done.map((x) => examLabel(x.name, x.side as ImagingSide | null)).join(', ')
          + (files > 0 ? ` · ${files} fichier${files > 1 ? 's' : ''} joint${files > 1 ? 's' : ''} (onglet Examens)` : ''),
      }
    }
    case 'DISCHARGE':
      return {
        ...base, type: 'Hospitalisation', title: 'Compte rendu d’hospitalisation', at: e.details.signed_at, to: reportPath(e.ref_id),
        detail: e.details.final_diagnosis,
      }
    case 'SURGERY':
      if (!e.details.report_signed) return null
      return {
        ...base, type: 'Bloc opératoire', title: 'Compte rendu opératoire', at: e.occurred_at, to: `/bloc/${e.ref_id}`,
        detail: e.details.procedure_performed ?? e.details.procedure,
      }
    default:
      return null
  }
}

/** Événements regroupés par jour (heure du Bénin), dans l'ordre reçu. */
export function byDay(events: TimelineEvent[]): { day: string; events: TimelineEvent[] }[] {
  const days: { day: string; events: TimelineEvent[] }[] = []
  for (const e of events) {
    const day = formatTimestampDate(e.occurred_at)
    const last = days.at(-1)
    if (last?.day === day) last.events.push(e)
    else days.push({ day, events: [e] })
  }
  return days
}
