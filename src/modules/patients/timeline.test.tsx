import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import { byDay, describeEvent, documentOf, prescribedText, missingGroups, TIMELINE_GROUPS } from './components/timelineDisplay'
import { eventKey } from './hooks/useTimeline'
import { listPatientCares } from '@/modules/consultations/services/careSheetService'
import * as medicalService from './services/medicalService'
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
vi.mock('./services/medicalService', () => ({ getMedicalSummary: vi.fn() }))
vi.mock('./services/timelineService', () => ({ getTimeline: vi.fn() }))
vi.mock('@/modules/consultations/services/careSheetService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/consultations/services/careSheetService')>()), listPatientCares: vi.fn(),
}))

const auth = vi.mocked(authService)
const timeline = vi.mocked(timelineService)

const HERE = '/patients/p1?onglet=chronologie'
const base = { ref_id: 'r1', ref_number: 'N-1', author_name: 'Dr Mensah', occurred_at: '2026-12-20T09:00:00Z' }
const CONSULTATION: TimelineEvent = {
  ...base, kind: 'CONSULTATION', status: 'SIGNED',
  details: {
    reason: 'Fièvre', follow_up_date: null, abandon_reason: null, addenda: null,
    diagnoses: [{ label: 'Paludisme', code: 'B54', type: 'PRIMARY' }, { label: 'Anémie', code: null, type: 'SECONDARY' }],
  },
}
const LAB: Extract<TimelineEvent, { kind: 'LAB' }> = {
  ...base, kind: 'LAB', status: 'PARTIAL',
  details: {
    external_prescriber: null, clinical_info: null, cancel_reason: null,
    tests: [{ name: 'NFS', status: 'VALIDATED', validated_at: '2026-12-20T11:00:00Z', version: 1, correction_reason: null },
      { name: 'VS', status: 'COLLECTED', validated_at: null, version: 1, correction_reason: null }],
    results: [
      { name: 'Hémoglobine', value_numeric: 4.1, value_text: null, unit: 'g/dL', flag: 'CRITICAL_LOW' },
      { name: 'Plaquettes', value_numeric: 120, value_text: null, unit: '10³/µL', flag: 'LOW' },
    ],
  },
}
const SURGERY: Extract<TimelineEvent, { kind: 'SURGERY' }> = {
  ...base, kind: 'SURGERY', status: 'CANCELLED',
  details: {
    procedure: 'Appendicectomie', indication: 'Douleur', started_at: null, planned_at: null, destination: null, aborted_reason: null,
    cancel_reason: 'Douleur disparue', report_signed: false, procedure_performed: null, complications: null, addenda: null,
  },
}

