import { formatDate, formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { careText as sheetCareText, dueGroup, nextDue, rhythmText } from '@/modules/consultations/components/careSheetDisplay'
import { CARE_LABELS, scheduleText } from '@/modules/hospitalization/components/careDisplay'
import { DISCHARGE_LABELS } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { examLabel } from '@/modules/imaging/components/imagingDisplay'
import type { ImagingSide } from '@/modules/imaging/types'
import { FLAG_LABELS, formatBounds, formatNumber } from '@/modules/laboratory/components/labResults'
import type { LabResultFlag } from '@/modules/laboratory/types'
import { linesOf, noneSince, type MedicalLine } from '../components/medicalLines'
import { usefulMentions } from '../components/medicalDisplay'
import { describeEvent, missingGroups, pendingText, prescribedText } from '../components/timelineDisplay'
import { MENTION_SOURCES, type MedicalTopic } from '../medicalTypes'
import type { Addendum, TimelineEvent } from '../timelineTypes'
import type { ExportCare, ExportConsultationCare, ExportLabResult, ExportLabTest, ExportSource } from './exportTypes'

/** Le même contenu sert au PDF et à la partie lisible du fichier FHIR : les deux disent la même chose. */
export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'text'; text: string; alert?: boolean }
  | { kind: 'table'; head: string[]; rows: { cells: string[]; alert?: boolean }[] }

export type SectionKey =
  | 'allergies' | 'pregnancy' | 'history' | 'treatments' | 'consultations' | 'prescriptions' | 'lab' | 'imaging' | 'stays' | 'surgeries' | 'timeline'
export interface Section {
  key: SectionKey
  title: string
  blocks: Block[]
  /** Pourquoi la rubrique est vide : rien, jamais demandé, ou pas lisible par l'auteur de l'export. */
  empty?: 'NONE' | 'UNKNOWN' | 'HIDDEN'
}

const text = (value: string | null | undefined | false, alert = false): Block[] => (value ? [{ kind: 'text', text: value, alert }] : [])
const labelled = (label: string, value: string | null | undefined) => text(value && `${label} : ${value}`)
const by = (name: string | null) => (name ? `, ${name}` : '')
const addendaBlocks = (addenda: Addendum[]) =>
  addenda.flatMap((a) => text(`Avenant du ${formatFullDayTime(a.at)} : ${a.content}`, true))

const MISSING: Record<MedicalTopic, { none: string; unknown: string }> = {
  ALLERGIES: { none: 'Aucune allergie connue', unknown: 'Allergies non renseignées : la question est à poser au patient.' },
  HISTORY: { none: 'Aucun antécédent connu', unknown: 'Antécédents non renseignés.' },
  TREATMENTS: { none: 'Aucun traitement au long cours', unknown: 'Traitements au long cours non renseignés.' },
}

const lineBlock = (l: MedicalLine, alert: boolean): Block =>
  ({ kind: 'text', text: [l.main, l.detail, l.closed, l.recorded].filter(Boolean).join(' · '), alert: alert && !l.closed })

export function summaryBlocks(source: ExportSource, topic: MedicalTopic): Pick<Section, 'blocks' | 'empty'> {
  const lines = linesOf(topic, source.summary)
  const mentions = usefulMentions(source.summary, topic)
  const since = noneSince(topic, source.summary)
  const active = lines.some((l) => !l.closed)
  const danger = topic === 'ALLERGIES'
  const blocks: Block[] = [
    ...(active ? [] : text(since ? `${MISSING[topic].none}, dit le ${formatTimestampDate(since)}.` : lines.length > 0 ? null : MISSING[topic].unknown)),
    ...lines.map((l) => lineBlock(l, danger)),
    ...mentions.flatMap((m) => text(
      `Écrit ${MENTION_SOURCES[m.source] ?? 'dans un autre document'} le ${formatTimestampDate(m.noted_at)}, pas reporté dans le résumé : ${m.content}`, danger)),
  ]
  return { blocks, empty: active || mentions.length > 0 ? undefined : since ? 'NONE' : 'UNKNOWN' }
}

