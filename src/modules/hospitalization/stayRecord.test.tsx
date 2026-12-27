import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { canCorrectTime, canStillWrite, formatFullDateTime, isNoAllergy } from './components/hospitalizationDisplay'
import * as hospitalizationService from './services/hospitalizationService'
import * as stayRecordService from './services/stayRecordService'
import type { Admission, AdmissionDetail, Discharge, NursingNote, Visit } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('./services/hospitalizationService', () => ({
  getStayBilling: vi.fn(async () => ({ status: 'NOTHING_DUE' })),  getAdmission: vi.fn() }))
vi.mock('./services/careService', () => ({ getCarePlan: vi.fn(async () => []), listOrders: vi.fn(async () => []), listUnlinked: vi.fn(async () => []) }))
vi.mock('./services/stayRecordService', () => ({
  getStayRecord: vi.fn(), recordVisit: vi.fn(), recordNote: vi.fn(), markError: vi.fn(), setAllergies: vi.fn(),
  correctAdmissionTime: vi.fn(), orderDischarge: vi.fn(), revokeDischarge: vi.fn(), correctDeath: vi.fn(), confirmDeparture: vi.fn(), addAddendum: vi.fn(),
}))

const admissions = vi.mocked(hospitalizationService)
const service = vi.mocked(stayRecordService)
const VERSION = '2026-12-23T09:00:00.123456+00:00'
const BASE = ['patient.view', 'hospitalization.view', 'hospitalization.view_record']
const MEDECIN = [...BASE, 'hospitalization.request', 'hospitalization.discharge', 'hospitalization.visit', 'hospitalization.prescribe_care']
const INFIRMIER = [...BASE, 'hospitalization.admit', 'hospitalization.manage_beds', 'hospitalization.care']

function stay(over: Partial<Admission> = {}, patientStatus = 'ACTIVE'): AdmissionDetail {
  return {
    admission: {
      id: 'a1', facility_id: 'f1', patient_id: 'p1', admission_number: 'HOS-2026-000001', status: 'ADMITTED', admission_type: 'URGENT',
      service_id: 's1', attending_doctor_id: 'u1', reason: 'Paludisme grave', notes: null, requested_at: '2026-12-23T08:00:00Z',
      admitted_at: '2026-12-23T09:00:00Z', discharged_at: null, allergies: null, allergies_history: [], updated_at: VERSION, ...over,
    } as unknown as Admission,
    patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Jean', middle_name: null, patient_number: 'PAT-2026-000002', gender: 'M',
               birth_date: '1985-01-01', birth_date_is_estimated: false, status: patientStatus, phone: null },
    facility: { name: 'Clinique Sainte Léonie', address: 'Cotonou', phone: '+229 01 00 00 00 00' },
    serviceName: 'Médecine', reservedBedCode: null, doctorName: 'Dr Mensah', requesterName: 'Dr Mensah', cancelledByName: null,
    beds: [{ id: 'b1', start_at: '2026-12-23T09:00:00Z', end_at: null, status: 'ACTIVE', reason: null, cancel_reason: null,
             created_at: new Date().toISOString(), room_type: 'WARD', bedCode: 'MED-A', roomName: 'Salle', serviceName: 'Médecine', assignedByName: 'Estelle' }],
  }
}
const visit = (over: Partial<Visit> = {}) => ({
  id: 'v1', visited_at: '2026-12-23T10:00:00Z', doctor_id: 'u1', observations: 'Fièvre en baisse', plan: 'Poursuivre', status: 'RECORDED',
  error_reason: null, updated_at: VERSION, authorName: 'Dr Mensah', ...over,
}) as Visit
const note = (over: Partial<NursingNote> = {}) => ({
  id: 'n1', noted_at: '2026-12-23T11:00:00Z', author_id: 'u2', content: 'A bien mangé', topic: 'Alimentation', is_important: false,
  status: 'RECORDED', error_reason: null, updated_at: VERSION, authorName: 'Estelle', ...over,
}) as NursingNote
const discharge = (over: Partial<Discharge> = {}) => ({
  id: 'd1', discharge_type: 'HOME', destination: null, died_at: null, final_diagnosis: 'Paludisme guéri', summary: 'Bonne évolution',
  follow_up_instructions: 'Revoir dans 7 jours', signed_at: '2026-12-24T09:00:00Z', status: 'SIGNED', revoke_reason: null,
  doctorName: 'Dr Mensah', revokedByName: null, addenda: [], ...over,
}) as Discharge

