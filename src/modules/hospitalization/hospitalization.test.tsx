import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { canReceive, canStillUndo, groupBeds, optionalTime, requestPath, roommates } from './components/hospitalizationDisplay'
import * as hospitalizationService from './services/hospitalizationService'
import * as stayRecordService from './services/stayRecordService'
import type { Admission, AdmissionDetail, BedRow, BedStay, RoomDetail, WaitingRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/hospitalizationService', () => ({
  getStayBilling: vi.fn(async () => ({ status: 'NOTHING_DUE' })), listRooms: vi.fn(), listCareServices: vi.fn(), saveRoom: vi.fn(), saveBed: vi.fn(),
  getBedBoard: vi.fn(), getWaiting: vi.fn(), listDoctors: vi.fn(), listServices: vi.fn(), listForPatient: vi.fn(),
  getAdmission: vi.fn(), requestAdmission: vi.fn(), updateAdmission: vi.fn(), reserveBed: vi.fn(), admitPatient: vi.fn(),
  transferPatient: vi.fn(), cancelAdmission: vi.fn(), undoAdmission: vi.fn(), setBedStatus: vi.fn(),
}))

vi.mock('./services/careService', () => ({ getCarePlan: vi.fn(async () => []), listOrders: vi.fn(async () => []), listUnlinked: vi.fn(async () => []) }))
vi.mock('./services/stayRecordService', () => ({ getStayRecord: vi.fn() }))

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(hospitalizationService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MEDECIN: UserContext = {
  ...BASE, userId: 'u-med', displayName: 'Dr Mensah',
  permissions: ['patient.view', 'hospitalization.view', 'hospitalization.view_record', 'hospitalization.request', 'hospitalization.discharge'],
}
const INFIRMIER: UserContext = {
  ...BASE, userId: 'u-inf', displayName: 'Estelle Infirmière',
  permissions: ['patient.view', 'hospitalization.view', 'hospitalization.view_record', 'hospitalization.admit',
                'hospitalization.manage_beds', 'hospitalization.clean_beds'],
}
const AIDE: UserContext = {
  ...BASE, userId: 'u-as', displayName: 'Koffi Aide-soignant',
  permissions: ['patient.view', 'hospitalization.view', 'hospitalization.admit', 'hospitalization.clean_beds'],
}
const CAISSIER: UserContext = { ...BASE, userId: 'u-c', displayName: 'Caisse', permissions: ['patient.view', 'payment.create'] }

// Précision à la microseconde : la chaîne doit revenir telle quelle à la base.
const VERSION = '2026-12-23T09:00:00.123456+00:00'

function bed(id: string, over: Partial<BedRow> = {}): BedRow {
  return {
    bed_id: id, bed_code: id.toUpperCase(), bed_type: 'STANDARD', bed_status: 'AVAILABLE', bed_status_reason: null,
    bed_updated_at: VERSION, room_id: 'r1', room_code: 'MED-1', room_name: 'Médecine, salle commune', room_type: 'WARD',
    room_floor: null, service_id: 's-med', service_name: 'Médecine', occupancy: 'AVAILABLE', admission_id: null,
    admission_number: null, admission_status: null, occupied_since: null, admitted_at: null, expected_discharge_date: null,
    attending_doctor_name: null, patient_id: null, patient_number: null, patient_last_name: null, patient_first_name: null,
    patient_gender: null, patient_birth_date: null, patient_deceased: false,
    patient_middle_name: null, patient_birth_estimated: false, ...over,
  }
}
const OCCUPANT = {
  occupancy: 'OCCUPIED', admission_id: 'a9', admission_number: 'HOS-2026-000009', admission_status: 'ADMITTED',
  occupied_since: '2026-12-20T09:00:00Z', attending_doctor_name: 'Dr Mensah', patient_id: 'p9', patient_last_name: 'AGBO',
  patient_first_name: 'Rita', patient_gender: 'F', patient_birth_date: '1980-05-02',
} as Partial<BedRow>
const BEDS = [
  bed('med-a', OCCUPANT),
  bed('med-b'),
  bed('med-c', { bed_status: 'CLEANING', occupancy: 'CLEANING' }),
  bed('med-d', { occupancy: 'RESERVED', admission_id: 'a2', patient_id: 'p2', patient_last_name: 'SOSSA', patient_first_name: 'Luc', patient_gender: 'M',
                 patient_birth_date: '1970-01-01' }),
  bed('chir-a', { room_id: 'r2', room_name: 'Chirurgie, chambre individuelle', room_type: 'PRIVATE', service_id: 's-chir', service_name: 'Chirurgie' }),
]
const WAITING: WaitingRow = {
  admission_id: 'a1', admission_number: 'HOS-2026-000001', admission_type: 'URGENT', requested_at: '2026-12-23T08:00:00Z',
  updated_at: VERSION, service_id: 's-med', service_name: 'Médecine', attending_doctor_name: 'Dr Mensah', reserved_bed_id: null,
  reserved_bed_code: null, patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_last_name: 'DOSSOU',
  patient_first_name: 'Jean-Marc', patient_gender: 'M', patient_birth_date: '1985-01-01', patient_deceased: false,
  patient_middle_name: 'Codjo', patient_birth_estimated: false,
}
const PATIENT = {
  id: 'p1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Jean-Marc', middle_name: null, gender: 'M',
  birth_date: '1985-01-01', birth_date_is_estimated: false, status: 'ACTIVE',
} as Patient
const STAY: BedStay = {
  id: 'ba1', start_at: '2026-12-23T09:00:00Z', end_at: null, status: 'ACTIVE', reason: null, cancel_reason: null,
  created_at: new Date().toISOString(), room_type: 'WARD', bedCode: 'MED-A', roomName: 'Médecine, salle commune',
  serviceName: 'Médecine', assignedByName: 'Estelle Infirmière',
}
function detail(over: Partial<Admission> = {}, rest: Partial<AdmissionDetail> = {}): AdmissionDetail {
  return {
    admission: {
      id: 'a1', facility_id: 'f1', patient_id: 'p1', admission_number: 'HOS-2026-000001', status: 'REQUESTED',
      admission_type: 'URGENT', service_id: 's-med', attending_doctor_id: 'u-med', reason: 'Paludisme grave', notes: null,
      expected_discharge_date: null, requested_at: '2026-12-23T08:00:00Z', admitted_at: null, discharged_at: null,
      cancelled_at: null, cancel_reason: null, allergies: null, allergies_history: [], updated_at: VERSION, ...over,
    } as unknown as Admission,
    patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Jean-Marc', middle_name: 'Codjo', patient_number: 'PAT-2026-000002', gender: 'M',
               birth_date: '1985-01-01', birth_date_is_estimated: false, status: 'ACTIVE', phone: null },
    facility: null,
    serviceName: 'Médecine', reservedBedCode: null, doctorName: 'Dr Mensah', requesterName: 'Dr Mensah', cancelledByName: null, beds: [], ...rest,
  }
}
const ADMITTED = () => detail({ status: 'ADMITTED', admitted_at: '2026-12-23T09:00:00Z' }, { beds: [STAY] })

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
  vi.resetAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.getBedBoard.mockResolvedValue(BEDS)
  service.getWaiting.mockResolvedValue([WAITING])
  service.listDoctors.mockResolvedValue([{ id: 'u-med', name: 'Dr Mensah' }, { id: 'u-chir', name: 'Dr Adjovi' }])
  service.listServices.mockResolvedValue([{ id: 's-chir', name: 'Chirurgie' }, { id: 's-med', name: 'Médecine' }])
  service.getAdmission.mockResolvedValue(detail())
  vi.mocked(stayRecordService).getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [] })
  service.getStayBilling.mockResolvedValue({ status: 'TO_BILL', total_nights: 3, unbilled_nights: 2, unbilled_cares: 1, amount_due: 0,
                                            mismatched_nights: 0, mismatched_cares: 0 })
  service.requestAdmission.mockResolvedValue({ id: 'a1' })
  service.admitPatient.mockResolvedValue({ status: 'ADMITTED' })
})