export const careText = (c: ExportCare) => [
  c.label, CARE_LABELS[c.care_type], c.dose, c.route, scheduleText(c),
  c.schedule_type !== 'ONCE' && `à partir du ${formatFullDayTime(c.start_at)}`, c.end_at && `jusqu’au ${formatFullDayTime(c.end_at)}`, c.instructions,
].filter(Boolean).join(' · ')

/** Soin prescrit en consultation : rythme, séances déjà faites et, s'il est arrêté, pourquoi. */
export const consultationCareText = (c: ExportConsultationCare) => [
  sheetCareText(c), CARE_LABELS[c.care_type], rhythmText(c), c.starts_on && `à partir du ${formatDate(c.starts_on)}`,
  `${c.done} séance(s) faite(s) sur ${c.sessions_planned}`, c.instructions,
  c.status === 'STOPPED' && `arrêté le ${formatTimestampDate(c.stopped_at)} : ${c.stop_reason}`,
].filter(Boolean).join(' · ')

/** Soins de la feuille de soins qui ont encore des séances à faire. */
export const openConsultationCares = (source: ExportSource) =>
  source.data.consultations.flatMap((c) => c.cares).filter((c) => c.status === 'ACTIVE' && c.done < c.sessions_planned)

/** Séance attendue depuis plusieurs jours : le patient n'est sans doute pas revenu, le traitement n'est plus « en cours » avec certitude. */
export const isInterrupted = (c: ExportConsultationCare, at: string) => dueGroup(nextDue(c, c.last_done_at), c.interval_hours, Date.parse(at)) === 'missed'

/** Pourquoi il n'y a aucun médicament en cours : « aucun » ne se dit que si l'auteur a pu tout lire. */
export const noTreatmentReason = (source: ExportSource): NonNullable<Section['empty']> =>
  !['consultation.view', 'hospitalization.view_record', 'emergency.view_record'].every(source.can) ? 'HIDDEN'
    : summaryBlocks(source, 'TREATMENTS').empty ?? 'UNKNOWN'

/** Soins prescrits aux urgences et pas encore faits : le patient y est encore. */
export const pendingEmergencyCares = (events: TimelineEvent[]) =>
  events.flatMap((e) => (e.kind === 'EMERGENCY' ? e.details.pending_cares ?? [] : []))

function treatments(source: ExportSource): Pick<Section, 'blocks' | 'empty'> {
  const longTerm = summaryBlocks(source, 'TREATMENTS')
  const cares = source.data.active_cares
  const pending = pendingEmergencyCares(source.events)
  const sheet = openConsultationCares(source)
  return {
    blocks: [
      ...longTerm.blocks,
      ...(cares.length > 0 ? [{ kind: 'title', text: `Séjour en cours ${cares[0].admission_number}` } as Block, ...cares.flatMap((c) => text(careText(c)))] : []),
      ...(pending.length > 0 ? [{ kind: 'title', text: 'Prescrits aux urgences, pas encore faits' } as Block, ...pending.flatMap((c) => text(pendingText(c)))] : []),
      ...(sheet.length > 0 ? [{ kind: 'title', text: 'Prescrits en consultation, séances à faire' } as Block,
        ...sheet.flatMap((c) => [
          ...text(`${consultationCareText(c)} · prescrit le ${formatTimestampDate(c.activated_at)}${by(c.doctor)}`),
          ...text(isInterrupted(c, source.data.generated_at) && `${c.label} : ${c.last_done_at ? `dernière séance le ${formatTimestampDate(c.last_done_at)}` : 'aucune séance faite'}, soin sans doute interrompu, à vérifier avec le patient.`, true),
        ])] : []),
      ...(source.can('consultation.view') ? [] : text('Ordonnances et soins prescrits en consultation, s’il y en a : non lisibles par l’auteur de cet export.', true)),
      ...(source.can('hospitalization.view_record') ? [] : text('Soins du séjour en cours, s’il y en a un : non lisibles par l’auteur de cet export.', true)),
      ...(source.can('emergency.view_record') ? [] : text('Soins prescrits aux urgences, s’il y en a : non lisibles par l’auteur de cet export.', true)),
    ],
    // « Aucun traitement » ne se dit que si l'auteur a pu tout lire.
    empty: cares.length > 0 || pending.length > 0 || sheet.length > 0 || !longTerm.empty ? undefined
      : noTreatmentReason(source),
  }
}