function open(permissions: string[], userId = 'u1', path = '/hospitalisation/sejours/a1', roleCodes: string[] = []) {
  vi.mocked(authService).onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: userId } } as never))
    return () => {}
  })
  vi.mocked(authService).loadUserContext.mockResolvedValue({
    userId, displayName: 'Moi', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie', permissions, roleCodes,
  })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  admissions.getAdmission.mockResolvedValue(stay())
  service.getStayRecord.mockResolvedValue({ visits: [visit()], notes: [note()], discharges: [] })
})

describe('aides', () => {
  it('saisie possible pendant le séjour et 24 h après', () => {
    const now = Date.parse('2026-12-24T09:00:00Z')
    expect(canStillWrite({ status: 'ADMITTED', updated_at: '2026-01-01T00:00:00Z' }, now)).toBe(true)
    expect(canStillWrite({ status: 'DISCHARGED', updated_at: '2026-12-23T10:00:00Z' }, now)).toBe(true)
    expect(canStillWrite({ status: 'DISCHARGED', updated_at: '2026-12-23T08:00:00Z' }, now)).toBe(false)
    expect(canStillWrite({ status: 'REQUESTED', updated_at: '2026-12-24T08:59:00Z' }, now)).toBe(false)
  })
  it('heure d’installation corrigible 48 h après la première saisie', () => {
    const now = Date.parse('2026-12-24T09:00:00Z')
    const first = { status: 'ENDED', start_at: '2026-12-20T09:00:00Z', created_at: '2026-12-20T09:00:00Z' }
    const second = { status: 'ACTIVE', start_at: '2026-12-24T08:00:00Z', created_at: '2026-12-24T08:00:00Z' }
    expect(canCorrectTime([second, first], now)).toBe(false)
    expect(canCorrectTime([second, { ...first, status: 'CANCELLED' }], now)).toBe(true)
    expect(canCorrectTime([], now)).toBe(false)
  })
  it('date complète à l’heure du Bénin', () => {
    expect(formatFullDateTime('2026-12-31T23:30:00Z')).toBe('01/01/2027 à 00:30')
  })
})

describe('visites et transmissions', () => {
  it('le médecin note une visite ; après une coupure, le même envoi garde son identifiant', async () => {
    service.recordVisit.mockRejectedValueOnce(new ServiceError('Une erreur est survenue.')).mockResolvedValueOnce(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Noter une visite' }))
    const form = screen.getByRole('form', { name: 'Nouvelle visite' })
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la visite' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Écrivez vos observations.')
    await userEvent.type(within(form).getByLabelText('Observations'), 'Apyrétique')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la visite' }))
    expect(await within(form).findByText('Une erreur est survenue.')).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la visite' }))
    await waitFor(() => expect(form).not.toBeInTheDocument())
    const [first, second] = service.recordVisit.mock.calls.map((c) => c[0])
    expect(first).toMatchObject({ admissionId: 'a1', observations: 'Apyrétique', plan: '', at: undefined })
    expect(second.requestId).toBe(first.requestId)
  })
  it('une saisie refusée puis corrigée repart avec un nouvel identifiant', async () => {
    service.recordNote.mockRejectedValueOnce(new ServiceError('Heure trop ancienne.', '22023')).mockResolvedValueOnce(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: 'Écrire une transmission' }))
    const form = screen.getByRole('form', { name: 'Nouvelle transmission' })
    await userEvent.type(within(form).getByLabelText('Transmission'), 'Vomit')
    await userEvent.click(within(form).getByLabelText(/Important/))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la transmission' }))
    await within(form).findByText('Heure trop ancienne.')
    await userEvent.type(within(form).getByLabelText('Transmission'), ' encore')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la transmission' }))
    await waitFor(() => expect(service.recordNote).toHaveBeenCalledTimes(2))
    const [first, second] = service.recordNote.mock.calls.map((c) => c[0])
    expect(second).toMatchObject({ content: 'Vomit encore', important: true })
    expect(second.requestId).not.toBe(first.requestId)
  })
  it('l’infirmier lit les visites sans en écrire, et ne signale que ses propres saisies', async () => {
    service.markError.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    expect(await screen.findByText(/Fièvre en baisse/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Noter une visite' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Signaler une erreur' }))
    await userEvent.type(screen.getByLabelText('Motif de l’erreur'), 'Mauvais patient')
    await userEvent.click(screen.getByRole('button', { name: 'Signaler comme erronée' }))
    expect(service.markError.mock.calls[0]).toEqual(['NOTE', { id: 'n1', updatedAt: VERSION }, 'Mauvais patient'])
  })
  it('les transmissions anciennes sont repliées, jamais les importantes', async () => {
    service.getStayRecord.mockResolvedValue({
      visits: [], discharges: [],
      notes: Array.from({ length: 8 }, (_, i) => note({ id: `n${i}`, content: `Note ${i}`, is_important: i === 6 })),
    })
    open(INFIRMIER, 'u9')
    expect(await screen.findByText('Note 6')).toBeInTheDocument()
    expect(screen.queryByText('Note 7')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Voir les 2 plus anciennes' }))
    expect(screen.getByText('Note 7')).toBeInTheDocument()
  })
  it('le patient du séjour devient le patient en cours', async () => {
    open(INFIRMIER, 'u2')
    const panel = await screen.findByText('Patient en cours')
    expect(within(panel.closest('aside') ?? document.body).getAllByText('DOSSOU Jean').length).toBeGreaterThan(0)
  })
  it('allergies : absentes = signalées ; enregistrées avec la version lue', async () => {
    service.setAllergies.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    expect(await screen.findByText('pas encore demandées au patient')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Noter les allergies' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aucune connue' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(service.setAllergies.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, 'Aucune connue'])
  })
})

