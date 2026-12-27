import { DEMO_TIMEZONE } from '@/core/config/app'
import { formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { examLabel } from '@/modules/imaging/components/imagingDisplay'
import type { ImagingSide } from '@/modules/imaging/types'
import { patientFullName } from '../components/patientDisplay'
import { pendingText, prescribedText } from '../components/timelineDisplay'
import { ALLERGY_SEVERITIES } from '../medicalTypes'
import { MARITAL_STATUS_LABELS } from '../types'
import {
  bloodGroup, buildSections, careText, consultationBlocks, consultationCareText, imagingBlocks, isInterrupted, labBlocks, limits, noTreatmentReason, ongoingPregnancies, openConsultationCares, pendingEmergencyCares, stayBlocks, summaryBlocks, surgeryBlocks,
  type Block, type Section, type SectionKey,
} from './content'
import type { ExportLabResult, ExportSource } from './exportTypes'

// Résumé patient international (IPS 2.0, https://hl7.org/fhir/uv/ips) : un document FHIR R4 qu'un autre
// logiciel sait lire. Les codes viennent des référentiels : CIM-10, LOINC, ATC. Sans code, le texte seul.
const IPS = 'http://hl7.org/fhir/uv/ips/StructureDefinition/'
const LOINC = 'http://loinc.org'
const SNOMED = 'http://snomed.info/sct'
const ATC = 'http://www.whocc.no/atc'
const ICD10 = 'http://hl7.org/fhir/sid/icd-10'
const UCUM = 'http://unitsofmeasure.org'
const TERMINOLOGY = 'http://terminology.hl7.org/CodeSystem/'
const UNKNOWN = { extension: [{ url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'unknown' }] }

export interface FhirResource { resourceType: string; [key: string]: unknown }
export interface FhirBundle extends FhirResource { entry: { fullUrl: string; resource: FhirResource }[] }

/** Unités du laboratoire dans l'écriture internationale (UCUM) ; une unité inconnue reste en texte. */
const UNITS: Record<string, string> = {
  'g/dL': 'g/dL', 'g/L': 'g/L', 'mg/L': 'mg/L', 'mmol/L': 'mmol/L', 'UI/L': '[IU]/L', '%': '%', fL: 'fL', pg: 'pg', mm: 'mm',
  '10³/µL': '10*3/uL', '10⁶/µL': '10*6/uL', '/µL': '/uL', '/mm³': '/mm3',
}
const MARITAL: Record<string, string> = { SINGLE: 'S', MARRIED: 'M', COHABITING: 'T', DIVORCED: 'D', WIDOWED: 'W' }
const FLAGS: Record<string, string> = { NORMAL: 'N', LOW: 'L', HIGH: 'H', CRITICAL_LOW: 'LL', CRITICAL_HIGH: 'HH', ABNORMAL: 'A' }

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  // Les autres caractères de contrôle sont interdits en XML.
  .replaceAll('\n', '<br/>').replace(/\p{Cc}/gu, ' ')

export function narrative(blocks: Block[]) {
  const html = blocks.map((b) => {
    if (b.kind === 'title') return `<p><b>${escape(b.text)}</b></p>`
    if (b.kind === 'text') return `<p>${b.alert ? `<b>${escape(b.text)}</b>` : escape(b.text)}</p>`
    const row = (cells: string[], tag: 'th' | 'td') => `<tr>${cells.map((c) => `<${tag}>${escape(c)}</${tag}>`).join('')}</tr>`
    return `<table><thead>${row(b.head, 'th')}</thead><tbody>${b.rows.map((r) => row(r.cells, 'td')).join('')}</tbody></table>`
  }).join('')
  return { status: 'generated', div: `<div xmlns="http://www.w3.org/1999/xhtml" lang="fr" xml:lang="fr">${html}</div>` }
}

/** Enlève les champs vides : FHIR n'accepte ni null, ni texte vide, ni liste vide. */
function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map(clean).filter((v) => v !== undefined && v !== null) as T
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))) as T
}

const concept = (label: string | null, system?: string, code?: string | null) =>
  ({ coding: code && system ? [{ system, code, display: undefined as string | undefined }] : undefined, text: label ?? undefined })
