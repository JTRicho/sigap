import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { billingLabel, formatGestationalAge, gestationalAgeDays, passageParams, parseOptionalDecimal } from './components/maternityDisplay'
import { emptyBaby, toNewbornPayload } from './components/newbornForm'
import * as maternityService from './services/maternityService'
import type { Delivery, DeliveryDetail, NewbornWithRecord, Pregnancy, PregnancyDetail } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/maternityService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/maternityService')>()
  return {
    ...original,
    getBoard: vi.fn(), getPatientMaternity: vi.fn(), getPregnancy: vi.fn(), getDelivery: vi.fn(), getOngoingPregnancy: vi.fn(), getPregnancyElsewhere: vi.fn(),
    listRooms: vi.fn(), listStaff: vi.fn(), listCaesareans: vi.fn(), registerPregnancy: vi.fn(), updatePregnancy: vi.fn(),
    recordScreening: vi.fn(), closePregnancy: vi.fn(), recordVisit: vi.fn(), completeTicket: vi.fn(), admitForDelivery: vi.fn(),
    updateLabor: vi.fn(), cancelAdmission: vi.fn(), recordDelivery: vi.fn(), dischargeDelivery: vi.fn(), addAddendum: vi.fn(), correctDeliveryMode: vi.fn(), correctDeath: vi.fn(),
    getDeliveryBilling: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(maternityService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const SAGE_FEMME: UserContext = {
  ...BASE_USER, userId: 'u-sf', displayName: 'Rita Sage-femme',
  permissions: ['patient.view', 'maternity.view', 'maternity.follow_pregnancy', 'maternity.record_delivery', 'queue.view'],
}
const MEDECIN: UserContext = { ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'maternity.view'] }
const AIDE_SOIGNANT: UserContext = { ...BASE_USER, userId: 'u-as', displayName: 'Aide-soignant', permissions: ['patient.view'] }

const VERSION = '2026-12-13T09:00:00.123456+00:00'

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000003', last_name: 'AGOSSOU',
  first_name: 'Rachidatou', middle_name: null, gender: 'F', birth_date: '1998-09-30', birth_date_is_estimated: false,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '', created_by: null,
  updated_at: '', updated_by: null,
} as Patient
const PATIENT_REF = { id: 'p1', last_name: 'AGOSSOU', first_name: 'Rachidatou', patient_number: 'PAT-2026-000003', gender: 'F', status: 'ACTIVE' }

const PREGNANCY = {
  id: 'g1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', pregnancy_number: 'GRO-2026-000001',
  lmp_date: '2026-05-17', expected_due_date: '2027-02-21', due_date_is_estimated: false, gravida: 2, parity: 1,
  risk_level: 'LOW', risk_factors: null, notes: null, prior_visits_elsewhere: 0, hiv_status: null, hiv_tested_on: null,
  hbsag_status: null, hbsag_tested_on: null, syphilis_status: null, syphilis_tested_on: null, referent_id: 'u-sf',
  opened_at_admission: false, status: 'ONGOING', end_type: null, end_reason: null, ended_at: null, ended_by: null,
  registered_by: 'u-sf', created_at: '2026-12-13T08:00:00Z', created_by: null, updated_at: VERSION, updated_by: null,
} as Pregnancy

function pregnancyDetail(over: Partial<Pregnancy> = {}, rest: Partial<PregnancyDetail> = {}): PregnancyDetail {
  return {
    pregnancy: { ...PREGNANCY, ...over }, patient: PATIENT_REF, referentName: 'Rita Sage-femme', endedByName: null,
    visits: [], deliveries: [], addenda: [], ...rest,
  }
}

const DELIVERY = {
  id: 'd1', organization_id: 'o1', facility_id: 'f1', pregnancy_id: 'g1', patient_id: 'p1', delivery_number: 'ACC-2026-000001',
  delivery_room_id: 'r1', status: 'IN_LABOR', admitted_at: '2026-12-13T08:00:00Z', admitted_by: 'u-sf', admission_notes: null,
  labor_started_at: null, delivered_at: null, place_of_birth: null, gestational_age_weeks: null, delivery_mode: null,
  surgery_id: null, blood_loss_ml: null, perineum: null, oxytocin_given: null, placenta_complete: null, complications: null,
  delivery_notes: null, delivered_by: null, recorded_at: null, discharged_at: null, discharge_destination: null,
  discharge_notes: null, discharged_by: null, cancel_type: null, cancel_reason: null, cancelled_at: null, cancelled_by: null,
  death_corrected_at: null, death_corrected_by: null, death_correction_reason: null, created_at: '', created_by: null, updated_at: VERSION, updated_by: null,
} as Delivery

function baby(over: Partial<NewbornWithRecord> = {}): NewbornWithRecord {
  return {
    id: 'n1', organization_id: 'o1', facility_id: 'f1', delivery_id: 'd1', patient_id: 'p9', birth_order: 1,
    born_at: '2026-12-13T10:00:00Z', sex: 'F', outcome: 'LIVE_BIRTH', stillbirth_type: null, presentation: 'CEPHALIC',
    birth_weight_g: 3100, length_cm: null, head_circumference_cm: null, apgar_1: 8, apgar_5: 9, apgar_10: null,
    resuscitation: false, notes: null, death_corrected_at: null, death_corrected_by: null, death_correction_reason: null, discharge_outcome: null, discharge_at: null, created_at: '', created_by: null,
    updated_at: '', updated_by: null, record: { id: 'p9', patient_number: 'PAT-2026-000009', last_name: 'AGOSSOU', first_name: 'Bébé de Rachidatou' },
    ...over,
  }
}