describe('allergies', () => {
  const allergic = stay({
    allergies: 'Pénicilline',
    allergies_history: [{ text: 'Aucune connue', at: '2026-12-23T09:00:00Z', by: 'Koffi' }, { text: 'Pénicilline', at: '2026-12-23T10:00:00Z', by: 'Estelle' }],
  })
  it('effacer une allergie se confirme ; les saisies précédentes restent lisibles', async () => {
    admissions.getAdmission.mockResolvedValue(allergic)
    service.setAllergies.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    expect(await screen.findByText('Saisies précédentes (1)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Modifier les allergies' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aucune connue' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(service.setAllergies).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Oui, aucune allergie' }))
    expect(service.setAllergies).toHaveBeenCalledTimes(1)
  })
  it('« aucune sauf… » compte comme une allergie', () => {
    expect(['Aucune connue', 'aucune allergie connue', 'Aucune.'].map(isNoAllergy)).toEqual([true, true, true])
    expect(['Aucune sauf pénicilline', 'Pénicilline', 'non demandé'].map(isNoAllergy)).toEqual([false, false, false])
  })
  it('après un conflit, « Reprendre » repart de la dernière version', async () => {
    admissions.getAdmission.mockResolvedValueOnce(stay()).mockResolvedValue(stay({ updated_at: 'V2' }))
    service.setAllergies.mockRejectedValueOnce(new ServiceError('Modifiée entre-temps.', '40001')).mockResolvedValueOnce(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter les allergies' }))
    await userEvent.type(screen.getByLabelText('Allergies connues'), 'Iode')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre avec la dernière version' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(service.setAllergies.mock.calls[1]).toEqual([{ id: 'a1', updatedAt: 'V2' }, 'Iode'])
  })
})

