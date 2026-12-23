import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as pharmacyService from '@/modules/pharmacy/services/pharmacyService'
import { asNeededState, asNeededText, canNote, firstDailyTime, formatMinutes, groupOf, needsTime, planRange, scheduleText } from './components/careDisplay'
import * as careService from './services/careService'
import * as hospitalizationService from './services/hospitalizationService'
import * as stayRecordService from './services/stayRecordService'
import type { Admission, AdmissionDetail, CareOrder, CarePlanRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('./services/hospitalizationService', () => ({
  getStayBilling: vi.fn(async () => ({ status: 'NOTHING_DUE' })),  getAdmission: vi.fn(), listServices: vi.fn() }))
vi.mock('./services/stayRecordService', () => ({ getStayRecord: vi.fn(), markError: vi.fn() }))
vi.mock('./services/careService', () => ({
  getCarePlan: vi.fn(), listOrders: vi.fn(), listUnlinked: vi.fn(), prescribeCare: vi.fn(), stopOrder: vi.fn(), performCare: vi.fn(),
}))
vi.mock('@/modules/pharmacy/services/pharmacyService', () => ({
  getAvailability: vi.fn(), listPatientItems: vi.fn(), listServiceItems: vi.fn(), listItemBatches: vi.fn(),
}))

const care = vi.mocked(careService)
const pharmacy = vi.mocked(pharmacyService)
const VERSION = '2026-12-23T09:00:00.123456+00:00'
const BASE = ['patient.view', 'hospitalization.view', 'hospitalization.view_record']
const MEDECIN = [...BASE, 'hospitalization.visit', 'hospitalization.prescribe_care', 'pharmacy.request', 'pharmacy.administer']
const INFIRMIER = [...BASE, 'hospitalization.manage_beds', 'hospitalization.care', 'pharmacy.request', 'pharmacy.administer']
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

function row(over: Partial<CarePlanRow> = {}): CarePlanRow {
  return {
    admission_id: 'a1', admission_number: 'HOS-1', patient_id: 'p1', patient_last_name: 'DOSSOU', patient_first_name: 'Jean', patient_deceased: false,
    allergies: 'Aucune connue', room_code: 'MED-1', bed_code: 'MED-1-A', care_order_id: 'o1', order_status: 'ACTIVE', care_type: 'MEDICATION',
    label: 'Ceftriaxone', product_id: 'pr1', product_name: 'Ceftriaxone 1 g', dose: '2 g', route: 'Intraveineuse', instructions: null,
    schedule_type: 'INTERVAL', as_needed_reason: null, min_interval_minutes: null, max_per_24h: null, prescriber_name: 'Dr Mensah',
    planned_at: inHours(0.2), is_overdue: false, is_closed: false, performance_id: null, outcome: null, performed_at: null, performed_by: null,
    performer_name: null, not_done_reason: null, dose_given: null, result: null, product_source: null, given_products: null, note: null,
    override_reason: null, outside_prescription: false, is_after_death: false, earlier_not_done_reason: null, performance_updated_at: null,
    last_done_at: null, total_count: 1, done_last_24h: 0, start_at: '2026-12-20T08:00:00Z',
    patient_number: 'PAT-2', patient_middle_name: null, patient_gender: 'M', patient_birth_date: '1985-01-01', patient_birth_estimated: false, ...over,
  }
}
const TEMP = { care_order_id: 'o2', care_type: 'MONITORING', label: 'Température', dose: null, route: null, product_id: null } as Partial<CarePlanRow>
const order = (over: Partial<CareOrder> = {}) => ({
  id: 'o1', care_type: 'MEDICATION', label: 'Ceftriaxone', dose: '2 g', route: null, instructions: null, schedule_type: 'INTERVAL', interval_minutes: 720,
  daily_times: null, as_needed_reason: null, min_interval_minutes: null, max_per_24h: null, start_at: '2026-12-23T09:00:00Z', end_at: null,
  status: 'ACTIVE', prescribed_by: 'u1', stopped_at: null, stop_reason: null, updated_at: VERSION, prescriberName: 'Dr Mensah', stoppedByName: null, ...over,
}) as CareOrder

function open(permissions: string[], userId = 'u1', path = '/hospitalisation/sejours/a1') {
  vi.mocked(authService).onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: userId } } as never))
    return () => {}
  })
  vi.mocked(authService).loadUserContext.mockResolvedValue({
    userId, displayName: 'Moi', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique', permissions,
  })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(hospitalizationService).getAdmission.mockResolvedValue({
    admission: {
      id: 'a1', facility_id: 'f1', patient_id: 'p1', admission_number: 'HOS-1', status: 'ADMITTED', admission_type: 'URGENT', service_id: 's1',
      attending_doctor_id: 'u1', reason: 'x', notes: null, requested_at: '2026-12-23T08:00:00Z', admitted_at: '2026-12-23T09:00:00Z',
      discharged_at: null, allergies: 'Aucune connue', allergies_history: [], updated_at: VERSION,
    } as unknown as Admission,
    patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Jean', middle_name: null, patient_number: 'PAT-2', gender: 'M', birth_date: '1985-01-01',
               birth_date_is_estimated: false, status: 'ACTIVE', phone: null },
    facility: null, serviceName: 'Médecine', reservedBedCode: null, doctorName: 'Dr Mensah', requesterName: 'Dr Mensah', cancelledByName: null, beds: [],
  } as AdmissionDetail)
  vi.mocked(hospitalizationService).listServices.mockResolvedValue([{ id: 's1', name: 'Médecine' }, { id: 's2', name: 'Chirurgie' }])
  vi.mocked(stayRecordService).getStayRecord.mockResolvedValue({ visits: [], notes: [], discharges: [] })
  care.getCarePlan.mockResolvedValue([row()])
  care.listOrders.mockResolvedValue([order()])
  care.listUnlinked.mockResolvedValue([])
  pharmacy.getAvailability.mockResolvedValue([{ product_id: 'pr1', name: 'Ceftriaxone 1 g', category: 'MEDICATION', quantity_available: 0 } as never])
  pharmacy.listPatientItems.mockResolvedValue([{ request_item_id: 'i1', product_id: 'pr1', product_name: 'Ceftriaxone 1 g', dispensing_unit: 'flacon', remaining: 4 } as never])
  pharmacy.listServiceItems.mockResolvedValue([])
  pharmacy.listItemBatches.mockResolvedValue([{ batch_id: 'b1', batch_number: 'L1', expiry_date: '2027-01-01', remaining: 4 }])
})