function deliveryDetail(over: Partial<Delivery> = {}, rest: Partial<DeliveryDetail> = {}): DeliveryDetail {
  return {
    delivery: { ...DELIVERY, ...over },
    pregnancy: { id: 'g1', pregnancy_number: 'GRO-2026-000001', status: 'ONGOING', lmp_date: null, expected_due_date: null,
                 gravida: 2, parity: 1, risk_level: 'LOW', risk_factors: null, hiv_status: 'POSITIVE', hbsag_status: null,
                 syphilis_status: 'NEGATIVE' },
    patient: PATIENT_REF, roomName: 'Salle de naissance 1', admittedByName: 'Rita Sage-femme', deliveredByName: null, deathCorrectedByName: null,
    newborns: [], addenda: [], ...rest,
  }
}

function loginAs(user: UserContext) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.listStaff.mockResolvedValue([{ user_id: 'u-sf', display_name: 'Rita Sage-femme' }])
  service.listRooms.mockResolvedValue([{ id: 'r1', name: 'Salle de naissance 1' }, { id: 'r2', name: 'Salle de naissance 2' }] as never)
  service.getBoard.mockResolvedValue({ inRoom: [], ongoing: [], recent: [] })
  service.getOngoingPregnancy.mockResolvedValue(null)
  service.getPregnancyElsewhere.mockResolvedValue(null)
  service.getPregnancy.mockResolvedValue(pregnancyDetail())
  service.getDelivery.mockResolvedValue(deliveryDetail())
  service.getPatientMaternity.mockResolvedValue({ pregnancies: [], deliveries: [], birth: null })
  service.listCaesareans.mockResolvedValue([])
  service.getDeliveryBilling.mockResolvedValue({ status: 'NOT_BILLED', invoice_number: null })
})

describe('aides d’affichage', () => {
  it('calcule le terme comme la base (d’après le terme prévu, sinon la DDR)', () => {
    expect(gestationalAgeDays('2026-05-17', null, '2026-12-13')).toBe(210)
    expect(gestationalAgeDays('2026-01-01', '2027-02-21', '2026-12-13')).toBe(210)
    expect(gestationalAgeDays(null, null, '2026-12-13')).toBeNull()
    expect(formatGestationalAge(210)).toBe('30 SA')
    expect(formatGestationalAge(213)).toBe('30 SA + 3 j')
    expect(formatGestationalAge(-3)).toBe('')
  })
  it('lit les décimales avec une virgule et garde les paramètres du passage', () => {
    expect(parseOptionalDecimal('68,5')).toBe(68.5)
    expect(parseOptionalDecimal('')).toBeNull()
    expect(parseOptionalDecimal('6x')).toBeNaN()
    expect(passageParams(new URLSearchParams('patient=p1&ticket=t1&venue=v1'))).toBe('?ticket=t1&venue=v1')
    expect(passageParams(new URLSearchParams('patient=p1'))).toBe('')
  })
  it('contrôle chaque enfant : Apgar exigé pour une naissance ici, pas pour un mort-né', () => {
    const b = { ...emptyBaby(), bornAt: '2026-12-13T10:00', sex: 'F', weight: '3100' }
    expect(toNewbornPayload(b, 1, true)).toBe('Enfant 1 : indiquez l’Apgar à 1 et 5 minutes.')
    expect(toNewbornPayload(b, 1, false)).toMatchObject({ born_at: '2026-12-13T10:00', birth_weight_g: 3100, apgar_1: undefined })
    expect(toNewbornPayload({ ...b, outcome: 'STILLBIRTH' }, 2, true)).toBe('Enfant 2 : précisez le type de mort-né.')
    expect(toNewbornPayload({ ...b, outcome: 'STILLBIRTH', stillbirthType: 'FRESH', apgar1: '3' }, 1, true))
      .toMatchObject({ outcome: 'STILLBIRTH', stillbirth_type: 'FRESH', apgar_1: undefined })
    expect(toNewbornPayload({ ...b, weight: '' }, 1, true)).toBe('Enfant 1 : indiquez le poids de naissance (en grammes).')
    expect(toNewbornPayload({ ...b, apgar1: '8', apgar5: '11' }, 1, true)).toBe('Enfant 1 : l’Apgar va de 0 à 10.')
  })
})