describe('sortie', () => {
  it('consignes écrites puis « décès » : elles ne sont pas signées ; heure relue', async () => {
    service.orderDischarge.mockResolvedValue(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Décider la sortie' }))
    await userEvent.type(await screen.findByLabelText(/^Consignes/), 'Repos')
    await userEvent.selectOptions(screen.getByLabelText('Type de sortie'), 'DECEASED')
    fireEvent.change(screen.getByLabelText('Date et heure du décès'), { target: { value: '2026-12-23T13:00' } })
    await userEvent.type(screen.getByLabelText('Diagnostic de sortie'), 'Choc')
    await userEvent.type(screen.getByLabelText(/^Compte rendu/), 'Décès')
    await userEvent.click(screen.getByRole('button', { name: 'Relire avant de signer' }))
    expect(screen.getByRole('group', { name: 'Relecture' })).toHaveFocus()
    expect(screen.getByText(/décès de DOSSOU Jean, le 23\/12\/2026 à 13:00/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Déclarer le décès et signer' }))
    expect(service.orderDischarge.mock.calls[0][1]).toMatchObject({ type: 'DECEASED', followUp: '', diedAt: '2026-12-23T13:00:00+01:00' })
  })
  it('fermer ne perd pas un compte rendu commencé sans prévenir', async () => {
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Décider la sortie' }))
    await userEvent.type(await screen.findByLabelText(/^Compte rendu/), 'Long texte')
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Continuer la rédaction' }))
    expect(screen.getByLabelText(/^Compte rendu/)).toHaveValue('Long texte')
  })
  it('annuler la sortie et corriger l’heure envoient la version lue', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge()] })
    service.revokeDischarge.mockResolvedValue(undefined)
    service.correctAdmissionTime.mockResolvedValue(undefined)
    open([...MEDECIN, ...INFIRMIER])
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la sortie' }))
    await userEvent.type(await screen.findByLabelText('Motif'), 'Fièvre')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la sortie' }))
    await waitFor(() => expect(service.revokeDischarge.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, 'Fièvre']))
    await userEvent.click(await screen.findByRole('button', { name: 'Corriger l’heure d’installation' }))
    fireEvent.change(await screen.findByLabelText('Vraie heure d’installation'), { target: { value: '2026-12-23T08:30' } })
    await userEvent.type(screen.getByLabelText('Motif de la correction'), 'Saisi après')
    await userEvent.click(screen.getByRole('button', { name: 'Corriger l’heure' }))
    await waitFor(() => expect(service.correctAdmissionTime.mock.calls[0])
      .toEqual([{ id: 'a1', updatedAt: VERSION }, '2026-12-23T08:30:00+01:00', 'Saisi après']))
  })
  it('avenant : un second envoi garde le même identifiant', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGED', discharged_at: '2026-12-24T10:00:00Z' }))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge()] })
    service.addAddendum.mockRejectedValueOnce(new ServiceError('Réseau.')).mockResolvedValueOnce(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un avenant' }))
    await userEvent.type(screen.getByRole('textbox', { name: /^Avenant/ }), 'Culture négative')
    await userEvent.click(screen.getByRole('button', { name: 'Signer l’avenant' }))
    await screen.findByText('Réseau.')
    await userEvent.click(screen.getByRole('button', { name: 'Signer l’avenant' }))
    await waitFor(() => expect(service.addAddendum).toHaveBeenCalledTimes(2))
    const [first, second] = service.addAddendum.mock.calls.map((c) => c[0])
    expect(second).toEqual(first)
    expect(first).toMatchObject({ dischargeId: 'd1', content: 'Culture négative' })
  })
  it('le médecin relit puis signe', async () => {
    service.orderDischarge.mockResolvedValue(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Décider la sortie' }))
    await userEvent.selectOptions(await screen.findByLabelText('Type de sortie'), 'HOME')
    await userEvent.type(screen.getByLabelText('Diagnostic de sortie'), 'Paludisme')
    await userEvent.click(screen.getByRole('button', { name: 'Relire avant de signer' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Rédigez le compte rendu de sortie.')
    await userEvent.type(screen.getByLabelText(/^Compte rendu/), 'Guéri')
    await userEvent.click(screen.getByRole('button', { name: 'Relire avant de signer' }))
    expect(service.orderDischarge).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Signer la sortie' }))
    expect(await screen.findByText(/Sortie décidée et compte rendu signé/)).toBeInTheDocument()
    expect(service.orderDischarge.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION },
      { type: 'HOME', diagnosis: 'Paludisme', summary: 'Guéri', followUp: '', destination: '', diedAt: undefined }])
  })
  it('patient déjà décédé : seul le décès est possible, avec son heure', async () => {
    admissions.getAdmission.mockResolvedValue(stay({}, 'DECEASED'))
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Décider la sortie' }))
    expect(await screen.findByLabelText('Type de sortie')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Relire avant de signer' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez la date et l’heure du décès.')
  })
  it('l’infirmier confirme le départ, sans décider ni annuler la sortie', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge()] })
    service.confirmDeparture.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmer le départ' }))
    await screen.findByRole('heading', { name: 'Confirmer le départ' })
    expect(screen.queryByRole('button', { name: 'Annuler la sortie' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer le départ' }))
    expect(await screen.findByText(/Le lit MED-A est à nettoyer/)).toBeInTheDocument()
    expect(service.confirmDeparture.mock.calls[0]).toEqual([{ id: 'a1', updatedAt: VERSION }, undefined])
  })
  it('décès après une sortie « vivant » : départ bloqué, le médecin doit annuler', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }, 'DECEASED'))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge()] })
    open([...MEDECIN, ...INFIRMIER])
    expect(await screen.findByText(/est décédé après la décision de sortie/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmer le départ' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Annuler la sortie' })).toBeInTheDocument()
  })
  it('un décès signé ne s’annule pas', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }, 'DECEASED'))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge({ discharge_type: 'DECEASED', died_at: '2026-12-24T08:00:00Z' })] })
    open(MEDECIN)
    expect(await screen.findByText('Décès')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler la sortie' })).not.toBeInTheDocument()
  })
  it('compte rendu imprimable avec avenant ; rien à imprimer sans signature', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED', allergies: 'Pénicilline' }))
    service.getStayRecord.mockResolvedValue({
      visits: [], notes: [],
      discharges: [discharge({ addenda: [{ id: 'x', content: 'Hémoculture négative', created_at: '2026-12-25T09:00:00Z', authorName: 'Dr Mensah' }] })],
    })
    open(MEDECIN, 'u1', '/hospitalisation/sejours/a1/compte-rendu')
    expect(await screen.findByText('Hémoculture négative')).toBeInTheDocument()
    expect(screen.getByText('Pénicilline')).toBeInTheDocument()
    expect(screen.getByText(/départ pas encore confirmé/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
  })
  it('sortie annulée : pas de compte rendu à imprimer', async () => {
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [discharge({ status: 'REVOKED', revoke_reason: 'Fièvre' })] })
    open(MEDECIN, 'u1', '/hospitalisation/sejours/a1/compte-rendu')
    expect(await screen.findByText(/rien à imprimer/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
  })
})