describe('aides', () => {
  it('dit la prescription en une phrase', () => {
    expect(scheduleText(order())).toBe('toutes les 12 heures')
    expect(scheduleText(order({ schedule_type: 'DAILY_TIMES', daily_times: ['08:00:00', '20:00:00'] }))).toBe('chaque jour à 08:00, 20:00')
    expect(asNeededText({ as_needed_reason: 'fièvre', min_interval_minutes: 360, max_per_24h: 4 }))
      .toBe('si besoin : fièvre (au moins 6 heures entre deux, 4 fois au plus en 24 heures)')
    expect([45, 60, 90, 1440, 2880].map(formatMinutes)).toEqual(['45 minutes', '1 heure', '1 heure 30', '24 heures', '2 jours'])
  })
  it('range le plan et sait ce qui peut se noter', () => {
    const now = Date.parse('2026-12-23T12:00:00Z')
    expect(canNote({ planned_at: '2026-12-23T16:00:00Z' }, now)).toBe(true)
    expect(canNote({ planned_at: '2026-12-23T16:01:00Z' }, now)).toBe(false)
    expect(needsTime({ planned_at: '2026-12-23T10:59:00Z', is_closed: false, patient_deceased: false }, now)).toBe(true)
    expect(needsTime({ planned_at: null, is_closed: false, patient_deceased: false }, now)).toBe(false)
    expect(needsTime({ planned_at: null, is_closed: true, patient_deceased: false }, now)).toBe(true)
    const at = (planned_at: string | null, over: Partial<CarePlanRow> = {}) => groupOf(row({ planned_at, ...over }), now)
    expect(at('2026-12-23T11:29:00Z')).toBe('overdue')
    expect(at('2026-12-23T11:31:00Z')).toBe('now')
    expect(at('2026-12-23T13:01:00Z')).toBe('later')
    expect(at(null)).toBe('asNeeded')
    // Une dose oubliée d'avant l'arrêt n'est plus « en retard » : elle ne doit pas être donnée.
    expect(at('2026-12-23T08:00:00Z', { order_status: 'STOPPED' })).toBe('stopped')
    expect(at('2026-12-23T08:00:00Z', { patient_deceased: true })).toBe('stopped')
    expect(at('2026-12-23T08:00:00Z', { performance_id: 'x' })).toBe('noted')
    expect(planRange('now', now)).toEqual({ from: '2026-12-23T00:00:00.000Z', to: '2026-12-24T00:00:00.000Z' })
  })
})