describe('alertes', () => {
  it('signale TA élevée, BCF anormaux, absence de MAF, hémorragie et prématurité', async () => {
    const { visitAlerts, deliveryAlerts } = await import('./components/maternityDisplay')
    expect(visitAlerts({ systolic_bp: 150, diastolic_bp: 95, fetal_heart_rate: 100, fetal_movements: false, urine_protein: '2+' }))
      .toEqual(['TA élevée avec protéinurie : pré-éclampsie probable', 'BCF anormaux (normal : 110 à 160)', 'Pas de mouvements actifs fœtaux'])
    expect(visitAlerts({ systolic_bp: 120, diastolic_bp: 80, fetal_heart_rate: 140, fetal_movements: true, urine_protein: 'NEG' })).toEqual([])
    expect(deliveryAlerts(600, 35)).toEqual(['Hémorragie du post-partum (≥ 500 ml)', 'Prématuré (< 37 SA)'])
    expect(deliveryAlerts(300, 39)).toEqual([])
  })
})

describe('tableau', () => {
  it('montre la salle de naissance, les grossesses suivies (RDV dépassé) et les sorties', async () => {
    loginAs(SAGE_FEMME)
    service.getBoard.mockResolvedValue({
      inRoom: [{ id: 'd1', delivery_number: 'ACC-1', pregnancy_id: 'g1', status: 'IN_LABOR', admitted_at: '2026-12-13T08:00:00Z',
                 labor_started_at: null, delivered_at: null, delivery_mode: null, roomName: 'Salle de naissance 1', patient: PATIENT_REF,
                 pregnancy: { lmp_date: null, expected_due_date: '2026-12-20', gravida: 1, parity: 0, risk_level: 'LOW', hiv_status: null } }],
      ongoing: [{ id: 'g2', pregnancy_number: 'GRO-2', status: 'ONGOING', lmp_date: null, expected_due_date: '2027-02-21',
                  risk_level: 'HIGH', created_at: '', referentName: 'Rita', nextVisitDate: '2020-01-01', visitCount: 3,
                  patient: { ...PATIENT_REF, id: 'p2', last_name: 'HOUNKPÈ', first_name: 'Aïcha' } }],
      recent: [],
    })
    renderAt('/maternite')
    expect(await screen.findByText('Salle de naissance (1)')).toBeInTheDocument()
    expect(screen.getByText('En travail')).toBeInTheDocument()
    expect(screen.getByText('VIH : non renseigné')).toBeInTheDocument()
    expect(screen.getByText('G1 P0')).toBeInTheDocument()
    expect(screen.getByText('À risque')).toBeInTheDocument()
    expect(screen.getByText(/dépassé/)).toBeInTheDocument()
    expect(service.getBoard).toHaveBeenCalledWith('f1')
  })

  it('l’aide-soignant n’a pas accès à la maternité', async () => {
    loginAs(AIDE_SOIGNANT)
    renderAt('/maternite')
    expect(await screen.findByText(/ne donne pas accès à l’espace de la maternité/)).toBeInTheDocument()
  })
})

