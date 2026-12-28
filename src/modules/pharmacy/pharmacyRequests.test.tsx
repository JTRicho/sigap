import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import { checkRequestLines } from './components/pharmacyChecks'
import * as pharmacyService from './services/pharmacyService'
import type { AvailabilityRow, PharmacyRequest, RequestDetail, RequestItem } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    getStock: vi.fn(), getAvailability: vi.fn(), listCareServices: vi.fn(), listRequests: vi.fn(), listPatientRequests: vi.fn(),
    getRequest: vi.fn(), submitRequest: vi.fn(), updateRequest: vi.fn(), cancelRequest: vi.fn(),
    listReceivers: vi.fn(), reviewRequest: vi.fn(), serveRequest: vi.fn(), closeRequest: vi.fn(), listItemBatches: vi.fn(), recordReturn: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)
const patients = vi.mocked(patientService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MEDECIN: UserContext = { ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'pharmacy.request'] }
const PHARMACIEN: UserContext = {
  ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien', permissions: ['patient.view', 'pharmacy.view', 'pharmacy.dispense'],
}

const AVAILABLE: AvailabilityRow[] = [
  { product_id: 'p-amox', code: 'AMOX-500', name: 'Amoxicilline 500 mg', category: 'MEDICATION', inn: 'amoxicilline', form: 'gélule',
    strength: '500 mg', dispensing_unit: 'gélule', requires_prescription: true, quantity_available: 30 },
  { product_id: 'p-para', code: 'PARA-500', name: 'Paracétamol 500 mg', category: 'MEDICATION', inn: 'paracétamol', form: 'comprimé',
    strength: '500 mg', dispensing_unit: 'comprimé', requires_prescription: false, quantity_available: 3400 },
]

const PATIENT = { id: 'pat1', last_name: 'Hounkpè', first_name: 'Aïcha', patient_number: 'PAT-2026-000001' }

function request(over: Partial<PharmacyRequest>): PharmacyRequest {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', request_number: 'DMP-2026-000001', service_id: 's-cons', requested_by: 'u-med',
    requested_at: '2026-12-20T17:26:00Z', priority: 'NORMAL', reason: 'Antibiothérapie', patient_id: 'pat1', encounter_id: null,
    surgery_id: null, delivery_id: null, care_id: null, status: 'SUBMITTED', reviewed_by: null, reviewed_at: null, review_note: null, closed_by: null,
    closed_at: null, close_reason: null, request_id: null, created_at: '', created_by: null, updated_at: '2026-12-20T17:26:00.123Z',
    updated_by: null, service_name: 'Consultations', requested_by_name: 'Dr Mensah', reviewed_by_name: null, closed_by_name: null,
    patient: PATIENT, item_count: 1,
    ...over,
  }
}

function item(over: Partial<RequestItem>): RequestItem {
  return {
    id: 'i1', organization_id: 'o1', request_id: 'r1', line_no: 1, product_id: 'p-amox', quantity_requested: 21, quantity_authorized: null,
    quantity_served: 0, decision: 'PENDING', decision_note: null, note: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
    product_name: 'Amoxicilline 500 mg', product_code: 'AMOX-500', dispensing_unit: 'gélule',
    ...over,
  }
}

