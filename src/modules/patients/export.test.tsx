import { readFileSync } from 'node:fs'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import { TIMELINE_GROUPS } from './components/timelineDisplay'
import { buildSections, limits } from './export/content'
import type { ExportSource } from './export/exportTypes'
import { buildBundle, narrative, type FhirBundle, type FhirResource } from './export/fhir'
import { pdfDefinition, printable } from './export/pdf'
import * as exportService from './services/exportService'
import * as patientService from './services/patientService'
import * as timelineService from './services/timelineService'
import type { TimelineEvent } from './timelineTypes'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/patientService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/patientService')>()), getPatient: vi.fn(),
}))
vi.mock('./services/exportService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/exportService')>()
  return { ...original, getExportSource: vi.fn(original.getExportSource), recordExport: vi.fn(), listExports: vi.fn() }
})
vi.mock('./services/medicalService', () => ({ getMedicalSummary: vi.fn(async () => ({ allergies: [], history: [], treatments: [], none: null, mentions: [] })) }))
vi.mock('./services/timelineService', () => ({ getTimeline: vi.fn() }))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/core/supabase/client', async (importOriginal) => ({ ...(await importOriginal<object>()), getSupabase: () => ({ rpc }) }))

const auth = vi.mocked(authService)
const service = vi.mocked(exportService)

/** Caractères d'une police TrueType (table cmap, format 4 : plan multilingue de base). */
function fontCharacters(path: string): Set<number> {
  const f = readFileSync(path)
  const tables = f.readUInt16BE(4)
  const at = Array.from({ length: tables }, (_, i) => 12 + i * 16).find((o) => f.toString('latin1', o, o + 4) === 'cmap')!
  const cmap = f.readUInt32BE(at + 8)
  const sub = Array.from({ length: f.readUInt16BE(cmap + 2) }, (_, i) => cmap + f.readUInt32BE(cmap + 8 + i * 8)).find((o) => f.readUInt16BE(o) === 4)!
  const size = f.readUInt16BE(sub + 6)
  const found = new Set<number>()
  for (let i = 0; i < size; i += 2) {
    const start = f.readUInt16BE(sub + 16 + size + i)
    for (let c = start; c <= f.readUInt16BE(sub + 14 + i) && c !== 0xffff; c++) {
      found.add(c)
    }
  }
  return found
}

const AT = '2026-12-20T09:00:00+00:00'
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
const recorded = { recorded_at: AT, closed_at: null, close_reason: null, recorder: { display_name: 'Dr Mensah' }, closer: null }
const history = (n: number, category: string, label: string, more = {}) =>
  ({ id: uuid(n), category, label, onset_year: null, notes: null, status: 'ACTIVE', diagnosis: null, ...recorded, ...more })

const PATIENT = {
  id: uuid(1), patient_number: 'PAT-2026-000005', last_name: 'ADJOVI', first_name: 'Félicité', middle_name: null, gender: 'F',
  birth_date: '1956-01-01', birth_date_is_estimated: true, birth_place: 'Ouidah', national_id: null, marital_status: 'WIDOWED', phone: '+229 0197000000',
  email: null, address: 'Cotonou', blood_group: 'O+', status: 'ACTIVE', created_at: AT,
}
const ACCESS = Object.fromEntries(TIMELINE_GROUPS.flatMap((g) => g.anyOf).map((p) => [p, 'ALL']))
const EMPTY_DATA = {
  access: ACCESS,
  generated_at: AT, author: { id: uuid(2), name: 'Dr Mensah' },
  organization: { id: uuid(3), name: 'Clinique Sainte Léonie', address: 'Cotonou', phone: null, email: null },
  unsigned_consultations: 0, consultations: [], prescriptions: [], active_cares: [], lab: [], imaging: [], stays: [], surgeries: [],
}
const NONE = { allergies: [], history: [], treatments: [], none: null, mentions: [] }
const make = (more: object = {}) =>
  ({ patient: PATIENT, contact: null, summary: NONE, data: EMPTY_DATA, events: [], can: () => true, ...more }) as unknown as ExportSource