describe('si besoin et première dose', () => {
  const now = Date.parse('2026-12-23T19:00:00Z')
  const r = { start_at: '2026-12-23T08:00:00Z', last_done_at: '2026-12-23T15:57:00Z', min_interval_minutes: 360, max_per_24h: 4, done_last_24h: 2 }
  it('dit avant de donner si c’est possible', () => {
    expect(asNeededState(r, now)).toEqual({ ok: false, text: 'Pas avant le 23/12 22:57 · 2 fois sur 4 en 24 heures' })
    expect(asNeededState({ ...r, last_done_at: null, done_last_24h: 0 }, now)).toEqual({ ok: true, text: 'Possible maintenant · 0 fois sur 4 en 24 heures' })
    expect(asNeededState({ ...r, done_last_24h: 4 }, now).text).toMatch(/^Maximum atteint/)
    expect(asNeededState({ ...r, start_at: '2026-12-23T20:00:00Z' }, now).text).toMatch(/début de la prescription/)
  })
  it('première heure fixe après le début, à l’heure du Bénin', () => {
    const times = ['06:00', '14:00', '22:00']
    expect(firstDailyTime(times, '2026-12-23T13:30:00Z')).toBe('2026-12-23T21:00:00.000Z')
    expect(firstDailyTime(times, '2026-12-23T23:30:00Z')).toBe('2026-12-24T05:00:00.000Z')
  })
})