describe('aides', () => {
  it('range les lits par service et chambre', () => {
    expect(groupBeds(BEDS).map((s) => [s.serviceName, s.rooms.map((r) => r.beds.length)])).toEqual([['Médecine', [4]], ['Chirurgie', [1]]])
  })
  it('un lit réservé ne convient qu’au patient concerné', () => {
    expect(BEDS.filter((b) => canReceive(b, 'a1')).map((b) => b.bed_id)).toEqual(['med-b', 'chir-a'])
    expect(canReceive(BEDS[3], 'a2')).toBe(true)
  })
  it('dit qui est déjà dans la chambre', () => {
    expect(roommates(BEDS, 'a1')).toBe('déjà installés : 1 femme · réservé pour : 1 homme')
    expect(roommates(BEDS, 'a9')).toBe('réservé pour : 1 homme')
    expect(roommates([bed('x', { ...OCCUPANT, patient_gender: 'M', patient_birth_date: '2025-01-01' }),
                      bed('y', { ...OCCUPANT, patient_gender: 'U' })], 'a1')).toBe('déjà installés : 1 enfant, 1 de sexe indéterminé')
  })
  it('annulation possible 24 h après la première saisie, sans compter les installations annulées', () => {
    const now = Date.parse('2026-12-23T12:00:00Z')
    const old = { status: 'ENDED', created_at: '2026-12-22T11:00:00Z' }
    const fresh = { status: 'ACTIVE', created_at: '2026-12-23T11:00:00Z' }
    expect(canStillUndo([fresh], now)).toBe(true)
    expect(canStillUndo([fresh, old], now)).toBe(false)
    expect(canStillUndo([fresh, { ...old, status: 'CANCELLED' }], now)).toBe(true)
    expect(canStillUndo([], now)).toBe(false)
  })
  it('heure du Bénin, vide = maintenant', () => {
    expect(optionalTime('')).toBeUndefined()
    expect(new Date(optionalTime('2026-12-23T10:00')!).toISOString()).toBe('2026-12-23T09:00:00.000Z')
  })
  it('adresse de la demande', () => {
    expect(requestPath('p1', { surgeryId: 's1' })).toBe('/hospitalisation/demande?patient=p1&intervention=s1')
  })
})