type PregnancyEvent = Extract<TimelineEvent, { kind: 'PREGNANCY' }>
export const ongoingPregnancies = (events: TimelineEvent[]) => events.filter((e): e is PregnancyEvent => e.kind === 'PREGNANCY' && e.status === 'ONGOING')

/** Une grossesse en cours change ce qu'on peut prescrire : elle est dite en tête, ou dite non lisible. */
function pregnancy(source: ExportSource): Section[] {
  const title = 'Grossesse en cours'
  if (source.patient.gender === 'M') return []
  if (!source.can('maternity.view')) return [{ key: 'pregnancy', title, empty: 'HIDDEN', blocks: text('Non lisible par l’auteur de cet export : à demander à la patiente.', true) }]
  const events = ongoingPregnancies(source.events)
  if (events.length === 0) return []
  return [{
    key: 'pregnancy', title,
    blocks: events.flatMap((e) => {
      const t = describeEvent(e, '')
      return [...text(t.alert, true), ...t.lines.flatMap((l) => text(l)), ...text(`Déclarée le ${formatTimestampDate(e.occurred_at)} · ${e.ref_number}${by(e.author_name)}`)]
    }),
  }]
}

/** Examens demandés dont aucun résultat en vigueur n'est validé : à dire, car le lecteur croirait à une absence. */
function waiting(source: ExportSource, kind: 'LAB' | 'IMAGING') {
  const items = source.events.flatMap((e): { name: string; status: string; version: number }[] => {
    if (e.kind !== kind || e.status === 'CANCELLED') return []
    return e.kind === 'LAB' ? e.details.tests : e.kind === 'IMAGING' ? e.details.exams : []
  }).filter((i) => i.status !== 'VALIDATED')
  return {
    pending: items.filter((i) => i.version === 1 && i.status !== 'NOT_DONE').map((i) => i.name),
    retracted: items.filter((i) => i.version > 1).map((i) => i.name),
  }
}
function waitingBlocks(source: ExportSource, kind: 'LAB' | 'IMAGING'): Block[] {
  const { pending, retracted } = waiting(source, kind)
  return [
    ...text(retracted.length > 0 && `Résultat précédent ANNULÉ, ne plus en tenir compte : ${retracted.join(', ')}`, true),
    ...text(pending.length > 0 && `Demandé, résultat pas encore validé : ${pending.join(', ')}`),
  ]
}

const diagnosisText = (d: { label: string | null; code: string | null; notes: string | null }) =>
  `${d.label}${d.code ? ` (${d.code})` : ''}${d.notes ? `, ${d.notes}` : ''}`

export function consultationBlocks(c: ExportSource['data']['consultations'][number]): Block[] {
  const primary = c.diagnoses.filter((d) => d.type === 'PRIMARY').map(diagnosisText)
  const others = c.diagnoses.filter((d) => d.type !== 'PRIMARY').map(diagnosisText)
  return [
    { kind: 'title', text: `${formatFullDayTime(c.at)} · ${c.number}${by(c.doctor)}${c.status === 'ABANDONED' ? ' · Abandonnée' : ''}` },
    ...(c.status === 'ABANDONED' ? text(`Consultation abandonnée : ${c.abandon_reason ?? 'motif non précisé'}`) : []),
    ...labelled('Motif', c.reason),
    ...labelled('Histoire de la maladie', c.history),
    ...labelled('Observations', c.notes),
    ...labelled('Diagnostic', primary.join(' ; ')),
    ...labelled('Diagnostics associés', others.join(' ; ')),
    ...labelled('Conduite à tenir', c.plan),
    ...c.cares.flatMap((k) => text(`Soin prescrit : ${consultationCareText(k)}`)),
    ...labelled('À revoir le', formatDate(c.follow_up_date)),
    ...addendaBlocks(c.addenda),
  ]
}