describe('décès déclaré par erreur', () => {
  const BUTTON = 'Corriger un décès déclaré par erreur…'
  const dead = () => discharge({ discharge_type: 'DECEASED', died_at: '2026-12-24T08:00:00Z', doctor_id: 'u1' })

  it('l’auteur corrige avant le départ : le séjour continue', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }, 'DECEASED'))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [dead()] })
    service.correctDeath.mockResolvedValue({ still_declared: null })
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: BUTTON }))
    expect(await screen.findByText(/le séjour continue/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Motif de la correction'), 'Mauvais dossier')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(await screen.findByText(/le dossier du patient est de nouveau actif/)).toBeInTheDocument()
    expect(service.correctDeath).toHaveBeenCalledWith({ id: 'a1', updatedAt: VERSION }, expect.objectContaining({ reason: 'Mauvais dossier', outcome: '' }))
  })

  it('patient déjà parti : vraie sortie et nouveau compte rendu demandés au médecin-chef', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGED', discharged_at: '2026-12-24T10:00:00Z' }, 'DECEASED'))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [dead()] })
    open(MEDECIN, 'u2', undefined, ['MEDECIN_CHEF'])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: BUTTON }))
    await user.type(await screen.findByLabelText('Motif de la correction'), 'Erreur')
    await user.selectOptions(screen.getByLabelText('Vrai type de sortie'), 'HOME')
    await user.click(screen.getByRole('button', { name: 'Signer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le diagnostic de sortie.')
    await user.type(screen.getByLabelText('Diagnostic de sortie'), 'Paludisme guéri')
    await user.click(screen.getByRole('button', { name: 'Signer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Rédigez le compte rendu de sortie.')
    expect(service.correctDeath).not.toHaveBeenCalled()
  })

  it('un autre médecin ne voit pas le bouton', async () => {
    admissions.getAdmission.mockResolvedValue(stay({ status: 'DISCHARGE_ORDERED' }, 'DECEASED'))
    service.getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [dead()] })
    open(MEDECIN, 'u2')
    await screen.findByText('Bonne évolution')
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument()
  })
})