const result = (n: number, name: string, more: object) => ({
  id: uuid(n), name, loinc_code: null, value_numeric: null, value_text: null, unit: null, reference_low: null, reference_high: null,
  reference_text: null, flag: null, ...more,
})
const LAB_WAITING = {
  kind: 'LAB', status: 'PARTIAL', occurred_at: AT, ref_id: uuid(44), ref_number: 'LAB-2', author_name: null,
  details: {
    external_prescriber: null, clinical_info: null, cancel_reason: null, results: [],
    tests: [{ name: 'Ionogramme', status: 'ENTERED', validated_at: null, version: 2, correction_reason: 'Tube' }, { name: 'VS', status: 'COLLECTED', validated_at: null, version: 1, correction_reason: null }],
  },
}
const sheetCare = (n: number, label: string, more: object = {}) => ({
  id: uuid(n), care_type: 'MEDICATION', label, dose: '1 g', route: 'Intraveineuse', instructions: null, sessions_planned: 6, interval_hours: 12, starts_on: null,
  status: 'ACTIVE', activated_at: AT, stopped_at: null, stop_reason: null, doctor: 'Dr Mensah', doctor_id: uuid(2), done: 2, last_done_at: AT, ...more,
})
/** Un dossier avec chaque sorte de fiche. */
const FULL = make({
  contact: { name: 'ADJOVI Kossi', relationship: 'Fils', phone: '+229 0196000000' },
  summary: {
    ...NONE,
    allergies: [
      { id: uuid(10), substance: 'Pénicilline', category: 'MEDICATION', atc_code: 'J01C', reaction: 'Urticaire', severity: 'SEVERE', status: 'ACTIVE', ...recorded },
      { id: uuid(11), substance: 'Arachide', category: 'FOOD', atc_code: null, reaction: null, severity: null, status: 'INACTIVE', ...recorded, closed_at: AT, close_reason: 'Test négatif' },
    ],
    history: [
      history(12, 'MEDICAL', 'Hypertension', { diagnosis: { code: 'I10' }, onset_year: 2012 }), history(13, 'SURGICAL', 'Césarienne'),
      history(14, 'OBSTETRIC', '3 grossesses'), history(15, 'FAMILY', 'Diabète de la mère', { notes: 'Traitée' }), history(16, 'LIFESTYLE', 'Tabac', { status: 'RESOLVED', closed_at: AT, close_reason: 'A arrêté', onset_year: 1990 }),
      history(17, 'MEDICAL', 'Tuberculose', { status: 'RESOLVED', closed_at: AT, close_reason: 'Guérie' }),
    ],
    treatments: [
      { id: uuid(18), medication: { name: 'Amlodipine 5 mg', atc_code: 'C08CA01' }, free_text: null, posology: '1 le matin', reason: 'Hypertension', started_on: null, ended_on: null, status: 'ACTIVE', ...recorded },
    ],
  },
  data: {
    ...EMPTY_DATA, unsigned_consultations: 1,
    consultations: [
      {
        id: uuid(20), number: 'CS-1', at: AT, status: 'SIGNED', doctor: 'Dr Mensah', doctor_id: uuid(2), reason: 'Fièvre', history: 'Début il y a trois jours', notes: 'Saturation <95 % & fièvre\nPas de raideur',
        plan: 'Repos', follow_up_date: null, abandon_reason: null, addenda: [{ at: AT, content: 'Typhoïde' }],
        diagnoses: [{ id: uuid(21), label: 'Paludisme', code: 'B54', system: 'CIM-10', type: 'PRIMARY', notes: null }],
        cares: [sheetCare(26, 'Ceftriaxone'), sheetCare(27, 'Pansement', { care_type: 'DRESSING', dose: null }), sheetCare(28, 'Vitamine K', { done: 6 }), sheetCare(29, 'Quinine', { status: 'STOPPED', stopped_at: AT, stop_reason: 'Vertiges' })],
      },
      { id: uuid(22), number: 'CS-2', at: AT, status: 'ABANDONED', doctor: 'Dr Mensah', doctor_id: uuid(2), reason: null, history: null, notes: null, plan: null, follow_up_date: null, abandon_reason: 'Partie', addenda: [], diagnoses: [], cares: [] },
    ],
    prescriptions: [{
      id: uuid(23), number: 'OR-1', at: AT, consultation_id: uuid(20), doctor: 'Dr Mensah', doctor_id: uuid(2), instructions: null,
      items: [{ id: uuid(24), label: 'Moustiquaire', atc_code: null, dosage: null, frequency: null, route: null, duration: null, quantity: '1', instructions: null }],
    }],
    active_cares: [{
      id: uuid(25), care_type: 'MEDICATION', label: 'Nicardipine', dose: '10 mg', route: 'intraveineuse', instructions: null, schedule_type: 'INTERVAL', daily_times: null,
      interval_minutes: 480, as_needed_reason: null, min_interval_minutes: null, max_per_24h: null, start_at: AT, end_at: '2026-12-25T09:00:00+00:00', doctor: 'Dr Mensah', doctor_id: uuid(2), admission_number: 'HOS-1',
    }],
    lab: [{
      id: uuid(30), order_number: 'LAB-1', requested_at: AT, name: 'NFS', loinc_code: '58410-2', collected_at: AT, validated_at: AT, validator: 'Inès Laboratoire', validator_id: uuid(4),
      corrected: true, correction_reason: 'Erreur de saisie', comment: 'À contrôler',
      results: [
        result(31, 'Hémoglobine', { loinc_code: '718-7', value_numeric: 9.4, unit: 'g/dL', reference_low: 12, reference_high: 16, flag: 'LOW' }),
        result(32, 'Neutrophiles', { value_numeric: 12, unit: 'unité locale' }), result(33, 'Aspect', { value_text: 'Clair', reference_text: 'Clair', flag: 'NORMAL' }),
      ],
    }],
    imaging: [{
      id: uuid(34), order_number: 'IMG-1', requested_at: AT, name: 'Main', modality: 'XRAY', side: 'LEFT', performed_at: AT, validated_at: AT, validator: 'Dr Zinsou', validator_id: uuid(5),
      corrected: false, correction_reason: null, technique: null, findings: 'Trait de fracture', conclusion: 'Fracture', critical: true, files: 2,
    }],
    stays: [{
      id: uuid(35), number: 'HOS-1', admitted_at: AT, discharged_at: AT, service: 'Médecine', reason: 'Paludisme grave', doctor: 'Dr Mensah', doctor_id: uuid(2),
      discharge: { type: 'DECEASED', destination: null, died_at: AT, final_diagnosis: 'Choc', summary: null, follow_up: null, signed_at: AT, addenda: [] },
    }],
    surgeries: [{
      id: uuid(36), number: 'BLO-1', started_at: AT, ended_at: AT, name: 'Appendicectomie', indication: 'Douleur', aborted_reason: null, surgeon: 'Dr Adjovi', surgeon_id: uuid(6), addenda: [],
      report: { performed: 'Appendicectomie', findings: null, technique: 'McBurney', complications: 'Saignement', specimens: null, orders: null, signed_at: AT },
    }],
  },
  events: [
    { kind: 'CONSULTATION', status: 'DRAFT', occurred_at: AT, ref_id: uuid(40), ref_number: 'CS-BROUILLON', author_name: null, details: { reason: null, follow_up_date: null, abandon_reason: null, addenda: null, diagnoses: [] } },
    {
      kind: 'VITALS', status: 'ACTIVE', occurred_at: AT, ref_id: uuid(41), ref_number: null, author_name: null,
      details: { temperature: 39.2, heart_rate: 98, respiratory_rate: null, systolic_bp: 150, diastolic_bp: 95, oxygen_saturation: null, weight: null, height: null, notes: null },
    },
    {
      kind: 'PREGNANCY', status: 'ONGOING', occurred_at: AT, ref_id: uuid(43), ref_number: 'GRO-1', author_name: 'Rita',
      details: { lmp_date: null, expected_due_date: '2027-03-08', due_date_is_estimated: false, gravida: 3, parity: 2, risk_level: 'HIGH', risk_factors: 'Pré-éclampsie', notes: null },
    },
    LAB_WAITING,
    {
      kind: 'EMERGENCY', status: 'IN_CARE', occurred_at: AT, ref_id: uuid(42), ref_number: 'URG-1', author_name: null,
      details: { reason: 'Malaise', triage_level: 2, outcome: null, outcome_at: null, outcome_notes: null, destination: null, cancel_reason: null, triage: null, pending_cares: [
        { care_type: 'INFUSION', label: 'Perfusion', dose: null, route: null, instructions: null }, { care_type: 'DRESSING', label: 'Suture', dose: null, route: null, instructions: null },
      ] },
    },
  ],
})