function detail(over: Partial<PharmacyRequest> = {}, items: RequestItem[] = [item({})]): RequestDetail {
  return { request: request(over), items, handovers: [], returns: [] }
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
  service.getStock.mockResolvedValue([])
  service.getAvailability.mockResolvedValue(AVAILABLE)
  service.listCareServices.mockResolvedValue([{ id: 's-cons', name: 'Consultations' }, { id: 's-bloc', name: 'Bloc opératoire' }])
  service.listRequests.mockResolvedValue([request({}), request({ id: 'r2', request_number: 'DMP-2026-000002', patient: null, patient_id: null, priority: 'URGENT' })])
  service.listPatientRequests.mockResolvedValue([request({})])
  service.getRequest.mockResolvedValue(detail())
  service.submitRequest.mockResolvedValue(request({ id: 'r-new' }))
  service.updateRequest.mockResolvedValue(request({}))
  service.cancelRequest.mockResolvedValue(undefined)
  service.listReceivers.mockResolvedValue([{ user_id: 'u-as', display_name: 'Koffi Aide-soignant', roles: 'Aide-soignant' }])
  service.reviewRequest.mockResolvedValue(request({ status: 'APPROVED' }))
  service.serveRequest.mockResolvedValue({ id: 'h1' } as never)
  service.closeRequest.mockResolvedValue(undefined)
  service.listItemBatches.mockResolvedValue([{ batch_id: 'b1', batch_number: 'AMOX-L1', expiry_date: '2028-05-03', remaining: 10 }])
  service.recordReturn.mockResolvedValue({ id: 'rt1', return_number: 'RET-2026-000001' } as never)
  patients.getPatient.mockResolvedValue({ patient: { ...PATIENT, status: 'ACTIVE' } } as never)
})

describe('contrôles de la demande', () => {
  const line = { key: 'a', productId: 'p-amox', quantity: '21', note: '' }
  it('refuse ce que la base refuserait', () => {
    expect(checkRequestLines([line], AVAILABLE)).toBeNull()
    expect(checkRequestLines([], AVAILABLE)).toMatch(/au moins un produit/)
    expect(checkRequestLines([{ ...line, productId: '' }], AVAILABLE)).toMatch(/choisissez le produit/)
    expect(checkRequestLines([{ ...line, quantity: '0' }], AVAILABLE)).toMatch(/entre 1 et 100 000/)
    expect(checkRequestLines([line, { ...line, key: 'b' }], AVAILABLE)).toMatch(/deux fois/)
  })
})