const coded = (system: string, code: string, display?: string) => ({ coding: [{ system, code, display }] })
const profile = (name: string) => ({ profile: [`${IPS}${name}-uv-ips`] })
const cim10 = (label: string | null, code: string | null) => concept(label, ICD10, code)
const category = (code: string, system = 'observation-category') => [coded(`${TERMINOLOGY}${system}`, code)]

const isDrug = (c: { care_type: string }) => c.care_type === 'MEDICATION' || c.care_type === 'INFUSION'

export function buildBundle(source: ExportSource, newId: () => string = () => crypto.randomUUID()): FhirBundle {
  const { patient, contact, summary, data, events } = source
  const entries = new Map<string, FhirResource>()
  /** Ajoute une fiche et rend sa référence. */
  const add = (id: string, resource: FhirResource) => {
    entries.set(id, resource)
    return { reference: `urn:uuid:${id}` }
  }
  const composition = newId()
  entries.set(composition, { resourceType: 'Composition' }) // Toujours en premier ; rempli à la fin.

  const system = `urn:uuid:${data.organization.id}`
  const number = (value: string) => ({ system, value })
  const died = data.stays.find((s) => s.discharge?.died_at)?.discharge?.died_at
  const subject = add(patient.id, {
    resourceType: 'Patient', meta: profile('Patient'),
    identifier: [{ type: coded(`${TERMINOLOGY}v2-0203`, 'MR'), ...number(patient.patient_number), assigner: { display: data.organization.name } }],
    active: patient.status !== 'INACTIVE',
    name: [{ use: 'official', text: patientFullName(patient), family: patient.last_name, given: [patient.first_name, patient.middle_name] }],
    telecom: [patient.phone && { system: 'phone', value: patient.phone }, patient.email && { system: 'email', value: patient.email }].filter(Boolean),
    gender: patient.gender === 'M' ? 'male' : patient.gender === 'F' ? 'female' : 'unknown',
    // Date estimée à partir de l'âge : seule l'année a un sens.
    birthDate: patient.birth_date_is_estimated ? patient.birth_date.slice(0, 4) : patient.birth_date,
    ...(patient.status === 'DECEASED' || died ? (died ? { deceasedDateTime: died } : { deceasedBoolean: true }) : {}),
    extension: patient.birth_place ? [{ url: 'http://hl7.org/fhir/StructureDefinition/patient-birthPlace', valueAddress: { text: patient.birth_place } }] : [],
    address: patient.address ? [{ text: patient.address }] : [],
    maritalStatus: patient.marital_status
      ? concept(MARITAL_STATUS_LABELS[patient.marital_status], `${TERMINOLOGY}v3-MaritalStatus`, MARITAL[patient.marital_status]) : undefined,
    contact: contact ? [{
      relationship: contact.relationship ? [{ text: contact.relationship }] : [], name: { text: contact.name },
      telecom: contact.phone ? [{ system: 'phone', value: contact.phone }] : [],
    }] : [],
  })
  const organization = add(data.organization.id, {
    resourceType: 'Organization', meta: profile('Organization'), name: data.organization.name,
    telecom: [data.organization.phone && { system: 'phone', value: data.organization.phone }, data.organization.email && { system: 'email', value: data.organization.email }].filter(Boolean),
    address: data.organization.address ? [{ text: data.organization.address }] : [],
  })
  const practitioner = (id: string | null, name: string | null) =>
    (id && name ? add(id, { resourceType: 'Practitioner', meta: profile('Practitioner'), name: [{ text: name }] }) : undefined)
  const author = practitioner(data.author?.id ?? null, data.author?.name ?? null) ?? organization

  // --- Allergies : une allergie écartée ne part pas en fiche, un logiciel pourrait la croire en cours.
  const allergies = summary.allergies.filter((a) => a.status === 'ACTIVE').map((a) => add(a.id, {
    resourceType: 'AllergyIntolerance', meta: profile('AllergyIntolerance'),
    clinicalStatus: coded(`${TERMINOLOGY}allergyintolerance-clinical`, 'active'),
    category: a.category === 'OTHER' ? [] : [a.category.toLowerCase()],
    criticality: a.severity === 'SEVERE' ? 'high' : undefined,
    code: concept(a.substance, ATC, a.atc_code), patient: subject, recordedDate: a.recorded_at,
    // Sans réaction décrite, la norme n'a pas de place pour la gravité : elle part en note.
    note: a.severity && !a.reaction ? [{ text: `Gravité : ${ALLERGY_SEVERITIES.find((x) => x.value === a.severity)?.label.toLowerCase()}` }] : [],
    reaction: a.reaction ? [{ manifestation: [{ text: a.reaction }], severity: a.severity?.toLowerCase() }] : [],
  }))
  const noAllergyAt = summary.none?.no_known_allergies_at
  if (allergies.length === 0 && noAllergyAt && summaryBlocks(source, 'ALLERGIES').empty === 'NONE') {
    allergies.push(add(newId(), {
      resourceType: 'AllergyIntolerance', meta: profile('AllergyIntolerance'),
      clinicalStatus: coded(`${TERMINOLOGY}allergyintolerance-clinical`, 'active'),
      code: { ...coded(SNOMED, '716186003', 'No known allergy'), text: 'Aucune allergie connue' }, patient: subject, recordedDate: noAllergyAt,
    }))
  }

  // --- Antécédents, rangés dans les rubriques internationales.
  const history = { problems: [] as object[], past: [] as object[], procedures: [] as object[], family: [] as object[], social: [] as object[] }
  for (const h of summary.history) {
    const label = cim10(h.label, h.diagnosis?.code ?? null)
    const ended = h.status === 'ACTIVE' ? null : `Terminé le ${formatTimestampDate(h.closed_at)} : ${h.close_reason}`
    const note = [h.notes, ended].filter(Boolean).map((t) => ({ text: t }))
    const year = h.onset_year ? String(h.onset_year) : undefined
    if (h.category === 'SURGICAL') {
      history.procedures.push(add(h.id, {
        resourceType: 'Procedure', meta: profile('Procedure'), status: 'completed', code: { text: h.label }, subject,
        ...(year ? { performedDateTime: year } : { _performedDateTime: UNKNOWN }), note,
      }))
    } else if (h.category === 'FAMILY') {
      history.family.push(add(h.id, {
        resourceType: 'FamilyMemberHistory', status: 'partial', patient: subject, date: h.recorded_at,
        relationship: { ...coded(`${TERMINOLOGY}v3-RoleCode`, 'FAMMEMB'), text: 'Famille' }, condition: [{ code: label, onsetString: year, note }],
      }))
    } else if (h.category === 'LIFESTYLE') {
      history.social.push(add(h.id, {
        resourceType: 'Observation', status: 'final', category: category('social-history'), code: { text: 'Mode de vie' }, subject,
        ...(ended ? { effectivePeriod: { start: year, end: h.closed_at } } : { effectiveDateTime: h.recorded_at }), performer: [organization],
        valueString: ended ? `${h.label} (passé)` : h.label, note: [...note, ...(year ? [{ text: `Depuis ${year}` }] : [])],
      }))
    } else {
      const active = h.status === 'ACTIVE' && h.category === 'MEDICAL'
      history[active ? 'problems' : 'past'].push(add(h.id, {
        resourceType: 'Condition', meta: profile('Condition'),
        clinicalStatus: coded(`${TERMINOLOGY}condition-clinical`, h.status === 'ACTIVE' ? 'active' : 'resolved'),
        category: category('problem-list-item', 'condition-category'), code: label, subject, onsetDateTime: year, recordedDate: h.recorded_at, note,
      }))
    }
  }

  // --- Traitements en cours, puis ordonnances.
  const medications = summary.treatments.filter((t) => t.status === 'ACTIVE').map((t) => add(t.id, {
    resourceType: 'MedicationStatement', meta: profile('MedicationStatement'), status: 'active',
    medicationCodeableConcept: concept(t.medication?.name ?? t.free_text, ATC, t.medication?.atc_code), subject, dateAsserted: t.recorded_at,
    ...(t.started_on ? { effectivePeriod: { start: t.started_on } } : { _effectiveDateTime: UNKNOWN }),
    reasonCode: t.reason ? [{ text: t.reason }] : [], dosage: t.posology ? [{ text: t.posology }] : [],
  }))
  for (const c of data.active_cares.filter(isDrug)) {
    medications.push(add(c.id, {
      resourceType: 'MedicationRequest', meta: profile('MedicationRequest'), status: 'active', intent: 'order',
      medicationCodeableConcept: { text: c.label }, subject, authoredOn: c.start_at, requester: practitioner(c.doctor_id, c.doctor),
      dosageInstruction: [{ text: careText(c), timing: c.schedule_type === 'ONCE' ? undefined : { repeat: { boundsPeriod: { start: c.start_at, end: c.end_at } } } }],
    }))
  }
  // Un pansement ou une surveillance se lit dans le texte : ce n'est pas un médicament.
  pendingEmergencyCares(events).filter(isDrug).forEach((c) => medications.push(add(newId(), {
    resourceType: 'MedicationRequest', meta: profile('MedicationRequest'), status: 'active', intent: 'order',
    medicationCodeableConcept: { text: c.label }, subject, dosageInstruction: [{ text: pendingText(c) }], note: [{ text: 'Prescrit aux urgences, pas encore fait.' }],
  })))
  for (const c of openConsultationCares(source).filter(isDrug)) {
    medications.push(add(c.id, {
      resourceType: 'MedicationRequest', meta: profile('MedicationRequest'), status: isInterrupted(c, data.generated_at) ? 'unknown' : 'active', intent: 'order',
      medicationCodeableConcept: { text: c.label }, subject, authoredOn: c.activated_at, requester: practitioner(c.doctor_id, c.doctor),
      dosageInstruction: [{ text: consultationCareText(c) }],
    }))
  }
  const prescriptions = data.prescriptions.flatMap((p) => p.items.map((i) => add(i.id, {
    // « unknown » : la clinique ne sait pas si le patient suit encore cette ordonnance.
    resourceType: 'MedicationRequest', meta: profile('MedicationRequest'), status: 'unknown', intent: 'order',
    groupIdentifier: number(p.number), medicationCodeableConcept: concept(i.label, ATC, i.atc_code), subject, authoredOn: p.at,
    requester: practitioner(p.doctor_id, p.doctor), dosageInstruction: [{ text: prescribedText(i) }], note: p.instructions ? [{ text: p.instructions }] : [],
  })))

  // --- Passages : consultations, urgences, séjours.
  const encounters = data.consultations.map((c) => {
    const encounter = { reference: `urn:uuid:${c.id}` }
    const conditions = c.diagnoses.map((d) => add(d.id, {
      resourceType: 'Condition', meta: profile('Condition'), category: category('encounter-diagnosis', 'condition-category'),
      code: cim10(d.label, d.code), subject, encounter, recordedDate: c.at,
      // Un avenant peut corriger le diagnostic : il suit la fiche, pour qui ne lit pas la consultation.
      note: [...(d.notes ? [{ text: d.notes }] : []), ...c.addenda.map((x) => ({ text: `Avenant du ${formatFullDayTime(x.at)} : ${x.content}` }))],
    }))
    const doctor = practitioner(c.doctor_id, c.doctor)
    return [add(c.id, {
      resourceType: 'Encounter', text: narrative(consultationBlocks(c)), identifier: [number(c.number)],
      status: c.status === 'ABANDONED' ? 'cancelled' : 'finished', class: { system: `${TERMINOLOGY}v3-ActCode`, code: 'AMB', display: 'ambulatory' },
      subject, participant: doctor ? [{ individual: doctor }] : [], period: { start: c.at }, reasonCode: c.reason ? [{ text: c.reason }] : [],
      diagnosis: conditions.map((condition) => ({ condition })), serviceProvider: organization,
    }), ...conditions]
  }).flat()
  for (const s of data.stays) {
    const doctor = practitioner(s.doctor_id, s.doctor)
    encounters.push(add(s.id, {
      resourceType: 'Encounter', text: narrative(stayBlocks(s)), identifier: [number(s.number)], status: s.discharged_at ? 'finished' : 'in-progress',
      class: { system: `${TERMINOLOGY}v3-ActCode`, code: 'IMP', display: 'inpatient encounter' }, subject, participant: doctor ? [{ individual: doctor }] : [],
      period: { start: s.admitted_at, end: s.discharged_at }, reasonCode: [{ text: s.reason }], serviceProvider: organization,
    }))
  }
  const vitals: object[] = []
  for (const e of events) {
    if (e.kind === 'EMERGENCY' && e.status !== 'CANCELLED') {
      encounters.push(add(e.ref_id, {
        resourceType: 'Encounter', identifier: e.ref_number ? [number(e.ref_number)] : [], status: e.status === 'CLOSED' ? 'finished' : 'in-progress',
        class: { system: `${TERMINOLOGY}v3-ActCode`, code: 'EMER', display: 'emergency' }, subject, period: { start: e.occurred_at },
        reasonCode: [{ text: e.details.reason }], serviceProvider: organization,
      }))
    }
    if (e.kind !== 'VITALS') continue
    const d = e.details
    const quantity = (value: number, unit: string, code: string) => ({ value, unit, system: UCUM, code })
    const vital = (code: string, display: string, value: object) => vitals.push(add(newId(), {
      resourceType: 'Observation', status: 'final', category: category('vital-signs'), code: coded(LOINC, code, display), subject,
      effectiveDateTime: e.occurred_at, performer: [organization], ...value,
    }))
    const simple = (value: number | null, code: string, display: string, unit: string, ucum = unit) =>
      value !== null && vital(code, display, { valueQuantity: quantity(value, unit, ucum) })
    simple(d.temperature, '8310-5', 'Body temperature', '°C', 'Cel')
    simple(d.heart_rate, '8867-4', 'Heart rate', '/min')
    simple(d.respiratory_rate, '9279-1', 'Respiratory rate', '/min')
    simple(d.oxygen_saturation, '2708-6', 'Oxygen saturation in Arterial blood', '%')
    simple(d.weight, '29463-7', 'Body weight', 'kg')
    simple(d.height, '8302-2', 'Body height', 'cm')
    const pressures = ([[d.systolic_bp, '8480-6', 'Systolic blood pressure'], [d.diastolic_bp, '8462-4', 'Diastolic blood pressure']] as const)
      .filter(([value]) => value !== null)
    if (pressures.length > 0) {
      vital('85354-9', 'Blood pressure panel with all children optional', {
        component: pressures.map(([value, code, display]) => ({ code: coded(LOINC, code, display), valueQuantity: quantity(value as number, 'mmHg', 'mm[Hg]') })),
      })
    }
  }

  // --- Résultats : un compte rendu par examen, une observation par valeur.
  const value = (r: ExportLabResult) => {
    if (r.value_numeric === null) return { valueString: r.value_text }
    const code = r.unit ? UNITS[r.unit] : undefined
    return { valueQuantity: { value: r.value_numeric, unit: r.unit, ...(code ? { system: UCUM, code } : {}) } }
  }
  const bound = (n: number | null, unit: string | null) => (n === null ? undefined : { value: n, unit })
  const results = data.lab.flatMap((t) => {
    const performer = [practitioner(t.validator_id, t.validator) ?? organization]
    const status = t.corrected ? 'corrected' : 'final'
    const effectiveDateTime = t.collected_at ?? t.requested_at
    const observations = t.results.map((r) => add(r.id, {
      resourceType: 'Observation', meta: profile('Observation-results-laboratory-pathology'), status, category: category('laboratory'),
      code: concept(t.results.length === 1 ? t.name : `${t.name} : ${r.name}`, LOINC, r.loinc_code), subject, effectiveDateTime, issued: t.validated_at, performer,
      ...value(r),
      interpretation: r.flag ? [coded(`${TERMINOLOGY}v3-ObservationInterpretation`, FLAGS[r.flag] ?? 'A')] : [],
      note: r.flag ? [] : [{ text: 'Sans norme pour ce patient : à interpréter.' }],
      referenceRange: r.reference_text || r.reference_low !== null || r.reference_high !== null
        ? [{ low: bound(r.reference_low, r.unit), high: bound(r.reference_high, r.unit), text: r.reference_text }] : [],
    }))
    return [add(t.id, {
      resourceType: 'DiagnosticReport', meta: profile('DiagnosticReport'), text: narrative(labBlocks(t)), identifier: [number(`${t.order_number}/${t.id}`)], status,
      category: category('LAB', 'v2-0074'), code: concept(t.name, LOINC, t.loinc_code), subject, effectiveDateTime, issued: t.validated_at, performer,
      result: observations, conclusion: t.comment,
    }), ...observations]
  })
  for (const x of data.imaging) {
    results.push(add(x.id, {
      resourceType: 'DiagnosticReport', meta: profile('DiagnosticReport'), text: narrative(imagingBlocks(x)), identifier: [number(`${x.order_number}/${x.id}`)],
      status: x.corrected ? 'corrected' : 'final', category: category('RAD', 'v2-0074'), code: { text: examLabel(x.name, x.side as ImagingSide | null) }, subject,
      effectiveDateTime: x.performed_at ?? x.requested_at, issued: x.validated_at, performer: [practitioner(x.validator_id, x.validator) ?? organization],
      conclusion: x.conclusion ?? x.findings,
    }))
  }

  const surgeries = data.surgeries.map((s) => {
    const surgeon = practitioner(s.surgeon_id, s.surgeon)
    return add(s.id, {
      resourceType: 'Procedure', meta: profile('Procedure'), text: narrative(surgeryBlocks(s)), identifier: [number(s.number)],
      status: s.aborted_reason ? 'stopped' : s.ended_at ? 'completed' : 'in-progress', statusReason: s.aborted_reason ? { text: s.aborted_reason } : undefined,
      code: { text: s.report?.performed ?? s.name ?? 'Intervention' }, subject, performedPeriod: { start: s.started_at, end: s.ended_at },
      performer: surgeon ? [{ actor: surgeon }] : [], reasonCode: [{ text: s.indication }], complication: s.report?.complications ? [{ text: s.report.complications }] : [],
    })
  })

  const pregnancies = ongoingPregnancies(events).flatMap((e) => {
    const observation = (kind: string, code: string, display: string, value: object) => add(newId(), {
      resourceType: 'Observation', meta: profile(`Observation-pregnancy-${kind}`), status: 'final', code: coded(LOINC, code, display), subject,
      effectiveDateTime: e.occurred_at, performer: [organization], ...value,
    })
    const risk = [e.details.risk_level === 'HIGH' && 'Grossesse à risque', e.details.risk_factors, e.details.notes].filter(Boolean).map((t) => ({ text: t }))
    return [
      observation('status', '82810-3', 'Pregnancy status', { valueCodeableConcept: { ...coded(SNOMED, '77386006', 'Pregnant'), text: 'Grossesse en cours' }, note: risk }),
      ...(e.details.expected_due_date ? [observation('edd', '11778-8', 'Delivery date Estimated', { valueDateTime: e.details.expected_due_date })] : []),
    ]
  })
  const group = bloodGroup(patient)
  const blood = group ? [add(newId(), {
    // « preliminary » : déclaré à l'accueil, pas un résultat de laboratoire.
    resourceType: 'Observation', status: 'preliminary', code: { ...coded(LOINC, '882-1', 'ABO and Rh group [Type] in Blood'), text: 'Groupe sanguin déclaré' }, subject,
    effectiveDateTime: patient.created_at, performer: [organization], valueString: patient.blood_group, note: [{ text: 'Déclaré, à vérifier avant toute transfusion.' }],
  })] : []

  // --- Les rubriques du document. Vide ne veut pas toujours dire « rien » : la raison est codée.
  const EMPTY = { NONE: ['nilknown', 'Nil Known'], UNKNOWN: ['unavailable', 'Unavailable'], HIDDEN: ['withheld', 'Information Withheld'] } as const
  const contents = Object.fromEntries(buildSections(source).map((s) => [s.key, s])) as Record<Exclude<SectionKey, 'pregnancy'>, Section> & { pregnancy?: Section }
  const part = (title: string, loinc: string | null, blocks: Block[], entry: object[], empty?: Section['empty']) => ({
    title, code: loinc ? coded(LOINC, loinc) : { text: title }, text: narrative(blocks), entry,
    emptyReason: entry.length === 0 && empty ? coded(`${TERMINOLOGY}list-empty-reason`, EMPTY[empty][0], EMPTY[empty][1]) : undefined,
  })
  const from = (key: SectionKey, loinc: string | null, entry: object[], fallback?: Section['empty']) => {
    const { title, blocks, empty = fallback } = contents[key] as Section
    return part(title, loinc, blocks, entry, empty)
  }
  const historyOf = (keep: (h: ExportSource['summary']['history'][number]) => boolean): Block[] =>
    summaryBlocks({ ...source, summary: { ...summary, history: summary.history.filter(keep), mentions: [] } }, 'HISTORY').blocks
  const optional = (title: string, loinc: string, entry: object[], keep: Parameters<typeof historyOf>[0]) =>
    (entry.length > 0 ? [part(title, loinc, historyOf(keep), entry)] : [])

  entries.set(composition, {
    resourceType: 'Composition', meta: profile('Composition'), language: 'fr', text: narrative(limits(source).map((l) => ({ kind: 'text', text: l }))),
    identifier: { system: 'urn:ietf:rfc:3986', value: `urn:uuid:${composition}` }, status: 'final',
    type: coded(LOINC, '60591-5', 'Patient summary Document'), subject, date: data.generated_at, author: [author], custodian: organization,
    title: `Dossier médical de ${patientFullName(patient)}, exporté le ${formatFullDayTime(data.generated_at)} (${DEMO_TIMEZONE})`, confidentiality: 'N',
    event: [{ code: [coded(`${TERMINOLOGY}v3-ActClass`, 'PCPR')], period: { end: data.generated_at } }],
    section: [
      ...(contents.pregnancy ? [from('pregnancy', '10162-6', pregnancies)] : []),
      // Ces trois rubriques sont obligatoires : sans fiche, la norme veut une raison.
      from('allergies', '48765-2', allergies, 'UNKNOWN'),
      // Un pansement en cours n'est pas un médicament : la raison du vide ne porte que sur les médicaments.
      part(contents.treatments.title, '10160-0', contents.treatments.blocks, medications, noTreatmentReason(source)),
      // La rubrique lisible reprend TOUS les antécédents, avec ce qui est écrit dans d'autres documents.
      part('Problèmes de santé et antécédents', '11450-4', contents.history.blocks, history.problems, contents.history.empty ?? 'UNKNOWN'),
      ...optional('Antécédents passés', '11348-0', history.past, (h) => h.category === 'OBSTETRIC' || (h.category === 'MEDICAL' && h.status !== 'ACTIVE')),
      ...optional('Antécédents familiaux', '10157-6', history.family, (h) => h.category === 'FAMILY'),
      ...optional('Mode de vie', '29762-2', history.social, (h) => h.category === 'LIFESTYLE'),
      part('Interventions', '47519-4', [...(history.procedures.length > 0 ? historyOf((h) => h.category === 'SURGICAL') : []), ...contents.surgeries.blocks],
        [...history.procedures, ...surgeries], contents.surgeries.empty),
      part('Résultats de laboratoire et de radiologie', '30954-2', [...contents.lab.blocks, ...contents.imaging.blocks], results,
        contents.lab.empty === 'HIDDEN' || contents.imaging.empty === 'HIDDEN' ? 'HIDDEN' : contents.lab.empty && contents.imaging.empty ? 'NONE' : 'UNKNOWN'),
      ...(group ? [part('Groupe sanguin déclaré', null, [{ kind: 'text', text: group }], blood)] : []),
      ...(vitals.length > 0 ? [part('Constantes', '8716-3', [{ kind: 'text', text: 'Mesures détaillées dans la chronologie.' }], vitals)] : []),
      part('Consultations et séjours', '46240-8', [...contents.consultations.blocks, ...contents.stays.blocks], encounters,
        contents.consultations.empty === 'HIDDEN' || contents.stays.empty === 'HIDDEN' ? 'HIDDEN' : 'NONE'),
      from('prescriptions', '57828-6', prescriptions),
      from('timeline', null, []),
    ],
  })

  const id = newId()
  return clean({
    resourceType: 'Bundle', meta: profile('Bundle'), language: 'fr', identifier: { system: 'urn:ietf:rfc:3986', value: `urn:uuid:${id}` },
    type: 'document', timestamp: data.generated_at,
    entry: [...entries].map(([key, resource]) => ({ fullUrl: `urn:uuid:${key}`, resource })),
  })
}