let next = 0
const bundle = (source: ExportSource) => {
  next = 500
  return buildBundle(source, () => uuid(next++))
}
const all = (b: FhirBundle, type: string) => b.entry.map((e) => e.resource).filter((r) => r.resourceType === type)
interface FhirSection { title: string; code: { coding?: { code: string }[] }; text: { div: string }; entry?: { reference: string }[]; emptyReason?: { coding: { code: string }[] } }
const sectionOf = (b: FhirBundle, loinc: string) =>
  (b.entry[0].resource.section as FhirSection[]).find((s) => s.code.coding?.[0].code === loinc)

describe('contenu de l’export', () => {
  const textOf = (source: ExportSource, key: string) => JSON.stringify(buildSections(source).find((s) => s.key === key))

  it('distingue « aucune », « non renseigné » et « non lisible »', () => {
    expect(textOf(make(), 'allergies')).toContain('non renseignées')
    const none = make({ summary: { ...NONE, none: { no_known_allergies_at: AT } } })
    expect(textOf(none, 'allergies')).toContain('Aucune allergie connue, dit le 20/12/2026')
    expect(textOf(make({ can: () => false }), 'lab')).toContain('Non lisible par l’auteur de cet export')
    expect(textOf(make(), 'lab')).toContain('Rien d’enregistré')
  })

  it('ne sort pas une consultation non signée, mais dit qu’elle existe', () => {
    expect(textOf(FULL, 'timeline')).not.toContain('CS-BROUILLON')
    expect(limits(FULL).join()).toContain('1 consultation(s) non signée(s)')
  })

  it('ne présente jamais un résultat sans norme comme normal', () => {
    expect(textOf(FULL, 'lab')).toContain('sans norme pour ce patient')
  })

  it('montre les soins du séjour et des urgences dans les traitements en cours', () => {
    const text = textOf(FULL, 'treatments')
    expect(text).toContain('Nicardipine · Médicament · 10 mg · intraveineuse · toutes les 8 heures')
    expect(text).toContain('Perfusion')
  })

  it('reprend les soins prescrits en consultation : à faire dans les traitements, tous dans la consultation', () => {
    const now = textOf(FULL, 'treatments')
    expect(now).toContain('Ceftriaxone, dose : 1 g, Intraveineuse · Médicament · 6 fois, toutes les 12 heures · 2 séance(s) faite(s) sur 6 · prescrit le 20/12/2026, Dr Mensah')
    expect(now).toContain('Pansement')
    expect(now).not.toContain('Vitamine K')
    expect(now).not.toContain('Quinine')
    const consultation = textOf(FULL, 'consultations')
    expect(consultation).toContain('Histoire de la maladie : Début il y a trois jours')
    expect(consultation).toContain('Vitamine K')
    expect(consultation).toContain('arrêté le 20/12/2026 : Vertiges')
  })

  it('dit une grossesse en cours et son risque, ou qu’on n’a pas pu le lire', () => {
    expect(textOf(FULL, 'pregnancy')).toContain('Grossesse en cours. Grossesse à risque : Pré-éclampsie')
    expect(textOf(make({ can: () => false }), 'pregnancy')).toContain('à demander à la patiente')
    expect(textOf(make({ can: () => false, patient: { ...PATIENT, gender: 'M' } }), 'pregnancy')).toBeUndefined()
  })

  it('ne prend pas un résultat en attente ou annulé pour une absence d’examen', () => {
    const source = make({ events: [LAB_WAITING] })
    expect(textOf(source, 'lab')).toContain('Résultat précédent ANNULÉ, ne plus en tenir compte : Ionogramme')
    expect(textOf(source, 'lab')).toContain('pas encore validé : VS')
    expect(limits(source).join()).toContain('2 examen(s) sans résultat validé')
    expect(sectionOf(bundle(source), '30954-2')?.emptyReason?.coding[0].code).toBe('unavailable')
  })

  it.each(['consultation.view', 'hospitalization.view_record', 'emergency.view_record'])('sans %s, ne dit pas « aucun traitement »', (missing) => {
    const source = make({ summary: { ...NONE, none: { no_current_treatments_at: AT } }, can: (p: string) => p !== missing })
    expect(textOf(source, 'treatments')).toContain('non lisibles par l’auteur')
    expect(sectionOf(bundle(source), '10160-0')?.emptyReason?.coding[0].code).toBe('withheld')
  })

  it('dit la fin d’un traitement du séjour, et les établissements non couverts', () => {
    expect(textOf(FULL, 'treatments')).toContain('jusqu’au 25/12/2026 10:00')
    expect(limits(make({ data: { ...EMPTY_DATA, access: { ...ACCESS, 'lab.view': 'SOME' } } })).join()).toContain('une partie seulement des établissements : Laboratoire')
  })

  it('n’écrit dans le PDF que des signes présents dans la police', () => {
    const table = fontCharacters('node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf')
    const missing: string[] = []
    for (let code = 0x20; code <= 0xffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue
      for (const c of printable(String.fromCharCode(code))) if (c !== '\n' && !table.has(c.codePointAt(0)!)) missing.push(code.toString(16))
    }
    expect(missing).toEqual([])
    expect(printable('TA ↑, K+ ↓ ≈ 3, Ọládélé Ṣadé, Ɖantɔkpa, 漢')).toBe('TA (hausse), K+ (baisse) ~ 3, Ọládélé Ṣadé, Ɖantɔkpa, [?]')
  })

  it('le PDF remplace les signes absents de la police', () => {
    const text = JSON.stringify(pdfDefinition(make({ patient: { ...PATIENT, address: 'Ɖantɔkpa ≥ 2' } }), { reason: 'TRANSFER', recipient: 'CNHU' }))
    expect(text).toContain('Ɖantɔkpa >= 2')
    expect(text).toContain('Transfert vers un autre établissement')
  })
})