describe('prescrire', () => {
  it('le produit donne son nom ; le doublon se confirme avec le même envoi', async () => {
    care.prescribeCare.mockRejectedValueOnce(new ServiceError('Ce médicament est déjà prescrit.', '22023', 'CONFIRM_DUPLICATE')).mockResolvedValueOnce(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Prescrire un soin' }))
    const form = screen.getByRole('form', { name: 'Prescription' })
    await userEvent.selectOptions(within(form).getByLabelText('Type de soin'), 'MEDICATION')
    await within(form).findByRole('option', { name: 'Ceftriaxone 1 g (plus en stock)' })
    await userEvent.selectOptions(within(form).getByLabelText(/^Produit de la pharmacie/), 'pr1')
    expect(within(form).getByLabelText('Médicament')).toHaveValue('Ceftriaxone 1 g')
    await userEvent.selectOptions(within(form).getByLabelText('Quand'), 'DAILY_TIMES')
    await userEvent.click(within(form).getByRole('button', { name: '2 fois' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Prescrire' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Indiquez la dose.')
    await userEvent.type(within(form).getByLabelText('Dose à chaque fois'), '1')
    await userEvent.type(within(form).getByLabelText('Voie'), 'Intraveineuse')
    await userEvent.click(within(form).getByRole('button', { name: 'Prescrire' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Écrivez l’unité de la dose')
    await userEvent.type(within(form).getByLabelText('Dose à chaque fois'), ' g')
    expect(within(form).getByText(/^Première fois/)).toBeInTheDocument()
    expect(within(form).getByText('Ceftriaxone 1 g, 1 g, Intraveineuse, chaque jour à 08:00, 20:00')).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Prescrire' }))
    await userEvent.click(await within(form).findByRole('button', { name: /prescrire quand même/ }))
    expect(await screen.findByText(/il est dans le plan de soins/)).toBeInTheDocument()
    const [first, second] = care.prescribeCare.mock.calls.map((c) => c[0])
    expect(first).toMatchObject({ type: 'MEDICATION', productId: 'pr1', dose: '1 g', dailyTimes: ['08:00', '20:00'], confirmDuplicate: false })
    expect(second).toEqual({ ...first, confirmDuplicate: true })
  })
  it('médicament si besoin : délai obligatoire, converti en minutes', async () => {
    care.prescribeCare.mockResolvedValue(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Prescrire un soin' }))
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'MEDICATION')
    await userEvent.type(screen.getByLabelText('Médicament'), 'Paracétamol')
    await userEvent.type(screen.getByLabelText('Dose à chaque fois'), '1 g')
    await userEvent.type(screen.getByLabelText('Voie'), 'Par la bouche')
    await userEvent.selectOptions(screen.getByLabelText('Quand'), 'AS_NEEDED')
    await userEvent.type(screen.getByLabelText('Dans quel cas'), 'douleur')
    await userEvent.click(screen.getByRole('button', { name: 'Prescrire' }))
    expect(screen.getByText(/indiquez le délai minimum/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/^Délai minimum/), '1,5')
    await userEvent.click(screen.getByRole('button', { name: 'Prescrire' }))
    await waitFor(() => expect(care.prescribeCare).toHaveBeenCalled())
    expect(care.prescribeCare.mock.calls[0][0]).toMatchObject({ schedule: 'AS_NEEDED', minIntervalMinutes: 90, productId: undefined, maxPer24h: undefined })
  })
  it('changer le type de soin retire le produit choisi', async () => {
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Prescrire un soin' }))
    expect(screen.getByText('Déjà prescrits : Ceftriaxone 2 g.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'MEDICATION')
    await screen.findByRole('option', { name: /plus en stock/ })
    await userEvent.selectOptions(screen.getByLabelText(/^Produit de la pharmacie/), 'pr1')
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'DRESSING')
    expect(screen.getByLabelText('Soin à faire')).toHaveValue('')
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'MEDICATION')
    expect(screen.getByLabelText(/^Produit de la pharmacie/)).toHaveValue('')
  })
  it('arrêter demande un motif ; l’infirmier ne prescrit ni n’arrête', async () => {
    care.stopOrder.mockResolvedValue(undefined)
    open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Arrêter : Ceftriaxone' }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Terminé')
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter ce soin' }))
    expect(care.stopOrder.mock.calls[0]).toEqual([{ id: 'o1', updatedAt: VERSION }, 'Terminé', false])
  })
  it('l’infirmier lit les prescriptions seulement', async () => {
    open(INFIRMIER, 'u2')
    expect(await screen.findByText(/toutes les 12 heures/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arrêter|Prescrire/ })).not.toBeInTheDocument()
  })
})

describe('noter un soin', () => {
  it('médicament remis : quantité déduite, heure prévue renvoyée telle quelle', async () => {
    const planned = inHours(0.2).replace('Z', '+00:00')
    care.getCarePlan.mockResolvedValue([row({ planned_at: planned })])
    care.performCare.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Ceftriaxone/ }))
    const form = screen.getByRole('form', { name: 'Noter : Ceftriaxone' })
    await within(form).findByRole('option', { name: /^Produit prescrit — Remis pour ce patient/ })
    expect(within(form).getByText(/DOSSOU Jean/).parentElement).toHaveTextContent('DOSSOU Jean · Masculin, 41 ans · PAT-2 · lit MED-1-A')
    // Le seul produit prescrit remis à ce patient est proposé ; la quantité reste à écrire.
    expect(within(form).getByLabelText('Produit utilisé')).toHaveValue('item:i1')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Indiquez la quantité utilisée (flacon).')
    await userEvent.type(within(form).getByLabelText('Quantité (flacon)'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(await screen.findByText('Noté : Ceftriaxone, DOSSOU Jean.')).toBeInTheDocument()
    expect(care.performCare.mock.calls[0][0]).toMatchObject({
      orderId: 'o1', outcome: 'DONE', plannedAt: planned, performedAt: undefined, doseGiven: '2 g', products: [{ item_id: 'i1', quantity: 2 }],
    })
  })
  it('écart : le motif reste affiché, l’explication part dans un nouvel envoi', async () => {
    care.performCare.mockRejectedValueOnce(new ServiceError('Attention : l’heure du soin est loin de l’heure prévue.', '22023', 'OVERRIDE_REASON'))
      .mockResolvedValueOnce(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Ceftriaxone/ }))
    await screen.findByRole('option', { name: /Remis pour ce patient/ })
    await userEvent.selectOptions(screen.getByLabelText('Produit utilisé'), 'PATIENT')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await userEvent.type(await screen.findByLabelText(/^Explication de l’écart/), 'Patient au bloc')
    expect(screen.getByText(/loin de l’heure prévue/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await waitFor(() => expect(care.performCare).toHaveBeenCalledTimes(2))
    const [first, second] = care.performCare.mock.calls.map((c) => c[0])
    expect(first.overrideReason).toBeUndefined()
    expect(second).toMatchObject({ overrideReason: 'Patient au bloc', source: 'PATIENT', products: [] })
    expect(second.requestId).not.toBe(first.requestId)
  })
  it('le plan relu ne vide pas la saisie, même quand le soin devient en retard ou disparaît', async () => {
    // La base refuse l'écart et tout est relu : entre-temps le soin est passé en retard.
    const planned = inHours(0)
    care.getCarePlan.mockResolvedValueOnce([row({ planned_at: planned })])
      .mockResolvedValueOnce([row({ planned_at: planned, is_overdue: true, order_status: 'STOPPED' })]).mockResolvedValue([])
    care.performCare.mockRejectedValue(new ServiceError('Attention : le médecin avait arrêté ce soin.', '22023', 'OVERRIDE_REASON'))
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Ceftriaxone/ }))
    await screen.findByRole('option', { name: /Remis pour ce patient/ })
    await userEvent.selectOptions(screen.getByLabelText('Produit utilisé'), 'PATIENT')
    await userEvent.type(screen.getByLabelText('Remarque (facultatif)'), 'Bien toléré')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await screen.findByLabelText(/^Explication de l’écart/)
    expect((await screen.findAllByText(/ARRÊTÉ : ne pas donner/)).length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Remarque (facultatif)')).toHaveValue('Bien toléré')
    await userEvent.type(screen.getByLabelText(/^Explication de l’écart/), 'Donné avant l’arrêt')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(await screen.findByText(/Cette ligne a changé pendant votre saisie/)).toBeInTheDocument()
    expect(screen.getByLabelText('Remarque (facultatif)')).toHaveValue('Bien toléré')
  })
  it('soin arrêté : plus en retard, et pas de choix « pas fait »', async () => {
    care.getCarePlan.mockResolvedValue([row({ planned_at: inHours(-2), is_overdue: true, order_status: 'STOPPED', is_closed: true })])
    open(INFIRMIER, 'u2')
    expect(await screen.findByText('Arrêtés (1)')).toBeInTheDocument()
    expect(screen.queryByText(/^En retard/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Noter : Ceftriaxone/ }))
    expect(screen.queryByLabelText('Pas fait')).not.toBeInTheDocument()
  })
  it('pansement : un produit utilisé peut être ajouté', async () => {
    care.getCarePlan.mockResolvedValue([row({ care_type: 'DRESSING', label: 'Pansement', dose: null, route: null, product_id: null })])
    care.performCare.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Pansement/ }))
    await userEvent.click(screen.getByRole('button', { name: /^Ajouter un produit utilisé/ }))
    await screen.findByRole('option', { name: /Remis pour ce patient/ })
    await userEvent.selectOptions(screen.getByLabelText('Produit utilisé'), 'item:i1')
    await userEvent.type(screen.getByLabelText('Quantité (flacon)'), '1')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await waitFor(() => expect(care.performCare.mock.calls[0][0]).toMatchObject({ products: [{ item_id: 'i1', quantity: 1 }], doseGiven: undefined }))
  })
  it('déjà noté dans la pharmacie : signalé, puis rattaché sans nouvelle heure', async () => {
    care.listUnlinked.mockResolvedValue([{ administration_id: 'ad1', product_id: 'pr1', product_name: 'Ceftriaxone 1 g', batch_number: 'L1', quantity: 2,
                                            administered_at: inHours(-1), administered_by_name: 'Estelle', note: null }])
    care.performCare.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    expect(await screen.findByText(/Vérifiez avant de redonner/)).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Ceftriaxone/ }))
    await screen.findByRole('option', { name: /Déjà noté dans la pharmacie/ })
    await userEvent.selectOptions(screen.getByLabelText('Produit utilisé'), 'link:ad1')
    expect(screen.queryByLabelText(/^Heure du soin/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await waitFor(() => expect(care.performCare.mock.calls[0][0].products).toEqual([{ administration_id: 'ad1' }]))
  })
  it('surveillance en retard : résultat et heure réelle obligatoires', async () => {
    care.getCarePlan.mockResolvedValue([row({ ...TEMP, planned_at: inHours(-3), is_overdue: true })])
    care.performCare.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    expect(await screen.findByText('En retard (1)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Noter : Température/ }))
    await userEvent.type(screen.getByLabelText('Résultat relevé'), '38,2 °C')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(screen.getByText('Indiquez l’heure à laquelle le soin a été fait.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Heure réelle du soin'), { target: { value: '2026-12-23T10:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await waitFor(() => expect(care.performCare.mock.calls[0][0]).toMatchObject({ result: '38,2 °C', performedAt: '2026-12-23T10:00:00+01:00' }))
  })
  it('pas fait : motif obligatoire', async () => {
    care.performCare.mockResolvedValue(undefined)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : Ceftriaxone/ }))
    await userEvent.click(screen.getByLabelText('Pas fait'))
    await userEvent.type(screen.getByLabelText(/^Pourquoi/), 'Refus')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer : pas fait' }))
    await waitFor(() => expect(care.performCare.mock.calls[0][0]).toMatchObject({ outcome: 'NOT_DONE', notDoneReason: 'Refus' }))
    expect(care.performCare.mock.calls[0][0].products).toBeUndefined()
  })
  it('le médecin lit le plan sans noter ; un soin fait montre l’écart', async () => {
    care.getCarePlan.mockResolvedValue([row({ performance_id: 'x', outcome: 'DONE', performed_at: inHours(-1), performed_by: 'u2', performer_name: 'Estelle', dose_given: '1 g',
                                              override_reason: 'Autre produit', outside_prescription: true, performance_updated_at: VERSION })])
    open(MEDECIN)
    expect(await screen.findByText(/Donné hors prescription : Autre produit/)).toBeInTheDocument()
    expect(screen.getByText(/donné 1 g, prescrit 2 g/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Noter : / })).not.toBeInTheDocument()
  })
})