describe('un événement dit en français', () => {
  it('donne le diagnostic principal, puis les associés', () => {
    expect(describeEvent(CONSULTATION, HERE).lines).toEqual(['Motif : Fièvre', 'Diagnostic : Paludisme (B54)', 'Diagnostics associés : Anémie'])
  })

  it('montre le motif d’une consultation abandonnée', () => {
    const text = describeEvent({ ...CONSULTATION, status: 'ABANDONED', details: { ...CONSULTATION.details, abandon_reason: 'Patient parti' } } as TimelineEvent, HERE)
    expect(text.badge).toBe('Abandonnée')
    expect(text.lines[0]).toBe('Motif de l’abandon : Patient parti')
  })

  it('sépare les valeurs critiques des autres valeurs hors des normes', () => {
    const text = describeEvent(LAB, HERE)
    expect(text.alert).toBe('Valeur critique : Hémoglobine 4,1 g/dL (critique bas)')
    expect(text.lines).toContain('Hors des normes : Plaquettes 120 10³/µL (bas)')
    expect(text.lines.join()).not.toContain('dans les normes')
  })

  it('ne dit pas « rien d’anormal » tant que rien n’est validé', () => {
    const waiting = { ...LAB, details: { ...LAB.details, results: [], tests: [LAB.details.tests[1]] } }
    expect(describeEvent(waiting, HERE).lines).toEqual(['VS'])
  })

  it('ne confond pas « sans norme » et « normal »', () => {
    const only = (flag: string | null) => ({
      ...LAB, details: { ...LAB.details, tests: [LAB.details.tests[0]], results: flag === 'NORMAL' ? [] : [{ name: 'Bêta-hCG', value_numeric: null, value_text: 'Positif', unit: null, flag }] },
    })
    expect(describeEvent(only(null), HERE).lines).toEqual(['NFS', 'Sans norme pour ce patient, à interpréter : Bêta-hCG Positif'])
    expect(describeEvent(only('NORMAL'), HERE).lines).toContain('Tous les résultats validés sont dans les normes')
  })

  it('dit qu’un résultat déjà lu est en cours de correction', () => {
    const redo = { ...LAB, details: { ...LAB.details, results: [], tests: [{ ...LAB.details.tests[0], status: 'ENTERED', version: 2 }] } }
    expect(describeEvent(redo, HERE).lines.join()).toContain('ne plus en tenir compte')
  })

  it('signale un compte rendu de radiologie annulé', () => {
    const exam = { name: 'Thorax', side: null, status: 'PENDING', version: 2, validated_at: null, conclusion: null, critical: false, files: 0 }
    const imaging: TimelineEvent = {
      ...base, kind: 'IMAGING', status: 'REQUESTED', details: { external_prescriber: null, clinical_info: null, cancel_reason: null, exams: [exam] },
    }
    expect(describeEvent(imaging, HERE).alert).toBe('Compte rendu précédent ANNULÉ : Thorax')
  })

  it('met en rouge un décès en maternité', () => {
    const delivery: TimelineEvent = {
      ...base, kind: 'DELIVERY', status: 'CLOSED',
      details: {
        blood_loss_ml: 1500, perineum: null, placenta_complete: false, notes: null, mode: 'VAGINAL', gestational_age_weeks: 39, complications: null, cancel_type: null, cancel_reason: null, destination: 'DECEASED',
        discharged_at: '2026-12-21T09:00:00Z', addenda: null,
        newborns: [{ sex: 'F', outcome: 'LIVE_BIRTH', weight_g: 3000, discharge_outcome: 'DECEASED', discharge_at: '2026-12-21T10:00:00Z' }],
      },
    }
    expect(describeEvent(delivery, HERE).lines).toContain('saignement 1500 ml · placenta incomplet')
    expect(describeEvent(delivery, HERE).alert).toBe('Décès de la mère le 21/12/2026 10:00\nDécès du nouveau-né le 21/12/2026 11:00')
  })

  it('signale une grossesse en cours et son risque', () => {
    const pregnancy: TimelineEvent = {
      ...base, kind: 'PREGNANCY', status: 'ONGOING',
      details: {
        lmp_date: '2026-06-01', expected_due_date: '2027-03-08', due_date_is_estimated: false, gravida: 3, parity: 2, risk_level: 'HIGH',
        risk_factors: 'Pré-éclampsie antérieure', notes: null,
      },
    }
    const text = describeEvent(pregnancy, HERE)
    expect(text.alert).toBe('Grossesse en cours. Grossesse à risque : Pré-éclampsie antérieure')
    expect(text.lines).toEqual(['dernières règles le 01/06/2026 · terme prévu le 08/03/2027 · 3e grossesse · 2 accouchements avant'])
    expect(describeEvent({ ...pregnancy, status: 'DELIVERED' }, HERE).alert).toBeUndefined()
  })

  it('donne la mesure et la raison d’un soin non fait', () => {
    const care: TimelineEvent = {
      ...base, kind: 'CARE', status: 'HOSPITALIZATION',
      details: { items: [{ label: 'Glycémie', dose: null, done: 1, not_done: 1, remarks: [
        { at: '2026-12-20T07:00:00Z', result: '0,45 g/L', not_done_reason: null, note: null, products: null },
        { at: '2026-12-20T11:00:00Z', result: null, not_done_reason: 'Refus', note: null, products: null },
      ] }] },
    }
    expect(describeEvent(care, HERE).lines).toEqual(['Glycémie : fait 1 fois, non fait 1 fois ; 08:00 : 0,45 g/L ; 12:00 : non fait, Refus'])
    expect(describeEvent({ ...care, status: 'CONSULTATION' }, HERE)).toMatchObject({ title: 'Soins prescrits en consultation', to: `/consultations/${care.ref_id}` })
  })

  it('nomme le produit donné quand il n’est pas celui de la prescription', () => {
    const care: TimelineEvent = {
      ...base, kind: 'CARE', status: 'CONSULTATION',
      details: { items: [{ label: 'Pansement', dose: null, done: 1, not_done: 0, remarks: [{ at: '2026-12-20T07:00:00Z', result: null, not_done_reason: null, note: null, products: 'Lidocaïne : 1 flacon' }] }] },
    }
    expect(describeEvent(care, HERE).lines).toEqual(['Pansement : fait 1 fois ; 08:00 : produit donné : Lidocaïne : 1 flacon'])
  })

  it('nomme la partie des soins qui ne se lit pas', () => {
    const all = TIMELINE_GROUPS.flatMap((g) => g.anyOf)
    expect(missingGroups((p) => all.includes(p))).toEqual([])
    expect(missingGroups((p) => p !== 'hospitalization.view_record')).toEqual(['Hospitalisation', 'Soins d’hospitalisation'])
  })

  it('garde deux transmissions de la même minute', () => {
    const note = (content: string): TimelineEvent => ({ ...base, kind: 'NURSING_NOTE', status: null, details: { topic: null, content, important: false } })
    expect(eventKey(note('Refuse de manger'))).not.toBe(eventKey(note('Famille prévenue')))
  })

  it('montre l’avenant d’une consultation signée', () => {
    const e = { ...CONSULTATION, details: { ...CONSULTATION.details, addenda: [{ at: '2026-12-21T09:00:00Z', content: 'Diagnostic : typhoïde' }] } } as TimelineEvent
    expect(describeEvent(e, HERE).lines).toContain('Avenant du 21/12/2026 10:00 : Diagnostic : typhoïde')
  })

  it('garde une intervention annulée, avec son motif', () => {
    const text = describeEvent(SURGERY, HERE)
    expect(text.badge).toBe('Annulée')
    expect(text.lines).toContain('Annulée : Douleur disparue')
  })

  it('écrit une ligne d’ordonnance', () => {
    const item = { label: 'Amoxicilline 500 mg', dosage: '1 gélule', frequency: '3 fois par jour', route: null, duration: '7 jours', quantity: null, instructions: null }
    expect(prescribedText(item)).toBe('Amoxicilline 500 mg : 1 gélule, 3 fois par jour, durée : 7 jours')
  })

  it('regroupe par jour, à l’heure du Bénin', () => {
    const late = { ...CONSULTATION, occurred_at: '2026-12-19T23:30:00Z' }
    expect(byDay([CONSULTATION, late, { ...late, occurred_at: '2026-12-19T10:00:00Z' }]).map((d) => [d.day, d.events.length]))
      .toEqual([['20/12/2026', 2], ['19/12/2026', 1]])
  })
})