describe('demandes des services', () => {
  it('le médecin arrive sur ses demandes, les urgentes signalées', async () => {
    loginAs(MEDECIN)
    const router = renderAt('/pharmacie')
    expect(await screen.findByRole('link', { name: 'DMP-2026-000002' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/demandes')
    expect(screen.getByText('Urgent')).toBeInTheDocument()
    expect(screen.getByText('Le service')).toBeInTheDocument()
    expect(screen.queryByLabelText('Seulement mes demandes')).not.toBeInTheDocument()
    expect(service.getStock).not.toHaveBeenCalled()
    expect(service.listRequests.mock.calls[0][0]).toMatchObject({ facilityId: 'f1', open: true, mineOnly: MEDECIN.userId })
  })

  it('le médecin ne voit ni le stock ni les fournisseurs', async () => {
    loginAs(MEDECIN)
    renderAt('/pharmacie/fournisseurs')
    expect(await screen.findByText(/ne donne pas accès aux fournisseurs de la pharmacie/)).toBeInTheDocument()
  })

  it('demande pour un patient depuis son dossier', async () => {
    loginAs(MEDECIN)
    const router = renderAt('/pharmacie/demandes/nouvelle?patient=pat1&intervention=sur1&retour=%2Fbloc%2Fsur1')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande' })
    expect(form).toHaveTextContent('Pour le patient HOUNKPÈ Aïcha (PAT-2026-000001), pour son intervention.')
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's-bloc')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Antibioprophylaxie')
    const l1 = within(form).getByRole('group', { name: 'Produit 1' })
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-amox')
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '40')
    expect(l1).toHaveTextContent('Disponible à la pharmacie : 30 gélules')
    expect(l1).toHaveTextContent('plus que le disponible')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/demandes/r-new'))
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', serviceId: 's-bloc', reason: 'Antibioprophylaxie', priority: 'NORMAL', patientId: 'pat1', surgeryId: 'sur1',
      encounterId: null, deliveryId: null, lines: [{ productId: 'p-amox', quantity: 40, note: '' }],
    })
  })

  it('articles d’un soin du plan de soins : motif proposé et soin envoyé', async () => {
    loginAs(MEDECIN)
    const router = renderAt('/pharmacie/demandes/nouvelle?patient=pat1&soin=k1&soinLibelle=Pansement%20du%20genou&retour=%2Ffeuille-de-soins%2Fpat1')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande' })
    expect(form).toHaveTextContent('Pour le patient HOUNKPÈ Aïcha (PAT-2026-000001), pour le soin Pansement du genou.')
    expect(within(form).getByLabelText('Motif')).toHaveValue('Articles pour le soin : Pansement du genou')
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's-cons')
    const l1 = within(form).getByRole('group', { name: 'Produit 1' })
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-para')
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/demandes/r-new'))
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({
      patientId: 'pat1', careId: 'k1', surgeryId: null, deliveryId: null, reason: 'Articles pour le soin : Pansement du genou',
      lines: [{ productId: 'p-para', quantity: 2, note: '' }],
    })
  })

  it('demande générale : contrôles avant l’envoi, puis refus de la base affiché', async () => {
    loginAs(MEDECIN)
    service.submitRequest.mockRejectedValue(new ServiceError('Ligne 1 (Amoxicilline 500 mg) : ce produit est suspendu, il ne se demande plus.', '22023'))
    renderAt('/pharmacie/demandes/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande' })
    expect(form).toHaveTextContent('Demande générale du service')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez le service')
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's-cons')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Réapprovisionnement')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('choisissez le produit')
    const l1 = within(form).getByRole('group', { name: 'Produit 1' })
    // Une demande du service montre les consommables ; les médicaments s'ajoutent sur demande.
    expect(l1).toHaveTextContent('Cochez « Montrer aussi les médicaments »')
    await userEvent.click(within(form).getByLabelText(/Montrer aussi les médicaments/))
    await userEvent.type(within(l1).getByLabelText('Chercher'), 'parac')
    expect(within(within(l1).getByLabelText('Produit')).queryByRole('option', { name: /Amoxicilline/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-para')
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '100')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('suspendu')
    const first = service.submitRequest.mock.calls[0][0].requestId
    await userEvent.clear(within(l1).getByLabelText(/^Quantité/))
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '90')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalledTimes(2))
    // Après un refus, une saisie modifiée repart avec un nouvel identifiant.
    expect(service.submitRequest.mock.calls[1][0].requestId).not.toBe(first)
    expect(service.submitRequest.mock.calls[1][0]).toMatchObject({ patientId: null, lines: [{ productId: 'p-para', quantity: 90 }] })
  })

  it('chaque produit ajouté se replie sur un résumé, et se rouvre pour être modifié', async () => {
    loginAs(MEDECIN)
    renderAt('/pharmacie/demandes/nouvelle?patient=pat1')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande' })
    const line = (n: number) => within(within(form).getByRole('group', { name: `Produit ${n}` }))
    const add = () => userEvent.click(within(form).getByRole('button', { name: 'Ajouter à la demande' }))
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's-cons')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Soins')
    await add()
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez le produit.')
    await userEvent.selectOptions(line(1).getByLabelText('Produit'), 'p-amox')
    // Entrée valide le produit, sans envoyer la demande.
    await userEvent.type(line(1).getByLabelText(/^Quantité/), '40{Enter}')
    expect(service.submitRequest).not.toHaveBeenCalled()
    expect(within(form).queryByRole('group', { name: 'Produit 1' })).not.toBeInTheDocument()
    expect(form).toHaveTextContent('1. Amoxicilline 500 mg : 40 gélules')
    expect(form).toHaveTextContent('Disponible à la pharmacie : 30 gélules. Le pharmacien pourra n’en servir qu’une partie.')

    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un produit' }))
    await userEvent.selectOptions(line(2).getByLabelText('Produit'), 'p-amox')
    await userEvent.type(line(2).getByLabelText(/^Quantité/), '5')
    await add()
    expect(within(form).getByRole('alert')).toHaveTextContent('Ce produit figure deux fois')
    await userEvent.selectOptions(line(2).getByLabelText('Produit'), 'p-para')
    await add()
    await userEvent.click(within(form).getByRole('button', { name: 'Modifier le produit 1' }))
    await userEvent.clear(line(1).getByLabelText(/^Quantité/))
    await userEvent.type(line(1).getByLabelText(/^Quantité/), '20')
    await userEvent.click(within(form).getByRole('button', { name: 'Valider la modification' }))
    expect(form).toHaveTextContent('1. Amoxicilline 500 mg : 20 gélules')
    // Une ligne ouverte par erreur et laissée vide ne gêne pas l'envoi.
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un produit' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalledTimes(1))
    expect(service.submitRequest.mock.calls[0][0].lines).toEqual([
      { productId: 'p-amox', quantity: 20, note: '' }, { productId: 'p-para', quantity: 5, note: '' },
    ])
  })

  it('le demandeur revoit sa demande après une demande de modification', async () => {
    loginAs(MEDECIN)
    service.getRequest.mockResolvedValue(detail({ status: 'CHANGES_REQUESTED', review_note: 'Réduisez à 14 gélules', reviewed_by_name: 'Dr Agossou' }))
    renderAt('/pharmacie/demandes/r1')
    expect(await screen.findByText(/vous demande de revoir cette demande/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Modifier la demande' }))
    const form = await screen.findByRole('form', { name: 'Modifier la demande' })
    expect(form).toHaveTextContent('Réduisez à 14 gélules')
    // Les produits déjà demandés arrivent repliés.
    expect(form).toHaveTextContent('1. Amoxicilline 500 mg : 21 gélules')
    await userEvent.click(within(form).getByRole('button', { name: 'Modifier le produit 1' }))
    const qty = within(within(form).getByRole('group', { name: 'Produit 1' })).getByLabelText(/^Quantité/)
    expect(qty).toHaveValue('21')
    await userEvent.clear(qty)
    await userEvent.type(qty, '14')
    await userEvent.click(within(form).getByRole('button', { name: 'Renvoyer la demande' }))
    await waitFor(() => expect(service.updateRequest).toHaveBeenCalled())
    expect(service.updateRequest.mock.calls[0][0]).toMatchObject({
      id: 'r1', reason: 'Antibiothérapie', priority: 'NORMAL', expectedUpdatedAt: '2026-12-20T17:26:00.123Z',
      lines: [{ productId: 'p-amox', quantity: 14 }],
    })
  })

  it('une demande déjà examinée ne se modifie plus', async () => {
    loginAs(MEDECIN)
    service.getRequest.mockResolvedValue(detail({ status: 'APPROVED' }))
    renderAt('/pharmacie/demandes/r1/modifier')
    expect(await screen.findByText('Cette demande ne se modifie plus (état : Validée, à servir).')).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('un produit devenu indisponible est nommé à l’envoi', async () => {
    loginAs(MEDECIN)
    service.getRequest.mockResolvedValue(detail({}, [item({ product_id: 'p-old', product_name: 'Ancien sirop' })]))
    renderAt('/pharmacie/demandes/r1/modifier')
    const form = await screen.findByRole('form', { name: 'Modifier la demande' })
    expect(form).toHaveTextContent('Ce produit n’est plus disponible à la demande, retirez-le.')
    await userEvent.click(within(form).getByRole('button', { name: 'Renvoyer la demande' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ligne 1 (Ancien sirop) : ce produit n’est plus disponible')
    expect(service.updateRequest).not.toHaveBeenCalled()
  })

  it('le demandeur annule avec un motif ; décisions et quantités affichées', async () => {
    loginAs(MEDECIN)
    service.getRequest.mockResolvedValue(detail({ status: 'APPROVED', review_note: null },
      [item({ quantity_authorized: 14, decision: 'PARTIAL', decision_note: 'Traitement de 7 jours' })]))
    renderAt('/pharmacie/demandes/r1')
    expect(await screen.findByText('Traitement de 7 jours')).toBeInTheDocument()
    expect(screen.getByText('En partie')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Modifier la demande' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la demande…' }))
    const form = screen.getByRole('form', { name: 'Annuler la demande' })
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(within(form).getByLabelText('Motif de l’annulation'), 'Patient sorti')
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler la demande' }))
    await waitFor(() => expect(service.cancelRequest).toHaveBeenCalled())
    expect(service.cancelRequest.mock.calls[0][0]).toEqual({ id: 'r1', reason: 'Patient sorti', expectedUpdatedAt: '2026-12-20T17:26:00.123Z' })
  })

  it('le pharmacien voit toutes les demandes, sans les boutons du demandeur', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/demandes/r1')
    expect(await screen.findByText('Antibiothérapie')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Modifier la demande' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler la demande/ })).not.toBeInTheDocument()
  })
})

describe('le pharmacien examine, remet et clôt', () => {
  const twoItems = [item({}), item({ id: 'i2', line_no: 2, product_id: 'p-para', product_name: 'Paracétamol 500 mg', dispensing_unit: 'comprimé', quantity_requested: 12 })]

  it('ne voit pas l’examen de sa propre demande', async () => {
    loginAs({ ...PHARMACIEN, userId: 'u-med' })
    renderAt('/pharmacie/demandes/r1')
    expect(await screen.findByText('Antibiothérapie')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Examiner la demande' })).not.toBeInTheDocument()
  })

  it('valide en partie : motif exigé, disponible respecté, quantités envoyées', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({}, twoItems))
    renderAt('/pharmacie/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Examiner la demande' })
    const amox = await within(form).findByRole('group', { name: 'Ligne 1' })
    // Départ : la demande dans la limite du disponible (30 gélules).
    expect(within(amox).getByLabelText(/^Autorisé/)).toHaveValue('21')
    await userEvent.clear(within(amox).getByLabelText(/^Autorisé/))
    await userEvent.type(within(amox).getByLabelText(/^Autorisé/), '14')
    await userEvent.click(within(form).getByRole('button', { name: 'Valider la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Ligne 1 (Amoxicilline 500 mg) : indiquez pourquoi')
    expect(service.reviewRequest).not.toHaveBeenCalled()
    await userEvent.type(within(amox).getByLabelText(/^Motif/), 'Traitement de 7 jours')
    await userEvent.click(within(form).getByRole('button', { name: 'Valider la demande' }))
    await waitFor(() => expect(service.reviewRequest).toHaveBeenCalled())
    expect(service.reviewRequest.mock.calls[0][0]).toEqual({
      id: 'r1', decision: 'APPROVE', expectedUpdatedAt: '2026-12-20T17:26:00.123Z', note: '',
      items: [
        { itemId: 'i1', quantity: 14, decision: null, note: 'Traitement de 7 jours' },
        { itemId: 'i2', quantity: 12, decision: null, note: '' },
      ],
    })
  })

  it('refuse avec un motif obligatoire', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/demandes/r1')
    await userEvent.click(await screen.findByRole('radio', { name: 'Refuser' }))
    const form = screen.getByRole('form', { name: 'Examiner la demande' })
    await userEvent.click(within(form).getByRole('button', { name: 'Refuser la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi vous refusez')
    await userEvent.type(within(form).getByLabelText(/^Motif/), 'Produit hors liste')
    await userEvent.click(within(form).getByRole('button', { name: 'Refuser la demande' }))
    await waitFor(() => expect(service.reviewRequest).toHaveBeenCalled())
    expect(service.reviewRequest.mock.calls[0][0]).toMatchObject({ decision: 'REFUSE', note: 'Produit hors liste', items: null })
  })

  it('remet une partie à un soignant, puis clôt le reste', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({ status: 'APPROVED' }, [
      item({ quantity_authorized: 14, decision: 'PARTIAL', decision_note: '7 jours' }),
      item({ id: 'i2', line_no: 2, product_id: 'p-para', product_name: 'Paracétamol 500 mg', dispensing_unit: 'comprimé',
        quantity_requested: 12, quantity_authorized: 12, decision: 'APPROVED' }),
    ]))
    renderAt('/pharmacie/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    expect(within(form).getByLabelText('Remis maintenant : Amoxicilline 500 mg')).toHaveValue('14')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre et sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez la personne')
    const para = within(form).getByLabelText('Remis maintenant : Paracétamol 500 mg')
    await userEvent.clear(para)
    await userEvent.type(para, '13')
    await userEvent.selectOptions(await within(form).findByLabelText('Reçu par'), 'u-as')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre et sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('entre 0 et 12')
    await userEvent.clear(para)
    await userEvent.type(para, '0')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre et sortir du stock' }))
    await waitFor(() => expect(service.serveRequest).toHaveBeenCalled())
    const sent = service.serveRequest.mock.calls[0][0]
    expect(sent).toMatchObject({ id: 'r1', receivedBy: 'u-as', items: [{ itemId: 'i1', quantity: 14 }] })
    expect(sent.requestId).toMatch(/^[0-9a-f-]{36}$/)

    await userEvent.click(screen.getByRole('button', { name: 'Clore le reste de la demande…' }))
    const close = screen.getByRole('form', { name: 'Clore la demande' })
    await userEvent.type(within(close).getByLabelText('Motif de la clôture'), 'Patient sorti')
    await userEvent.click(within(close).getByRole('button', { name: 'Clore la demande' }))
    await waitFor(() => expect(service.closeRequest).toHaveBeenCalledWith({ id: 'r1', reason: 'Patient sorti' }, expect.anything()))
  })

  it('si le demandeur a modifié sa demande pendant l’examen : conflit expliqué, pas de plantage', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({}, twoItems))
    renderAt('/pharmacie/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Examiner la demande' })
    const amox = await within(form).findByRole('group', { name: 'Ligne 1' })
    await userEvent.type(within(amox).getByLabelText(/^Motif/), 'à voir')
    // Entre-temps, le demandeur a renvoyé sa demande : nouvelles lignes.
    service.getRequest.mockResolvedValue(detail({ updated_at: '2026-12-20T18:00:00Z' },
      [item({ id: 'i9', quantity_requested: 10 })]))
    service.reviewRequest.mockRejectedValue(new ServiceError('Cette demande a été modifiée entre-temps. Rechargez-la.', '40001'))
    await userEvent.click(within(form).getByRole('button', { name: 'Valider la demande' }))
    expect(await screen.findByText(/a modifié sa demande pendant l’examen/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('vérifiez-la avant de réessayer')
    expect(within(screen.getByRole('group', { name: 'Ligne 1' })).getByLabelText(/^Autorisé/)).toHaveValue('10')
  })

  it('propose le demandeur comme receveur et confirme le bon de sortie', async () => {
    loginAs(PHARMACIEN)
    service.listReceivers.mockResolvedValue([
      { user_id: 'u-as', display_name: 'Koffi Aide-soignant', roles: 'Aide-soignant' },
      { user_id: 'u-med', display_name: 'Dr Mensah', roles: 'Médecin généraliste' },
    ])
    service.serveRequest.mockResolvedValue({ id: 'h1', handover_number: 'BSP-2026-000001' } as never)
    service.getRequest.mockResolvedValue(detail({ status: 'APPROVED' }, [item({ quantity_authorized: 21, decision: 'APPROVED' })]))
    renderAt('/pharmacie/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    await waitFor(() => expect(within(form).getByLabelText('Reçu par')).toHaveValue('u-med'))
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre et sortir du stock' }))
    expect(await screen.findByText('Bon de sortie BSP-2026-000001 enregistré : produits remis à Dr Mensah.')).toBeInTheDocument()
  })

  it('enregistre un retour : contrôles, conservation attestée, motif si refus', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({ status: 'SERVED' }, [item({ quantity_authorized: 21, quantity_served: 21, decision: 'APPROVED' })]))
    renderAt('/pharmacie/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: /Enregistrer un retour/ }))
    const form = screen.getByRole('form', { name: 'Enregistrer un retour' })
    expect(await within(form).findByText(/Lot AMOX-L1/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText(/^Quantité rapportée/), '11')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le retour' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('entre 1 et 10 gélules')
    await userEvent.clear(within(form).getByLabelText(/^Quantité rapportée/))
    await userEvent.type(within(form).getByLabelText(/^Quantité rapportée/), '4')
    await userEvent.selectOptions(await within(form).findByLabelText('Rapporté par'), 'u-as')
    await userEvent.click(within(form).getByRole('radio', { name: /Remettre en stock/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le retour' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('attestez')
    await userEvent.click(within(form).getByRole('radio', { name: /Refuser/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le retour' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi le retour est refusé')
    await userEvent.type(within(form).getByLabelText('Motif du refus'), 'Emballage ouvert')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le retour' }))
    await waitFor(() => expect(service.recordReturn).toHaveBeenCalled())
    expect(service.recordReturn.mock.calls[0][0]).toMatchObject({
      requestItemId: 'i1', batchId: 'b1', quantity: 4, returnedBy: 'u-as', accept: false, storageConfirmed: false, reason: 'Emballage ouvert',
    })
    expect(await screen.findByText(/Retour RET-2026-000001 enregistré : 4 gélules, .*Refusé, à détruire\./)).toBeInTheDocument()
  })

  it('retour remis en stock : le motif abandonné n’est pas envoyé ; annuler ferme le formulaire', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({ status: 'SERVED' }, [item({ quantity_authorized: 21, quantity_served: 21, decision: 'APPROVED' })]))
    renderAt('/pharmacie/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: /Enregistrer un retour/ }))
    let form = screen.getByRole('form', { name: 'Enregistrer un retour' })
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('form', { name: 'Enregistrer un retour' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer un retour/ }))
    form = screen.getByRole('form', { name: 'Enregistrer un retour' })
    expect(await within(form).findByText(/Lot AMOX-L1/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText(/^Quantité rapportée/), '4')
    await userEvent.selectOptions(await within(form).findByLabelText('Rapporté par'), 'u-as')
    await userEvent.click(within(form).getByRole('radio', { name: /Refuser/ }))
    await userEvent.type(within(form).getByLabelText('Motif du refus'), 'Emballage ouvert')
    await userEvent.click(within(form).getByRole('radio', { name: /Remettre en stock/ }))
    await userEvent.click(within(form).getByRole('checkbox', { name: /conditions de conservation/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le retour' }))
    await waitFor(() => expect(service.recordReturn).toHaveBeenCalled())
    expect(service.recordReturn.mock.calls[0][0]).toMatchObject({ accept: true, storageConfirmed: true, reason: '' })
    expect(await screen.findByText(/Remis en stock\./)).toBeInTheDocument()
  })

  it('retour d’un lot périmé : la remise en stock est impossible', async () => {
    loginAs(PHARMACIEN)
    service.listItemBatches.mockResolvedValue([{ batch_id: 'b1', batch_number: 'AMOX-L0', expiry_date: '2020-01-31', remaining: 10 }])
    service.getRequest.mockResolvedValue(detail({ status: 'SERVED' }, [item({ quantity_authorized: 21, quantity_served: 21, decision: 'APPROVED' })]))
    renderAt('/pharmacie/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: /Enregistrer un retour/ }))
    const form = screen.getByRole('form', { name: 'Enregistrer un retour' })
    expect(await within(form).findByText(/Lot AMOX-L0, périmé le/)).toBeInTheDocument()
    expect(within(form).getByRole('radio', { name: /Remettre en stock/ })).toBeDisabled()
    expect(within(form).getByText(/impossible, lot périmé/)).toBeInTheDocument()
  })

  it('le demandeur voit les retours de sa demande', async () => {
    loginAs(MEDECIN)
    service.getRequest.mockResolvedValue({ ...detail({ status: 'SERVED' }, [item({ quantity_authorized: 21, quantity_served: 21 })]),
      returns: [{ id: 'rt1', return_number: 'RET-2026-000001', request_item_id: 'i1', quantity: 2, returned_at: '2026-12-20T20:00:00Z',
        decision: 'REJECTED', reason: 'Emballage ouvert', returned_by_name: 'Koffi', received_by_name: 'Dr Agossou', batch_number: null } as never] })
    renderAt('/pharmacie/demandes/r1')
    expect(await screen.findByText('Refusé, à détruire')).toBeInTheDocument()
    expect(screen.getByText('Emballage ouvert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer un retour/ })).not.toBeInTheDocument()
  })
})