describe('plan du service', () => {
  it('premier service par défaut, patient et allergie sur chaque ligne', async () => {
    care.getCarePlan.mockResolvedValue([row({ allergies: 'Pénicilline' })])
    open(INFIRMIER, 'u2', '/hospitalisation/plan-de-soins')
    expect(await screen.findByRole('link', { name: 'DOSSOU Jean' })).toHaveAttribute('href', '/hospitalisation/sejours/a1')
    expect(screen.getByText('Allergie : Pénicilline')).toBeInTheDocument()
    expect(care.getCarePlan.mock.calls[0][0]).toMatchObject({ facilityId: 'f1', serviceId: 's1' })
    await userEvent.selectOptions(screen.getByLabelText('Service'), 's2')
    await waitFor(() => expect(care.getCarePlan.mock.lastCall?.[0]).toMatchObject({ serviceId: 's2' }))
    expect(localStorage.getItem('sigap.plan-de-soins.service')).toBe('s2')
  })
  it('homonymes et allergies pas demandées : signalés', async () => {
    care.getCarePlan.mockResolvedValue([row({ allergies: null }), row({ patient_id: 'p9', patient_number: 'PAT-9', care_order_id: 'o9', admission_id: 'a9' })])
    open(INFIRMIER, 'u2', '/hospitalisation/plan-de-soins')
    expect(await screen.findByText('Homonyme : PAT-9')).toBeInTheDocument()
    expect(screen.getByText('Homonyme : PAT-2')).toBeInTheDocument()
    expect(screen.getByText('Allergies pas demandées')).toBeInTheDocument()
  })
  it('liste coupée : dite clairement', async () => {
    care.getCarePlan.mockResolvedValue([row({ total_count: 1200 })])
    open(INFIRMIER, 'u2', '/hospitalisation/plan-de-soins')
    expect(await screen.findByText(/Liste coupée : 1 lignes sur 1200/)).toBeInTheDocument()
  })
})