describe('fichier d’échange FHIR', () => {
  const b = bundle(FULL)

  it('chaque référence mène à une fiche du fichier, chaque fiche est atteinte', () => {
    const urls = new Set(b.entry.map((e) => e.fullUrl))
    const references = new Set([...JSON.stringify(b.entry).matchAll(/"reference":"([^"]+)"/g)].map((m) => m[1]))
    expect([...references].filter((r) => !urls.has(r))).toEqual([])
    expect([...urls].slice(1).filter((u) => !references.has(u))).toEqual([])
    expect(b.entry[0].resource.resourceType).toBe('Composition')
  })

  it('ne contient ni null, ni texte vide, ni liste vide', () => {
    expect(JSON.stringify(b)).not.toMatch(/:null|:""|:\[\]|\[null/)
  })

  it('code les allergies, et n’envoie pas une allergie écartée comme une fiche', () => {
    expect(all(b, 'AllergyIntolerance')).toMatchObject([{ code: { coding: [{ system: 'http://www.whocc.no/atc', code: 'J01C' }], text: 'Pénicilline' }, criticality: 'high' }])
    expect(sectionOf(b, '48765-2')?.text.div).toContain('Arachide')
  })

  it('code les résultats : unité internationale si elle est connue, pas d’interprétation sans norme', () => {
    const find = (id: number) => b.entry.find((e) => e.fullUrl.endsWith(uuid(id)))?.resource as FhirResource
    expect(find(31)).toMatchObject({ status: 'corrected', valueQuantity: { value: 9.4, code: 'g/dL' }, interpretation: [{ coding: [{ code: 'L' }] }] })
    expect(find(32).interpretation).toBeUndefined()
    expect(find(32).valueQuantity).toEqual({ value: 12, unit: 'unité locale' })
  })

  it('un mode de vie passé, une gravité sans réaction, un diagnostic corrigé gardent leur précision', () => {
    const find = (id: number) => b.entry.find((e) => e.fullUrl.endsWith(uuid(id)))?.resource as FhirResource
    expect(find(16)).toMatchObject({ valueString: 'Tabac (passé)', effectivePeriod: { start: '1990', end: AT } })
    expect(find(21).note).toEqual([{ text: 'Avenant du 20/12/2026 10:00 : Typhoïde' }])
    const allergy = { id: uuid(10), substance: 'Iode', category: 'OTHER', atc_code: null, reaction: null, severity: 'MODERATE', status: 'ACTIVE', ...recorded }
    expect(all(bundle(make({ summary: { ...NONE, allergies: [allergy] } })), 'AllergyIntolerance')).toMatchObject([{ note: [{ text: 'Gravité : modérée' }] }])
  })

  it('ne donne en médicaments que des médicaments à prendre encore', () => {
    const labels = all(b, 'MedicationRequest').map((m) => (m.medicationCodeableConcept as { text: string }).text)
    expect(labels).toEqual(expect.arrayContaining(['Nicardipine', 'Perfusion', 'Ceftriaxone']))
    for (const absent of ['Suture', 'Pansement', 'Vitamine K', 'Quinine']) expect(labels).not.toContain(absent)
  })

  it('un soin que le patient ne vient plus recevoir n’est pas donné comme en cours', () => {
    const source = make({ data: { ...FULL.data, generated_at: '2027-06-20T09:00:00+00:00' } })
    expect(JSON.stringify(buildSections(source).find((s) => s.key === 'treatments'))).toContain('Ceftriaxone : dernière séance le 20/12/2026, soin sans doute interrompu')
    const status = (label: string, x: FhirBundle) => all(x, 'MedicationRequest').find((m) => (m.medicationCodeableConcept as { text: string }).text === label)?.status
    expect([status('Ceftriaxone', bundle(source)), status('Ceftriaxone', b)]).toEqual(['unknown', 'active'])
  })

  it('« aucun traitement » reste dit quand seul un pansement est en cours', () => {
    const consultations = [{ ...FULL.data.consultations[0], cares: [sheetCare(27, 'Pansement', { care_type: 'DRESSING' })] }]
    const x = bundle(make({ summary: { ...NONE, none: { no_current_treatments_at: AT } }, data: { ...EMPTY_DATA, consultations } }))
    expect(sectionOf(x, '10160-0')?.emptyReason?.coding[0].code).toBe('nilknown')
  })

  it('donne la grossesse en cours, son terme, et le groupe sanguin déclaré', () => {
    expect(sectionOf(b, '10162-6')?.entry).toHaveLength(2)
    expect(all(b, 'Observation')).toContainEqual(expect.objectContaining({ valueDateTime: '2027-03-08' }))
    expect(all(b, 'Observation')).toContainEqual(expect.objectContaining({ status: 'preliminary', valueString: 'O+' }))
  })

  it('n’affirme pas une date de naissance estimée, et dit le décès', () => {
    expect(all(b, 'Patient')[0]).toMatchObject({ birthDate: '1956', deceasedDateTime: AT })
  })

  it('dit pourquoi une rubrique obligatoire est vide', () => {
    const reason = (source: ExportSource, code: string) => sectionOf(bundle(source), code)?.emptyReason?.coding[0].code
    expect(reason(make(), '48765-2')).toBe('unavailable')
    expect(reason(make({ summary: { ...NONE, none: { no_current_treatments_at: AT } } }), '10160-0')).toBe('nilknown')
    expect(reason(make({ can: () => false }), '30954-2')).toBe('withheld')
    const none = bundle(make({ summary: { ...NONE, none: { no_known_allergies_at: AT } } }))
    expect(all(none, 'AllergyIntolerance')).toMatchObject([{ code: { coding: [{ code: '716186003' }] } }])
  })

  it('protège le texte lisible', () => {
    expect(narrative([{ kind: 'text', text: 'a <b> & "c"\nd\u0002' }]).div).toContain('a &lt;b&gt; &amp; &quot;c&quot;<br/>d ')
  })
})

describe('lecture de tout le dossier', () => {
  const event = (n: number) => ({ kind: 'NURSING_NOTE', status: null, occurred_at: new Date(Date.UTC(2026, 0, 1) - Math.floor(n / 2) * 60_000).toISOString(), ref_id: 'a', ref_number: null, author_name: 'Estelle', details: { topic: null, content: `note ${n}`, important: false } }) as TimelineEvent

  beforeEach(() => {
    vi.mocked(patientService.getPatient).mockResolvedValue({ patient: PATIENT, contact: null } as never)
    rpc.mockResolvedValue({ data: { ...EMPTY_DATA, access: { 'lab.view': 'ALL' } }, error: null })
  })
  async function read() {
    const original = await vi.importActual<typeof import('./services/exportService')>('./services/exportService')
    return original.getExportSource(PATIENT.id)
  }

  it('va au-delà de 1000 événements, et garde deux notes de la même minute', async () => {
    const events = Array.from({ length: 2300 }, (_, n) => event(n))
    vi.mocked(timelineService.getTimeline).mockImplementation(async (_id, _kinds, limit, before) => events.filter((e) => !before || e.occurred_at <= before).slice(0, limit))
    const source = await read()
    expect(source.events).toHaveLength(2300)
    expect([source.can('lab.view'), source.can('imaging.view')]).toEqual([true, false])
  })

  it('refuse plutôt que de couper en silence', async () => {
    vi.mocked(timelineService.getTimeline).mockResolvedValue(Array.from({ length: 1000 }, () => event(0)))
    await expect(read()).rejects.toThrow('trop chargé')
  })
})

describe('page d’export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(patientService.getPatient).mockResolvedValue({ patient: PATIENT, contact: null } as never)
    service.listExports.mockResolvedValue([])
    service.getExportSource.mockResolvedValue(FULL)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
  })
  function open(permissions: string[]) {
    auth.onSessionChange.mockImplementation((callback) => {
      queueMicrotask(() => callback({ user: { id: 'u1' } } as never))
      return () => {}
    })
    auth.loadUserContext.mockResolvedValue({
      userId: 'u1', displayName: 'Dr Mensah', roleLabels: ['Médecin généraliste'], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie', permissions,
    })
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/patients/${PATIENT.id}/exporter`] })} />)
  }
  const RIGHTS = ['patient.view', 'patient.view_medical', 'patient.export_medical', 'consultation.view']

  async function send() {
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /Fichier d’échange/ }))
    await user.selectOptions(screen.getByLabelText('Motif'), 'TRANSFER')
    await user.type(screen.getByLabelText('Destinataire'), 'CNHU')
    await user.click(screen.getByRole('button', { name: 'Exporter' }))
  }

  it('laisse la trace, puis remet le fichier', async () => {
    open(RIGHTS)
    await send()
    expect(await screen.findByRole('status')).toHaveTextContent(/dossier-PAT-2026-000005-.*\.fhir\.json/)
    expect(service.recordExport).toHaveBeenCalledWith(PATIENT.id, 'FHIR', 'TRANSFER', 'CNHU')
    expect(URL.createObjectURL).toHaveBeenCalledOnce()
    expect(screen.getByText(/Votre profil ne permet pas de lire : Laboratoire, Radiologie/)).toBeInTheDocument()
  })

  it('sans trace, pas de fichier', async () => {
    service.recordExport.mockRejectedValue(new Error('Connexion perdue.'))
    open(RIGHTS)
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent('Connexion perdue.')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('est fermée sans le droit d’exporter', async () => {
    open(['patient.view', 'patient.view_medical'])
    await waitFor(() => expect(screen.getByText(/l'export des dossiers médicaux/)).toBeInTheDocument())
  })
})