describe('tableau des lits', () => {
  it('l’infirmier voit l’attente, les lits et leur état', async () => {
    loginAs(INFIRMIER)
    renderAt('/hospitalisation')
    expect(await screen.findByRole('link', { name: /^Installer.*: DOSSOU Jean-Marc Codjo$/ })).toHaveAttribute('href', '/hospitalisation/demandes/a1/lit')
    expect(await screen.findByText('Libres : 2 · Occupés : 1 · Réservés : 1 · À nettoyer : 1 · Indisponibles : 0')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'AGBO Rita' })).toHaveAttribute('href', '/hospitalisation/sejours/a9')
  })
  it('l’aide-soignant installe et nettoie, sans ouvrir le dossier ni mettre un lit hors service', async () => {
    loginAs(AIDE)
    service.setBedStatus.mockResolvedValue(undefined)
    renderAt('/hospitalisation')
    await screen.findByRole('link', { name: /^Installer.*: DOSSOU Jean-Marc Codjo$/ })
    expect(await screen.findByText('AGBO Rita')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'AGBO Rita' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Changer l’état/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /MED-C nettoyé/ }))
    expect(service.setBedStatus.mock.calls[0]).toEqual([{ id: 'med-c', updatedAt: VERSION }, 'AVAILABLE', ''])
  })
  it('le médecin n’installe pas', async () => {
    loginAs(MEDECIN)
    renderAt('/hospitalisation')
    expect(await screen.findByText('DOSSOU Jean-Marc Codjo')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Installer/ })).not.toBeInTheDocument()
  })
  it('mettre un lit en réparation demande un motif ; un lit réservé ne le permet pas', async () => {
    loginAs(INFIRMIER)
    service.setBedStatus.mockResolvedValue(undefined)
    renderAt('/hospitalisation')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer l’état du lit MED-B' }))
    const form = screen.getByRole('form', { name: 'État du lit MED-B' })
    await userEvent.selectOptions(within(form).getByLabelText('Nouvel état'), 'MAINTENANCE')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Indiquez le motif.')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Roue cassée')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(service.setBedStatus.mock.calls[0]).toEqual([{ id: 'med-b', updatedAt: VERSION }, 'MAINTENANCE', 'Roue cassée'])
    await userEvent.click(screen.getByRole('button', { name: 'Changer l’état du lit MED-D' }))
    expect(within(screen.getByRole('form', { name: 'État du lit MED-D' })).queryByRole('option', { name: 'Hors service' })).not.toBeInTheDocument()
  })
  it('refusé sans le droit', async () => {
    loginAs(CAISSIER)
    renderAt('/hospitalisation')
    expect(await screen.findByText(/Votre rôle ne donne pas accès/)).toBeInTheDocument()
    expect(service.getBedBoard).not.toHaveBeenCalled()
  })
})