describe('documents', () => {
  it('ne liste que ce qui est signé ou validé', () => {
    expect(documentOf(SURGERY, HERE)).toBeNull()
    expect(documentOf({ ...LAB, details: { ...LAB.details, tests: [LAB.details.tests[1]] } }, HERE)).toBeNull()
    expect(documentOf(LAB, HERE)).toMatchObject({ title: 'Résultats de laboratoire, partiels', at: '2026-12-20T11:00:00Z', detail: 'NFS' })
    expect(documentOf({ ...SURGERY, details: { ...SURGERY.details, report_signed: true } }, HERE)?.to).toBe('/bloc/r1')
  })
})

describe('onglet Chronologie', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    auth.onSessionChange.mockImplementation((callback) => {
      queueMicrotask(() => callback({ user: { id: 'u1' } } as never))
      return () => {}
    })
    auth.loadUserContext.mockResolvedValue({
      userId: 'u1', displayName: 'Estelle', roleLabels: ['Infirmier'], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie',
      permissions: ['patient.view', 'patient.view_medical', 'consultation.view', 'vitals.view', 'hospitalization.view_record', 'emergency.view_record'],
    })
    vi.mocked(patientService).getPatient.mockResolvedValue({
      patient: {
        id: 'p1', patient_number: 'PAT-1', last_name: 'HOUNKPÈ', first_name: 'Aïcha', middle_name: null, gender: 'F', birth_date: '1990-04-12',
        birth_date_is_estimated: false, status: 'ACTIVE', created_at: '2026-12-13T07:00:00Z',
      } as never,
      contact: null,
    })
    vi.mocked(medicalService).getMedicalSummary.mockResolvedValue({ allergies: [], history: [], treatments: [], none: null, mentions: [] })
    timeline.getTimeline.mockResolvedValue([CONSULTATION])
  })
  const open = (tab: string) => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/patients/p1?onglet=${tab}`] })} />)

  it('montre les événements, filtre, et dit ce que le profil ne peut pas lire', async () => {
    open('chronologie')
    expect(await screen.findByText('Diagnostic : Paludisme (B54)')).toBeInTheDocument()
    expect(screen.getByText(/Votre profil ne permet pas de lire ici : laboratoire, radiologie, bloc opératoire, maternité, produits donnés\./)).toBeInTheDocument()
    const filters = within(screen.getByRole('group', { name: 'Montrer seulement' }))
    expect(filters.queryByRole('button', { name: 'Laboratoire' })).not.toBeInTheDocument()
    await userEvent.click(filters.getByRole('button', { name: 'Urgences' }))
    await waitFor(() => expect(timeline.getTimeline).toHaveBeenLastCalledWith('p1', ['EMERGENCY'], 100, undefined))
  })

  it('propose la suite quand il en reste', async () => {
    const all = Array.from({ length: 150 }, (_, i) => ({ ...CONSULTATION, ref_id: `r${i}`, occurred_at: new Date(Date.UTC(2026, 11, 20) - Math.floor(i / 2) * 60_000).toISOString() }))
    timeline.getTimeline.mockImplementation(async (_id, _kinds, limit, before) => all.filter((e) => !before || e.occurred_at <= before).slice(0, limit))
    open('chronologie')
    await userEvent.click(await screen.findByRole('button', { name: 'Voir plus ancien' }))
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Consultation' })).toHaveLength(150))
    expect(screen.queryByRole('button', { name: 'Voir plus ancien' })).not.toBeInTheDocument()
  })

  it('liste les documents à imprimer', async () => {
    timeline.getTimeline.mockResolvedValue([LAB, SURGERY])
    open('documents')
    expect(await screen.findByRole('link', { name: 'Résultats de laboratoire, partiels' })).toHaveAttribute('href', expect.stringContaining('/compte-rendu'))
    expect(screen.queryByText('Compte rendu opératoire')).not.toBeInTheDocument()
  })

  it('montre la feuille de soins dans les traitements, ou dit que le profil ne la lit pas', async () => {
    vi.mocked(listPatientCares).mockResolvedValue([])
    const permissions = ['patient.view', 'patient.view_medical', 'consultation.view']
    const context = await auth.loadUserContext('u1')
    auth.loadUserContext.mockResolvedValue({ ...context!, permissions })
    const view = open('traitements')
    expect(await screen.findByRole('heading', { name: 'Feuille de soins' })).toBeInTheDocument()
    view.unmount()
    auth.loadUserContext.mockResolvedValue({ ...context!, permissions: permissions.slice(0, 2) })
    open('traitements')
    expect(await screen.findByText(/les ordonnances et les soins prescrits en consultation/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Feuille de soins' })).not.toBeInTheDocument()
  })
})