describe('suivi de grossesse et CPN', () => {
  it('ouvre un suivi : contrôles, puis envoi et passage gardé (file d’attente)', async () => {
    loginAs(SAGE_FEMME)
    service.registerPregnancy.mockResolvedValue({ ...PREGNANCY, id: 'g9' })
    const router = renderAt('/maternite/grossesses/nouvelle?patient=p1&ticket=t1&venue=v1')
    const user = userEvent.setup()
    const submit = await screen.findByRole('button', { name: 'Ouvrir le suivi' })
    await user.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent(/dernières règles, le terme prévu/)
    await user.type(screen.getByLabelText('Dernières règles (DDR)'), '2026-05-17')
    await user.type(screen.getByLabelText('Sinon, âge estimé (semaines)'), '30')
    await user.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent(/ne sert que si/)
    await user.clear(screen.getByLabelText('Sinon, âge estimé (semaines)'))
    await user.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez la gestité et la parité.')
    await user.type(screen.getByLabelText('Gestité (grossesses, celle-ci comprise)'), '2')
    await user.type(screen.getByLabelText('Parité (accouchements avant)'), '1')
    await user.click(submit)
    await waitFor(() => expect(router.state.location.pathname).toBe('/maternite/grossesses/g9'))
    expect(router.state.location.search).toBe('?ticket=t1&venue=v1')
    expect(service.registerPregnancy).toHaveBeenCalledWith('p1', 'f1', expect.objectContaining({
      lmpDate: '2026-05-17', expectedDueDate: null, estimatedWeeks: null, gravida: 2, parity: 1, riskLevel: 'LOW', referentId: 'u-sf',
    }))
  })

  it('va droit au dossier si la patiente a déjà une grossesse en cours', async () => {
    loginAs(SAGE_FEMME)
    service.getOngoingPregnancy.mockResolvedValue({ id: 'g1', facility_id: 'f1', lmp_date: null, expected_due_date: null,
                                                    gravida: 1, parity: 0, risk_level: 'LOW', hiv_status: null })
    const router = renderAt('/maternite/grossesses/nouvelle?patient=p1&ticket=t1&venue=v1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/maternite/grossesses/g1'))
    expect(router.state.location.search).toBe('?ticket=t1&venue=v1')
  })

  it('CPN depuis la file : rattachée à la venue, puis fin du passage', async () => {
    loginAs(SAGE_FEMME)
    // Après l'enregistrement, le dossier rechargé contient la CPN de ce passage.
    service.recordVisit.mockImplementation(async () => {
      service.getPregnancy.mockResolvedValue(pregnancyDetail({}, { visits: [{ id: 'x', visit_number: 1, encounter_id: 'v1',
        visited_at: '2026-12-13T09:00:00Z', notes: null } as never] }))
      return {} as never
    })
    service.completeTicket.mockResolvedValue()
    const router = renderAt('/maternite/grossesses/g1?ticket=t1&venue=v1')
    const user = userEvent.setup()
    await screen.findByText('Nouvelle consultation prénatale')
    await user.type(screen.getByLabelText('Poids (kg)'), '68,5')
    await user.type(screen.getByLabelText('TA systolique (mmHg)'), '120')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la CPN' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Tension : saisissez les deux chiffres')
    await user.type(screen.getByLabelText('TA diastolique (mmHg)'), '80')
    await user.selectOptions(screen.getByLabelText('Risque après cette CPN'), 'HIGH')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la CPN' }))
    await waitFor(() => expect(service.recordVisit).toHaveBeenCalledWith('g1', expect.objectContaining({
      weightKg: 68.5, systolicBp: 120, diastolicBp: 80, riskLevel: 'HIGH', encounterId: 'v1', visitedAt: null,
    })))
    await user.click(await screen.findByRole('button', { name: 'Terminer le passage' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
    expect(service.completeTicket).toHaveBeenCalledWith('t1')
  })

  it('CPN déjà notée pour ce passage : plus de formulaire, seulement la fin du passage', async () => {
    loginAs(SAGE_FEMME)
    service.getPregnancy.mockResolvedValue(pregnancyDetail({ risk_level: 'HIGH' }, {
      visits: [{ id: 'v1', visit_number: 1, visited_at: '2026-12-13T09:00:00Z', encounter_id: 'v1', gestational_age_days: 210,
                 weight_kg: 68.5, systolic_bp: 150, diastolic_bp: 95, fundal_height_cm: null, fetal_heart_rate: 100,
                 fetal_presentation: null, fetal_movements: null, edema: null, urine_protein: null, notes: null,
                 next_visit_date: null, author_name: 'Rita' } as never],
    }))
    renderAt('/maternite/grossesses/g1?ticket=t1&venue=v1')
    expect(await screen.findByRole('button', { name: 'Terminer le passage' })).toBeInTheDocument()
    expect(screen.queryByText('Nouvelle consultation prénatale')).not.toBeInTheDocument()
    expect(screen.getByText('68,5 kg')).toBeInTheDocument()
    expect(screen.getByText('150/95')).toHaveClass('text-red-800')
  })

  it('dossier tenu par un autre site : lecture seule', async () => {
    loginAs(SAGE_FEMME)
    service.getPregnancy.mockResolvedValue(pregnancyDetail({ facility_id: 'f2' }))
    renderAt('/maternite/grossesses/g1')
    expect(await screen.findByText(/tenu par un autre site de la clinique : vous pouvez le lire, pas le modifier/)).toBeInTheDocument()
    expect(screen.queryByText('Nouvelle consultation prénatale')).not.toBeInTheDocument()
    service.getDelivery.mockResolvedValue(deliveryDetail(
      { facility_id: 'f2', status: 'CLOSED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
        gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' }, { newborns: [baby()] }))
    renderAt('/maternite/accouchements/d1')
    expect(await screen.findByText(/a eu lieu sur un autre site de la clinique/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corriger le mode d’accouchement…' })).not.toBeInTheDocument()
    expect(screen.queryByText('Forfait d’accouchement')).not.toBeInTheDocument()
  })

  it('le médecin lit le dossier sans pouvoir le modifier', async () => {
    loginAs(MEDECIN)
    service.getPregnancy.mockResolvedValue(pregnancyDetail({ hiv_status: 'POSITIVE', hiv_tested_on: '2026-12-01' }))
    renderAt('/maternite/grossesses/g1?ticket=t1&venue=v1')
    expect(await screen.findByText('Consultations prénatales (0)')).toBeInTheDocument()
    expect(screen.getByText('Positif (01/12/2026)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouvelle CPN' })).not.toBeInTheDocument()
    expect(screen.queryByText('Nouvelle consultation prénatale')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admettre en salle de naissance' })).not.toBeInTheDocument()
    expect(screen.queryByText('Clore le suivi sans accouchement')).not.toBeInTheDocument()
  })

  it('les dépistages positifs ou négatifs exigent une date ; envoi avec la version', async () => {
    loginAs(SAGE_FEMME)
    service.recordScreening.mockResolvedValue(PREGNANCY)
    renderAt('/maternite/grossesses/g1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Saisir les résultats' }))
    await user.selectOptions(screen.getByLabelText('VIH : résultat'), 'NEGATIVE')
    await user.click(screen.getByRole('button', { name: 'Enregistrer les dépistages' }))
    expect(screen.getByRole('alert')).toHaveTextContent('VIH : indiquez la date du test.')
    await user.type(screen.getByLabelText('VIH : date du test'), '2026-12-10')
    await user.click(screen.getByRole('button', { name: 'Enregistrer les dépistages' }))
    await waitFor(() => expect(service.recordScreening).toHaveBeenCalledWith('g1', VERSION, expect.objectContaining({
      hivStatus: 'NEGATIVE', hivTestedOn: '2026-12-10', hbsagStatus: null, hbsagTestedOn: null,
    })))
  })

  it('clôture d’une grossesse arrêtée, après confirmation', async () => {
    loginAs(SAGE_FEMME)
    service.closePregnancy.mockResolvedValue(PREGNANCY)
    renderAt('/maternite/grossesses/g1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Clore le suivi…' }))
    await user.selectOptions(screen.getByLabelText('Que s’est-il passé ?'), 'ENDED')
    await user.click(screen.getByRole('button', { name: 'Clore le suivi' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez comment la grossesse s’est arrêtée.')
    await user.selectOptions(screen.getByLabelText('Comment ?'), 'MISCARRIAGE')
    await user.type(screen.getByLabelText('Motif'), 'Fausse couche à 10 SA')
    await user.click(screen.getByRole('button', { name: 'Clore le suivi' }))
    expect(service.closePregnancy).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirmer la clôture' }))
    await waitFor(() => expect(service.closePregnancy).toHaveBeenCalledWith('g1', 'ENDED', 'Fausse couche à 10 SA', 'MISCARRIAGE'))
  })
})

describe('salle de naissance', () => {
  it('admission sans suivi : la grossesse est ouverte d’office avec ce qu’on sait', async () => {
    loginAs(SAGE_FEMME)
    service.admitForDelivery.mockResolvedValue({ ...DELIVERY, id: 'd9' })
    const router = renderAt('/maternite/admission?patient=p1')
    const user = userEvent.setup()
    await screen.findByText(/Pas de suivi de grossesse ici/)
    await user.selectOptions(screen.getByLabelText('Salle de naissance'), 'r2')
    await user.type(screen.getByLabelText('Sinon, âge estimé (semaines)'), '39')
    await user.click(screen.getByRole('button', { name: 'Admettre la patiente' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/maternite/accouchements/d9'))
    expect(service.admitForDelivery).toHaveBeenCalledWith('p1', 'f1', expect.objectContaining({
      roomId: 'r2', admittedAt: null, estimatedWeeks: 39, lmpDate: null, gravida: null,
    }))
  })

  it('admission d’une patiente suivie sur un autre site : prévient, sans rouvrir de dossier', async () => {
    loginAs(SAGE_FEMME)
    service.getPregnancyElsewhere.mockResolvedValue({ pregnancy_number: 'GRO-2026-000004', facility_name: 'Site de Porto-Novo' })
    service.admitForDelivery.mockResolvedValue({ ...DELIVERY, id: 'd9' })
    const router = renderAt('/maternite/admission?patient=p1')
    const user = userEvent.setup()
    expect(await screen.findByText(/Sa grossesse \(GRO-2026-000004\) est suivie au site « Site de Porto-Novo »/)).toBeInTheDocument()
    expect(screen.queryByText(/Pas de suivi de grossesse ici/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Dernières règles (DDR)')).not.toBeInTheDocument()
    expect(service.getPregnancyElsewhere).toHaveBeenCalledWith('p1', 'f1')
    await user.click(screen.getByRole('button', { name: 'Admettre la patiente' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/maternite/accouchements/d9'))
    expect(service.admitForDelivery).toHaveBeenCalledWith('p1', 'f1', expect.objectContaining({ lmpDate: null, estimatedWeeks: null }))
  })

  it('enregistre des jumeaux (voie basse) avec la version du dossier', async () => {
    loginAs(SAGE_FEMME)
    service.recordDelivery.mockResolvedValue(DELIVERY)
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    expect(await screen.findByText('VIH : positif')).toHaveClass('text-red-800')
    await user.selectOptions(screen.getByLabelText('Mode d’accouchement'), 'VAGINAL')
    await user.type(screen.getByLabelText('Terme (semaines)'), '38')
    for (const [i, b] of [{ t: '2026-12-13T10:00', s: 'F', w: '2650' }, { t: '2026-12-13T10:12', s: 'M', w: '2480' }].entries()) {
      if (i === 1) await user.click(screen.getByRole('button', { name: 'Ajouter un enfant (jumeaux…)' }))
      const group = screen.getByRole('group', { name: `Enfant ${i + 1}` })
      await user.type(within(group).getByLabelText('Heure de naissance'), b.t)
      await user.selectOptions(within(group).getByLabelText('Sexe'), b.s)
      await user.type(within(group).getByLabelText('Poids (g)'), b.w)
      await user.type(within(group).getByLabelText('Apgar 1 min'), '8')
      if (i === 1) continue
      await user.type(within(group).getByLabelText('Apgar 5 min'), '9')
      await user.click(screen.getByRole('button', { name: 'Valider l’enfant' }))
      // Repliée, la ligne garde ce qui compte ; le faible poids du second se verra aussi.
      expect(screen.getByRole('listitem')).toHaveTextContent(/1\. Fille : vivante, née le .*10:00, 2650 g, Apgar 8\/9/)
    }
    await user.click(screen.getByRole('button', { name: 'Enregistrer la naissance' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez l’état du périnée.')
    await user.selectOptions(screen.getByLabelText('Périnée'), 'INTACT')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la naissance' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enfant 2 : indiquez l’Apgar à 1 et 5 minutes.')
    await user.type(within(screen.getByRole('group', { name: 'Enfant 2' })).getByLabelText('Apgar 5 min'), '9')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la naissance' }))
    await waitFor(() => expect(service.recordDelivery).toHaveBeenCalled())
    const [id, version, input] = service.recordDelivery.mock.calls[0]
    expect(id).toBe('d1')
    expect(version).toBe(VERSION)
    expect(input).toMatchObject({ mode: 'VAGINAL', gestationalAgeWeeks: 38, placeOfBirth: 'FACILITY', surgeryId: null, perineum: 'INTACT', deliveredBy: null })
    expect(input.newborns).toHaveLength(2)
    expect(input.newborns[1]).toMatchObject({ born_at: '2026-12-13T10:12', sex: 'M', birth_weight_g: 2480, apgar_1: 8, apgar_5: 9 })
  })

  it('le second jumeau s’ouvre avant la fin du premier ; repli avec tout ce qui compte, année impossible refusée', async () => {
    loginAs(SAGE_FEMME)
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Ajouter un enfant (jumeaux…)' }))
    expect(screen.getByRole('group', { name: 'Enfant 1' })).toBeInTheDocument()
    const second = within(screen.getByRole('group', { name: 'Enfant 2' }))
    fireEvent.change(second.getByLabelText('Heure de naissance'), { target: { value: '20261-12-13T10:00' } })
    await user.selectOptions(second.getByLabelText('Sexe'), 'M')
    await user.selectOptions(second.getByLabelText('Issue'), 'STILLBIRTH')
    await user.selectOptions(second.getByLabelText('Type de mort-né'), 'MACERATED')
    await user.selectOptions(second.getByLabelText('Présentation'), 'BREECH')
    await user.type(second.getByLabelText('Poids (g)'), '1900')
    await user.type(second.getByLabelText('Remarques'), 'Cordon court')
    const line = screen.getAllByRole('listitem')[1]
    await user.click(within(line).getByRole('button', { name: 'Valider l’enfant' }))
    expect(within(line).getByRole('alert')).toHaveTextContent('Vérifiez la date de naissance.')
    fireEvent.change(second.getByLabelText('Heure de naissance'), { target: { value: '2026-12-13T10:00' } })
    await user.click(within(line).getByRole('button', { name: 'Valider l’enfant' }))
    expect(line).toHaveTextContent(/2\. Garçon : mort-né macéré, né le .*, 1900 g, présentation : siège, « Cordon court »/)
    expect(line).toHaveTextContent('Faible poids de naissance')
  })

  it('césarienne : il faut choisir l’intervention du bloc', async () => {
    loginAs(SAGE_FEMME)
    service.listCaesareans.mockResolvedValue([{ surgery_id: 's1', surgery_number: 'INT-2026-000001', status: 'IN_PROGRESS', patient_in_room_at: null }])
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Mode d’accouchement'), 'CESAREAN')
    expect(screen.queryByLabelText('Périnée')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Terme (semaines)'), '39')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la naissance' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Césarienne : choisissez l’intervention du bloc.')
    await waitFor(() => expect(within(screen.getByLabelText('Intervention du bloc')).getByText('INT-2026-000001')).toBeInTheDocument())
  })

  it('sortie : la mère décédée ne peut pas emmener l’enfant ; envoi du devenir de chaque enfant', async () => {
    loginAs(SAGE_FEMME)
    service.getDelivery.mockResolvedValue(deliveryDetail(
      { status: 'DELIVERED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
        gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' },
      { newborns: [baby(), baby({ id: 'n2', birth_order: 2, outcome: 'STILLBIRTH', stillbirth_type: 'MACERATED', patient_id: null, record: null, apgar_1: null, apgar_5: null })] },
    ))
    service.dischargeDelivery.mockResolvedValue(DELIVERY)
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    expect(await screen.findByText('Mort-né macéré')).toBeInTheDocument()
    expect(await screen.findByText(/la caisse le voit dans « À facturer, par patient »/)).toBeInTheDocument()
    expect(service.getDeliveryBilling).toHaveBeenCalledWith('d1')
    // Seul l'enfant né vivant a un devenir à la sortie.
    expect(screen.queryByLabelText(/Enfant 2/)).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('La mère'), 'DECEASED')
    await user.selectOptions(screen.getByLabelText(/Enfant 1/), 'WITH_MOTHER')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la sortie' }))
    expect(screen.getByRole('alert')).toHaveTextContent('ne peut pas sortir avec sa mère décédée')
    await user.selectOptions(screen.getByLabelText('La mère'), 'HOME')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la sortie' }))
    await user.click(screen.getByRole('button', { name: 'Confirmer la sortie' }))
    await waitFor(() => expect(service.dischargeDelivery).toHaveBeenCalledWith('d1', VERSION, {
      destination: 'HOME', newbornOutcomes: [{ newborn_id: 'n1', outcome: 'WITH_MOTHER' }], dischargedAt: null, notes: '',
    }))
  })

  it('forfait d’accouchement : réglé, à payer, ou sans objet (césarienne)', async () => {
    loginAs(SAGE_FEMME)
    const born = { status: 'CLOSED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
                   gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' }
    service.getDelivery.mockResolvedValue(deliveryDetail(born, { newborns: [baby()] }))
    service.getDeliveryBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000008' })
    const router = renderAt('/maternite/accouchements/d1')
    expect(await screen.findByText('Payé (facture FAC-2026-000008)')).toBeInTheDocument()
    service.getDeliveryBilling.mockResolvedValue({ status: 'NOT_BILLABLE', invoice_number: null })
    service.getDelivery.mockResolvedValue(deliveryDetail({ ...born, id: 'd2' }, { newborns: [baby()] }))
    await router.navigate('/maternite/accouchements/d2')
    expect(await screen.findByText(/Pas de forfait d’accouchement \(césarienne : forfait du bloc/)).toBeInTheDocument()
  })

  it('mode d’accouchement corrigé avant la facturation (motif obligatoire)', async () => {
    loginAs(SAGE_FEMME)
    service.getDelivery.mockResolvedValue(deliveryDetail(
      { status: 'CLOSED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
        gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' }, { newborns: [baby()] }))
    service.correctDeliveryMode.mockResolvedValue(DELIVERY)
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Corriger le mode d’accouchement…' }))
    const submit = screen.getByRole('button', { name: /^Corriger en « Voie basse assistée/ })
    await user.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez pourquoi le mode est corrigé.')
    await user.type(screen.getByLabelText('Pourquoi corriger ?'), 'Ventouse oubliée à la saisie')
    await user.click(submit)
    await waitFor(() => expect(service.correctDeliveryMode).toHaveBeenCalledWith('d1', VERSION, 'ASSISTED', 'Ventouse oubliée à la saisie'))
    // Le formulaire se referme : un second clic ne peut pas défaire la correction.
    expect(await screen.findByRole('button', { name: 'Corriger le mode d’accouchement…' })).toBeInTheDocument()
  })

  it('forfait facturé ou césarienne : pas de correction du mode', async () => {
    const born = { status: 'CLOSED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
                   gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' }
    loginAs(SAGE_FEMME)
    service.getDelivery.mockResolvedValue(deliveryDetail(born, { newborns: [baby()] }))
    service.getDeliveryBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000008' })
    const router = renderAt('/maternite/accouchements/d1')
    expect(await screen.findByText('Payé (facture FAC-2026-000008)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corriger le mode d’accouchement…' })).not.toBeInTheDocument()
    service.getDeliveryBilling.mockResolvedValue({ status: 'NOT_BILLED', invoice_number: null })
    service.getDelivery.mockResolvedValue(deliveryDetail({ ...born, id: 'd2', delivery_mode: 'CESAREAN', surgery_id: 's1' }, { newborns: [baby()] }))
    await router.navigate('/maternite/accouchements/d2')
    expect(await screen.findByText('voir l’intervention')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corriger le mode d’accouchement…' })).not.toBeInTheDocument()
  })

  it('libellés du forfait : dispense distinguée du paiement', () => {
    expect(billingLabel({ status: 'WAIVED', invoice_number: 'F1', waived_in_full: true })).toBe('Dispensé (facture F1)')
    expect(billingLabel({ status: 'WAIVED', invoice_number: 'F1', waived_in_full: false })).toBe('Réglé, en partie par dispense (facture F1)')
    expect(billingLabel({ status: 'WAIVER_PENDING', invoice_number: 'F2' })).toBe('Dispense demandée, en attente de décision (facture F2)')
  })

  it('avant la sortie : rappel si le forfait n’est pas réglé', async () => {
    loginAs(SAGE_FEMME)
    service.getDelivery.mockResolvedValue(deliveryDetail(
      { status: 'DELIVERED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY',
        gestational_age_weeks: 39, delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z' }, { newborns: [baby()] }))
    renderAt('/maternite/accouchements/d1')
    expect(await screen.findByText(/orientez la famille vers la caisse avant la sortie/)).toBeInTheDocument()
  })

  it('le choix de l’accoucheur liste ceux qui ont le droit d’enregistrer une naissance', async () => {
    loginAs(SAGE_FEMME)
    renderAt('/maternite/accouchements/d1')
    expect(await screen.findByLabelText('Mode d’accouchement')).toBeInTheDocument()
    expect(service.listStaff).toHaveBeenCalledWith('f1', 'maternity.record_delivery')
  })

  it('sortie sans accouchement (évacuation), après confirmation', async () => {
    loginAs(SAGE_FEMME)
    service.cancelAdmission.mockResolvedValue(DELIVERY)
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Sortie sans accouchement…' }))
    await user.selectOptions(screen.getByLabelText('Pourquoi ?'), 'REFERRED')
    await user.type(screen.getByLabelText('Motif'), 'Évacuée au CHU')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(screen.getByText(/suivi ailleurs/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmer' }))
    await waitFor(() => expect(service.cancelAdmission).toHaveBeenCalledWith('d1', 'REFERRED', 'Évacuée au CHU'))
  })

  it('le médecin ne voit pas le formulaire de naissance', async () => {
    loginAs(MEDECIN)
    renderAt('/maternite/accouchements/d1')
    expect(await screen.findByText(/la naissance n’est pas encore enregistrée/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer la naissance' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sortie sans accouchement…' })).not.toBeInTheDocument()
  })
})

describe('fiche patient', () => {
  it('encadré Maternité : liens pour une patiente, rien pour un homme qui n’est pas né ici', async () => {
    loginAs(SAGE_FEMME)
    renderAt('/patients/p1')
    expect(await screen.findByRole('link', { name: 'Ouvrir un suivi de grossesse' })).toHaveAttribute('href', '/maternite/grossesses/nouvelle?patient=p1')
    expect(screen.getByRole('link', { name: 'Admettre en salle de naissance' })).toHaveAttribute('href', '/maternite/admission?patient=p1')
  })

  it('un nouveau-né renvoie à l’accouchement de sa mère', async () => {
    loginAs(MEDECIN)
    patients.getPatient.mockResolvedValue({ patient: { ...PATIENT, gender: 'M' }, contact: null })
    patients.getPatient.mockResolvedValue({ patient: { ...PATIENT, gender: 'F', birth_date: '2026-12-13' }, contact: null })
    service.getPatientMaternity.mockResolvedValue({ pregnancies: [], deliveries: [], birth: {
      delivery_id: 'd1', delivery_number: 'ACC-2026-000001', born_at: '2026-12-13T10:00:00Z', birth_weight_g: 2400, apgar_1: 8,
      apgar_5: 9, gestational_age_weeks: 38, mother: { id: 'p1', last_name: 'AGOSSOU', first_name: 'Rachidatou' },
    } })
    renderAt('/patients/p1')
    expect(await screen.findByRole('link', { name: 'ACC-2026-000001' })).toHaveAttribute('href', '/maternite/accouchements/d1')
    expect(screen.getByText('2400 g · Apgar 8/9 · 38 SA')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ouvrir un suivi de grossesse' })).not.toBeInTheDocument()
  })

  it('pas d’encadré pour un homme sans naissance ici', async () => {
    loginAs(MEDECIN)
    patients.getPatient.mockResolvedValue({ patient: { ...PATIENT, gender: 'M' }, contact: null })
    renderAt('/patients/p1')
    await screen.findByText('AGOSSOU Rachidatou')
    await waitFor(() => expect(service.getPatientMaternity).toHaveBeenCalled())
    expect(screen.queryByRole('heading', { name: 'Maternité' })).not.toBeInTheDocument()
  })
})

describe('décès déclaré par erreur', () => {
  const CLOSED: Partial<Delivery> = {
    status: 'CLOSED', delivered_at: '2026-12-13T10:00:00Z', delivery_mode: 'VAGINAL', place_of_birth: 'FACILITY', gestational_age_weeks: 39,
    delivered_by: 'u-sf', recorded_at: '2026-12-13T10:30:00Z', discharged_at: '2026-12-14T10:00:00Z', discharged_by: 'u-sf', discharge_destination: 'HOME',
  }
  const deadBaby = () => baby({ discharge_outcome: 'DECEASED', discharge_at: '2026-12-14T10:00:00Z' })

  it('l’auteur corrige le décès d’un enfant, avec motif et vrai devenir', async () => {
    loginAs(SAGE_FEMME)
    service.getDelivery.mockResolvedValue(deliveryDetail(CLOSED, { newborns: [deadBaby()] }))
    service.correctDeath.mockResolvedValue({ still_declared: null })
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Corriger le décès de l’enfant 1/ }))
    await user.type(screen.getByLabelText('Motif de la correction'), 'Mauvais enfant')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez : vrai devenir de l’enfant.')
    await user.selectOptions(screen.getByLabelText('Vrai devenir de l’enfant'), 'WITH_MOTHER')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(await screen.findByText(/le dossier du patient est de nouveau actif/)).toBeInTheDocument()
    expect(service.correctDeath).toHaveBeenCalledWith('d1', expect.objectContaining({ version: VERSION, reason: 'Mauvais enfant', outcome: 'WITH_MOTHER', newbornId: 'n1' }))
  })

  it('un autre soignant ne voit pas le bouton ; le médecin-chef le voit', async () => {
    loginAs({ ...SAGE_FEMME, userId: 'u-autre' })
    service.getDelivery.mockResolvedValue(deliveryDetail({ ...CLOSED, discharge_destination: 'DECEASED' }, { newborns: [deadBaby()] }))
    const { unmount } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/maternite/accouchements/d1'] })} />)
    await screen.findByText('Rita Sage-femme')
    expect(screen.queryByRole('button', { name: /Corriger le décès/ })).not.toBeInTheDocument()
    unmount()
    loginAs({ ...MEDECIN, roleCodes: ['MEDECIN_CHEF'] })
    renderAt('/maternite/accouchements/d1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Corriger le décès de l’enfant 1/ }))
    // Mère déclarée décédée : l'enfant ne peut pas être « avec sa mère ».
    expect(within(screen.getByLabelText('Vrai devenir de l’enfant')).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)).toEqual(['', 'TRANSFERRED'])
    expect(screen.getByRole('button', { name: /Corriger le décès de la mère/ })).toBeInTheDocument()
  })
})