function resultCells(r: ExportLabResult, only: boolean, test: string): string[] {
  const value = r.value_numeric !== null ? formatNumber(r.value_numeric) : r.value_text ?? ''
  const state = r.flag === null ? 'sans norme pour ce patient' : (FLAG_LABELS[r.flag as LabResultFlag] ?? r.flag).toLowerCase()
  return [only ? test : r.name, `${value}${r.unit ? ` ${r.unit}` : ''}`, r.reference_text ?? formatBounds(r.reference_low, r.reference_high), state]
}

export function labBlocks(t: ExportLabTest): Block[] {
  return [
    { kind: 'title', text: `${formatTimestampDate(t.collected_at ?? t.requested_at)} · ${t.name} · ${t.order_number}` },
    ...(t.corrected ? text(`Résultat corrigé, remplace le précédent${t.correction_reason ? ` : ${t.correction_reason}` : ''}`, true) : []),
    {
      kind: 'table', head: ['Examen', 'Résultat', 'Norme', 'Remarque'],
      rows: t.results.map((r) => ({ cells: resultCells(r, t.results.length === 1, t.name), alert: r.flag !== null && r.flag !== 'NORMAL' })),
    },
    ...labelled('Commentaire', t.comment),
    ...text(`Validé le ${formatFullDayTime(t.validated_at)}${by(t.validator)}`),
  ]
}

export function imagingBlocks(x: ExportSource['data']['imaging'][number]): Block[] {
  return [
    { kind: 'title', text: `${formatTimestampDate(x.performed_at ?? x.requested_at)} · ${examLabel(x.name, x.side as ImagingSide | null)} · ${x.order_number}` },
    ...(x.corrected ? text(`Compte rendu corrigé, remplace le précédent${x.correction_reason ? ` : ${x.correction_reason}` : ''}`, true) : []),
    ...(x.critical ? text('Résultat grave', true) : []),
    ...labelled('Technique', x.technique),
    ...labelled('Résultat', x.findings),
    ...labelled('Conclusion', x.conclusion),
    ...text(x.files > 0 && `${x.files} image(s) ou document(s) gardé(s) à la clinique, à demander si besoin.`),
    ...text(`Validé le ${formatFullDayTime(x.validated_at)}${by(x.validator)}`),
  ]
}

export function stayBlocks(s: ExportSource['data']['stays'][number]): Block[] {
  const d = s.discharge
  return [
    {
      kind: 'title',
      text: `Du ${formatTimestampDate(s.admitted_at)} ${s.discharged_at ? `au ${formatTimestampDate(s.discharged_at)}` : '(séjour en cours)'} · ${s.number}${by(s.doctor)}`,
    },
    ...text(s.service),
    ...labelled('Motif', s.reason),
    ...(d ? [
      ...text(d.type === 'DECEASED' && `Décès${d.died_at ? ` le ${formatFullDayTime(d.died_at)}` : ''}`, true),
      ...text(d.type !== 'DECEASED' && [DISCHARGE_LABELS[d.type as keyof typeof DISCHARGE_LABELS] ?? d.type, d.destination].filter(Boolean).join(' · ')),
      ...labelled('Diagnostic de sortie', d.final_diagnosis),
      ...labelled('Résumé du séjour', d.summary),
      ...labelled('Suites à donner', d.follow_up),
      ...addendaBlocks(d.addenda),
    ] : text(s.discharged_at && 'Compte rendu de sortie non signé.')),
  ]
}

export function surgeryBlocks(s: ExportSource['data']['surgeries'][number]): Block[] {
  const r = s.report
  return [
    { kind: 'title', text: `${formatFullDayTime(s.started_at)} · ${s.name ?? 'Intervention'} · ${s.number}${by(s.surgeon)}` },
    ...labelled('Indication', s.indication),
    ...text(s.aborted_reason && `Intervention interrompue : ${s.aborted_reason}`, true),
    ...(r ? [
      ...labelled('Geste réalisé', r.performed),
      ...labelled('Constatations', r.findings),
      ...labelled('Technique', r.technique),
      ...text(r.complications && `Complications : ${r.complications}`, true),
      ...labelled('Prélèvements', r.specimens),
      ...labelled('Consignes après l’intervention', r.orders),
    ] : text('Compte rendu opératoire non signé.')),
    ...addendaBlocks(s.addenda),
  ]
}