describe('demande', () => {
  it('le médecin demande ; il est proposé comme responsable ; l’intervention est rattachée', async () => {
    loginAs(MEDECIN)
    const router = renderAt('/hospitalisation/demande?patient=p1&intervention=s1')
    await screen.findByRole('option', { name: 'Médecine' })
    await screen.findByRole('option', { name: 'Dr Mensah' })
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez le service.')
    await userEvent.selectOptions(screen.getByLabelText('Service'), 's-med')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'URGENT')
    expect(screen.getByLabelText('Médecin responsable')).toHaveValue('u-med')
    await userEvent.type(screen.getByLabelText('Motif de l’hospitalisation'), 'Paludisme grave')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/hospitalisation/sejours/a1'))
    expect(service.requestAdmission.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', facilityId: 'f1', serviceId: 's-med', type: 'URGENT', doctorId: 'u-med', reason: 'Paludisme grave',
      surgeryId: 's1', deliveryId: undefined,
    })
  })
  it('le refus de la base est montré', async () => {
    loginAs(MEDECIN)
    service.requestAdmission.mockRejectedValue(new ServiceError('Ce patient a déjà une hospitalisation en cours ou demandée.', '22023'))
    renderAt('/hospitalisation/demande?patient=p1')
    await screen.findByRole('option', { name: 'Médecine' })
    await screen.findByRole('option', { name: 'Dr Mensah' })
    await userEvent.selectOptions(screen.getByLabelText('Service'), 's-med')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'SCHEDULED')
    await userEvent.type(screen.getByLabelText('Motif de l’hospitalisation'), 'X')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('déjà une hospitalisation')
  })
})