/** Une consultation non signée n'est pas un document : elle reste à la clinique. */
export const exportableEvents = (events: TimelineEvent[]) => events.filter((e) => !(e.kind === 'CONSULTATION' && e.status === 'DRAFT'))

function timeline(events: TimelineEvent[]): Block[] {
  if (events.length === 0) return []
  return [{
    kind: 'table', head: ['Date', 'Événement', 'Détail'],
    rows: events.map((e) => {
      const t = describeEvent(e, '')
      return {
        cells: [formatFullDayTime(e.occurred_at), [t.title, t.badge, e.ref_number, e.author_name].filter(Boolean).join('\n'), [t.alert, ...t.lines].filter(Boolean).join('\n')],
        alert: Boolean(t.alert),
      }
    }),
  }]
}

/** Limites de l'export, écrites dans le document lui-même : le lecteur ne voit pas l'écran. */
export function limits(source: ExportSource): string[] {
  const hidden = missingGroups(source.can)
  const n = source.data.unsigned_consultations
  const partial = missingGroups((p) => source.data.access[p] === 'ALL').filter((label) => !hidden.includes(label))
  const results = (['LAB', 'IMAGING'] as const).flatMap((k) => Object.values(waiting(source, k)).flat()).length
  return [
    hidden.length > 0 ? `Rubriques que l’auteur de l’export n’a pas le droit de lire, donc absentes : ${hidden.join(', ')}.` : '',
    partial.length > 0 ? `Rubriques lues dans une partie seulement des établissements : ${partial.join(', ')}.` : '',
    results > 0 ? `${results} examen(s) sans résultat validé au moment de l’export.` : '',
    n > 0 ? `${n} consultation(s) non signée(s), non reprise(s).` : '',
    'Non repris : images de radiologie, dépistages de la grossesse, fiches d’anesthésie, suivi détaillé du travail et de l’accouchement, assurance et factures.',
  ].filter(Boolean)
}

export const bloodGroup = (patient: ExportSource['patient']) =>
  patient.blood_group && `${patient.blood_group} (déclaré, à vérifier avant toute transfusion)`

export function buildSections(source: ExportSource): Section[] {
  const { data, can } = source
  const section = (key: SectionKey, title: string, permission: string, blocks: Block[]): Section => {
    if (!can(permission)) return { key, title, empty: 'HIDDEN', blocks: text('Non lisible par l’auteur de cet export : à demander à la clinique.', true) }
    return blocks.length > 0 ? { key, title, blocks } : { key, title, empty: 'NONE', blocks: text('Rien d’enregistré.') }
  }
  return [
    { key: 'allergies', title: 'Allergies', ...summaryBlocks(source, 'ALLERGIES') },
    ...pregnancy(source),
    { key: 'history', title: 'Antécédents', ...summaryBlocks(source, 'HISTORY') },
    { key: 'treatments', title: 'Traitements en cours', ...treatments(source) },
    section('consultations', 'Consultations', 'consultation.view', data.consultations.flatMap(consultationBlocks)),
    section('prescriptions', 'Ordonnances', 'consultation.view', data.prescriptions.flatMap((p) => [
      { kind: 'title', text: `${formatTimestampDate(p.at)} · ${p.number}${by(p.doctor)}` } as Block,
      ...p.items.flatMap((i) => text(prescribedText(i))),
      ...labelled('Consignes', p.instructions),
    ])),
    section('lab', 'Résultats de laboratoire', 'lab.view', [...waitingBlocks(source, 'LAB'), ...data.lab.flatMap(labBlocks)]),
    section('imaging', 'Comptes rendus de radiologie', 'imaging.view', [...waitingBlocks(source, 'IMAGING'), ...data.imaging.flatMap(imagingBlocks)]),
    section('stays', 'Hospitalisations', 'hospitalization.view_record', data.stays.flatMap(stayBlocks)),
    section('surgeries', 'Interventions', 'surgery.view', data.surgeries.flatMap(surgeryBlocks)),
    { key: 'timeline', title: 'Chronologie complète', ...((blocks) => (blocks.length > 0 ? { blocks } : { blocks: text('Rien d’enregistré.'), empty: 'NONE' as const }))(timeline(exportableEvents(source.events))) },
  ]
}