describe('installation', () => {
  it('l’aide-soignant installe dans un lit libre, sans lire le dossier', async () => {
    loginAs(AIDE)
    const router = renderAt('/hospitalisation/demandes/a1/lit')
    await screen.findByRole('radio', { name: 'MED-B' })
    expect(screen.queryByRole('radio', { name: /MED-[ACD]/ })).not.toBeInTheDocument()
    expect(screen.getByText(/déjà installés : 1 femme · réservé pour : 1 homme/)).toBeInTheDocument()
    expect(screen.getByText(/prévenez l’infirmier/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Réserver/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Installer dans ce lit' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez un lit libre.')
    await userEvent.click(screen.getByRole('radio', { name: 'MED-B' }))
    await userEvent.click(screen.getByRole('button', { name: 'Installer DOSSOU Jean-Marc Codjo dans MED-B' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/hospitalisation'))
    expect(service.admitPatient.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, 'med-b', undefined])
    expect(await screen.findByText('DOSSOU Jean-Marc Codjo est installé(e) dans le lit MED-B.')).toBeInTheDocument()
    expect(service.getAdmission).not.toHaveBeenCalled()
  })
  it('le lit réservé est proposé d’office ; l’infirmier peut le libérer', async () => {
    loginAs(INFIRMIER)
    service.getWaiting.mockResolvedValue([{ ...WAITING, admission_id: 'a2', reserved_bed_id: 'med-d', reserved_bed_code: 'MED-D' }])
    service.reserveBed.mockResolvedValue(undefined)
    renderAt('/hospitalisation/demandes/a2/lit')
    expect(await screen.findByRole('radio', { name: 'MED-D (réservé pour ce patient)' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Libérer le lit MED-D' }))
    expect(service.reserveBed.mock.calls[0]).toEqual([{ id: 'a2', updatedAt: VERSION }, null])
  })
  it('la demande change pendant la saisie : rien n’est envoyé avant d’avoir vu la dernière version', async () => {
    loginAs(INFIRMIER)
    service.admitPatient.mockRejectedValueOnce(new ServiceError('Cette hospitalisation a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/hospitalisation/demandes/a1/lit')
    await userEvent.click(await screen.findByRole('radio', { name: 'CHIR-A' }))
    expect(screen.getByText(/alors que le médecin a demandé « Médecine »/)).toBeInTheDocument()
    service.getWaiting.mockResolvedValue([{ ...WAITING, updated_at: 'v2', service_id: 's-chir', service_name: 'Chirurgie' }])
    await userEvent.click(screen.getByRole('button', { name: /^Installer DOSSOU/ }))
    expect(await screen.findByText(/Cette demande a changé entre-temps/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Installer/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Voir la dernière version' }))
    await userEvent.click(screen.getByRole('radio', { name: 'CHIR-A' }))
    expect(screen.queryByText(/alors que le médecin/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Installer DOSSOU/ }))
    await waitFor(() => expect(service.admitPatient.mock.calls[1]?.[0]).toEqual({ id: 'a1', updatedAt: 'v2' }))
  })
  it('lit réservé pas encore nettoyé : l’écran l’explique', async () => {
    loginAs(INFIRMIER)
    service.getWaiting.mockResolvedValue([{ ...WAITING, reserved_bed_id: 'med-c', reserved_bed_code: 'MED-C' }])
    renderAt('/hospitalisation/demandes/a1/lit')
    expect(await screen.findByText(/Le lit réservé MED-C n’est pas prêt \(à nettoyer\)/)).toBeInTheDocument()
  })
  it('le médecin n’ouvre pas l’installation par son adresse', async () => {
    loginAs(MEDECIN)
    renderAt('/hospitalisation/demandes/a1/lit')
    expect(await screen.findByText(/Votre rôle ne donne pas accès/)).toBeInTheDocument()
  })
  it('patient décédé : pas d’installation', async () => {
    loginAs(INFIRMIER)
    service.getWaiting.mockResolvedValue([{ ...WAITING, patient_deceased: true }])
    renderAt('/hospitalisation/demandes/a1/lit')
    expect(await screen.findByText(/la demande doit être annulée/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Installer/ })).not.toBeInTheDocument()
  })
  it('demande déjà traitée par quelqu’un d’autre', async () => {
    loginAs(INFIRMIER)
    service.getWaiting.mockResolvedValue([])
    renderAt('/hospitalisation/demandes/a1/lit')
    expect(await screen.findByText(/n’est plus en attente/)).toBeInTheDocument()
  })
})

describe('séjour', () => {
  it('l’aide-soignant n’ouvre pas le dossier', async () => {
    loginAs(AIDE)
    renderAt('/hospitalisation/sejours/a1')
    expect(await screen.findByText(/Votre rôle ne donne pas accès/)).toBeInTheDocument()
    expect(service.getAdmission).not.toHaveBeenCalled()
  })
  it('l’infirmier change le patient de lit, avec un motif', async () => {
    loginAs(INFIRMIER)
    service.getAdmission.mockResolvedValue(ADMITTED())
    service.transferPatient.mockResolvedValue(undefined)
    renderAt('/hospitalisation/sejours/a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer de lit' }))
    await userEvent.click(await screen.findByRole('radio', { name: 'CHIR-A' }))
    await userEvent.click(screen.getByRole('button', { name: 'Changer de lit' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le motif du changement.')
    await userEvent.type(screen.getByLabelText('Motif du changement'), 'Demande de la famille')
    await userEvent.type(screen.getByLabelText(/Heure du changement/), '2026-12-23T11:30')
    await userEvent.click(screen.getByRole('button', { name: 'Changer de lit' }))
    expect(await screen.findByText(/installé dans le lit CHIR-A/)).toBeInTheDocument()
    expect(service.transferPatient.mock.calls[0]).toEqual(
      [{ id: 'a1', updatedAt: VERSION }, 'chir-a', 'Demande de la famille', '2026-12-23T11:30:00+01:00'])
  })
  it('l’infirmier annule une installation faite par erreur ; plus proposé après 24 h', async () => {
    loginAs(INFIRMIER)
    service.getAdmission.mockResolvedValue(ADMITTED())
    service.undoAdmission.mockResolvedValue(undefined)
    renderAt('/hospitalisation/sejours/a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler l’installation (erreur)' }))
    await userEvent.type(await screen.findByLabelText('Motif'), 'Mauvais patient')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler l’installation' }))
    expect(await screen.findByText(/de nouveau en attente d’un lit/)).toBeInTheDocument()
    expect(service.undoAdmission.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, 'Mauvais patient'])
  })
  it('plus de 24 h après la saisie, l’annulation n’est plus proposée', async () => {
    loginAs(INFIRMIER)
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString()
    service.getAdmission.mockResolvedValue({ ...ADMITTED(), beds: [{ ...STAY, created_at: old }] })
    renderAt('/hospitalisation/sejours/a1')
    expect(await screen.findByRole('button', { name: 'Changer de lit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler l’installation/ })).not.toBeInTheDocument()
  })
  it('conflit : on reprend avec la dernière version sans retaper le motif', async () => {
    loginAs(INFIRMIER)
    service.getAdmission.mockResolvedValue(ADMITTED())
    service.undoAdmission.mockRejectedValueOnce(new ServiceError('Cette hospitalisation a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/hospitalisation/sejours/a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler l’installation (erreur)' }))
    await userEvent.type(await screen.findByLabelText('Motif'), 'Mauvais patient')
    const newer = ADMITTED()
    service.getAdmission.mockResolvedValue({ ...newer, admission: { ...newer.admission, updated_at: 'v2' } })
    await userEvent.click(screen.getByRole('button', { name: 'Annuler l’installation' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre avec la dernière version' }))
    service.undoAdmission.mockResolvedValue(undefined)
    await userEvent.click(screen.getByRole('button', { name: 'Annuler l’installation' }))
    await waitFor(() => expect(service.undoAdmission.mock.calls[1]).toEqual([{ id: 'a1', updatedAt: 'v2' }, 'Mauvais patient']))
  })
  it('le médecin modifie : le service est verrouillé une fois le patient installé', async () => {
    loginAs(MEDECIN)
    service.getAdmission.mockResolvedValue(ADMITTED())
    service.updateAdmission.mockRejectedValue(new ServiceError('Cette hospitalisation a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/hospitalisation/sejours/a1')
    expect(await screen.findByText('Paludisme grave')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Changer de lit' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Modifier la demande' }))
    expect(await screen.findByLabelText('Service')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Fermez puis rouvrez « Modifier »')
    expect(service.updateAdmission.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, {
      serviceId: 's-med', type: 'URGENT', doctorId: 'u-med', reason: 'Paludisme grave', expectedDischargeDate: '', notes: '',
    }])
  })
  it('le médecin annule sa demande', async () => {
    loginAs(MEDECIN)
    service.cancelAdmission.mockResolvedValue(undefined)
    renderAt('/hospitalisation/sejours/a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la demande' }))
    await userEvent.type(await screen.findByLabelText('Motif'), 'Patient reparti')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la demande' }))
    expect(await screen.findByText('Demande annulée.')).toBeInTheDocument()
    expect(service.cancelAdmission.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, 'Patient reparti'])
  })
})

describe('paiement du séjour', () => {
  it('le dossier dit ce qui reste à passer à la caisse, sans bloquer la sortie', async () => {
    loginAs(INFIRMIER)
    service.getAdmission.mockResolvedValue(ADMITTED())
    renderAt('/hospitalisation/sejours/a1')
    expect(await screen.findByText(/À passer à la caisse : 2 nuits et 1 soin/)).toBeInTheDocument()
    expect(screen.getByText(/n’empêche jamais la sortie/)).toBeInTheDocument()
  })
})

describe('chambres et lits', () => {
  const ADMIN: UserContext = { ...BASE, userId: 'u-admin', displayName: 'Admin', permissions: ['admin.manage_settings', 'admin.manage_users'] }
  const ROOM = {
    id: 'r1', facility_id: 'f1', service_id: 's-med', code: 'MED-1', name: 'Médecine, salle commune', room_type: 'WARD', floor: null,
    is_active: true, updated_at: VERSION, serviceName: 'Médecine',
    beds: [{ id: 'b1', room_id: 'r1', code: 'MED-1-A', bed_type: 'STANDARD', status: 'AVAILABLE', status_reason: null, updated_at: VERSION }],
  } as unknown as RoomDetail
  beforeEach(() => {
    loginAs(ADMIN)
    service.listRooms.mockResolvedValue([ROOM])
    service.listCareServices.mockResolvedValue([{ id: 's-med', name: 'Médecine' }])
    service.saveRoom.mockResolvedValue()
    service.saveBed.mockResolvedValue()
  })

  it('l’administrateur arrive sur les chambres, jamais sur les patients', async () => {
    const router = renderAt('/hospitalisation')
    expect(await screen.findByRole('heading', { name: 'MED-1 · Médecine, salle commune' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/hospitalisation/chambres')
    expect(service.getBedBoard).not.toHaveBeenCalled()
  })

  it('ajoute une chambre après contrôle', async () => {
    renderAt('/hospitalisation/chambres')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une chambre' }))
    await userEvent.type(await screen.findByLabelText('Code'), 'méd 3')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la chambre' }))
    expect(screen.getByText(/lettres sans accent/)).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Code'))
    await userEvent.type(screen.getByLabelText('Code'), 'MED-3')
    await userEvent.type(screen.getByLabelText('Nom'), 'Médecine 3')
    await userEvent.selectOptions(screen.getByLabelText(/^Service/), 's-med')
    await userEvent.selectOptions(screen.getByLabelText(/^Catégorie/), 'WARD')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la chambre' }))
    expect(await screen.findByText('Chambre MED-3 enregistrée.')).toBeInTheDocument()
    expect(service.saveRoom.mock.calls[0]).toEqual([null, { facilityId: 'f1', serviceId: 's-med', code: 'MED-3', name: 'Médecine 3', roomType: 'WARD', floor: '', isActive: true }])
  })

  it('un lit à nettoyer ne se remet pas en service d’ici', async () => {
    service.listRooms.mockResolvedValue([{ ...ROOM, beds: [{ ...ROOM.beds[0], status: 'CLEANING' }] }])
    renderAt('/hospitalisation/chambres')
    expect(await screen.findByText(/après nettoyage/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remettre en service/ })).not.toBeInTheDocument()
  })

  it('ajoute un lit et met un lit hors service avec un motif', async () => {
    renderAt('/hospitalisation/chambres')
    await userEvent.click(await screen.findByRole('button', { name: /^Ajouter un lit/ }))
    await userEvent.type(screen.getByLabelText('Code du lit'), 'B')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le lit' }))
    await waitFor(() => expect(service.saveBed.mock.calls[0]).toEqual([null, { roomId: 'r1', code: 'MED-1-B', bedType: 'STANDARD' }]))
    await userEvent.click(await screen.findByRole('button', { name: /^Mettre hors service/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Mettre hors service' }))
    expect(service.setBedStatus).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText(/^Pourquoi/), 'Sommier cassé')
    await userEvent.click(screen.getByRole('button', { name: 'Mettre hors service' }))
    await waitFor(() => expect(service.setBedStatus).toHaveBeenCalled())
  })
})
