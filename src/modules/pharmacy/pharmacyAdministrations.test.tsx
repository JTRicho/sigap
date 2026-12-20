import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/core/auth/authContext'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { PharmacyAdministrationsCard } from './components/PharmacyAdministrationsCard'
import * as pharmacyService from './services/pharmacyService'
import type { ItemBatch, PatientAdministration, PatientItem } from './types'

vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    listPatientItems: vi.fn(), listServiceItems: vi.fn(), listItemBatches: vi.fn(), listPatientAdministrations: vi.fn(),
    recordAdministration: vi.fn(), markAdministrationError: vi.fn(), listCareServices: vi.fn(),
  }
})
const service = vi.mocked(pharmacyService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique' }
const MEDECIN: UserContext = { ...BASE, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'pharmacy.request', 'pharmacy.administer'] }
const PHARMACIEN: UserContext = { ...BASE, userId: 'u-ph', displayName: 'Pharmacien', permissions: ['patient.view', 'pharmacy.view', 'pharmacy.dispense'] }

const PARA: PatientItem = {
  request_item_id: 'i1', request_number: 'DMP-2026-000001', service_id: 's1', product_id: 'p-para', product_name: 'Paracétamol 500 mg',
  dispensing_unit: 'comprimé', quantity_served: 12, remaining: 12, encounter_id: null as never, surgery_id: null as never,
  delivery_id: null as never, last_handed_at: '2026-12-20T18:00:00Z',
}
const lot = (over: Partial<ItemBatch>): ItemBatch => ({ batch_id: 'b1', batch_number: 'PARA-L2', expiry_date: '2027-02-03', remaining: 12, ...over })
const ADMIN: PatientAdministration = {
  id: 'a1', request_item_id: 'i1', product_name: 'Paracétamol 500 mg', dispensing_unit: 'comprimé', batch_number: 'PARA-L2',
  expiry_date: '2027-02-03', quantity: 2, administered_at: '2026-12-20T18:49:00Z', administered_by: 'u-med',
  administered_by_name: 'Dr Mensah', note: 'Douleur', status: 'RECORDED', error_reason: null as never, surgery_id: null as never,
  delivery_id: null as never, updated_at: '2026-12-20T18:49:00.5Z',
}

function renderCard(user: UserContext, deceased = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <AuthContext.Provider value={{ status: 'signed_in', user, error: null, signIn: vi.fn(), signOut: vi.fn(), retry: vi.fn() }}>
      <QueryClientProvider client={client}><PharmacyAdministrationsCard patientId="pat1" deceased={deceased} /></QueryClientProvider>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  service.listPatientItems.mockResolvedValue([PARA])
  service.listItemBatches.mockResolvedValue([lot({})])
  service.listPatientAdministrations.mockResolvedValue([ADMIN])
  service.recordAdministration.mockResolvedValue(undefined)
  service.markAdministrationError.mockResolvedValue(undefined)
  service.listCareServices.mockResolvedValue([{ id: 's1', name: 'Consultations' }])
  service.listServiceItems.mockResolvedValue([])
})

describe('administration au patient', () => {
  it('note une administration : lot unique pris d’office, quantité contrôlée', async () => {
    renderCard(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’administration' }))
    const form = screen.getByRole('form', { name: 'Administration : Paracétamol 500 mg' })
    expect(await within(form).findByText('Lot PARA-L2, périme le 03/02/2027.')).toBeInTheDocument()
    await userEvent.clear(within(form).getByLabelText(/^Quantité/))
    await userEvent.type(within(form).getByLabelText(/^Quantité/), '13')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('entre 1 et 12 comprimés')
    await userEvent.clear(within(form).getByLabelText(/^Quantité/))
    await userEvent.type(within(form).getByLabelText(/^Quantité/), '2')
    await userEvent.type(within(form).getByLabelText(/^Remarque/), 'Douleur')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    await waitFor(() => expect(service.recordAdministration).toHaveBeenCalled())
    expect(service.recordAdministration.mock.calls[0][0]).toMatchObject({
      requestItemId: 'i1', quantity: 2, patientId: 'pat1', administeredAt: null, note: 'Douleur', batchId: 'b1',
    })
  })

  it('plusieurs lots : le lot utilisé est demandé ; un refus de la base change la clé à la correction', async () => {
    service.listItemBatches.mockResolvedValue([lot({ remaining: 4 }), lot({ batch_id: 'b2', batch_number: 'PARA-L3', expiry_date: '2027-06-01', remaining: 8 })])
    service.recordAdministration.mockRejectedValueOnce(new ServiceError('À l’heure indiquée, la pharmacie n’avait remis que 0 de ce lot.', '22023'))
    renderCard(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’administration' }))
    const form = screen.getByRole('form', { name: 'Administration : Paracétamol 500 mg' })
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('choisissez le lot')
    await userEvent.selectOptions(within(form).getByLabelText('Lot utilisé'), 'b2')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('la pharmacie n’avait remis que 0')
    const first = service.recordAdministration.mock.calls[0][0].requestId
    await userEvent.type(within(form).getByLabelText(/^Remarque/), 'x')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    await waitFor(() => expect(service.recordAdministration).toHaveBeenCalledTimes(2))
    expect(service.recordAdministration.mock.calls[1][0]).toMatchObject({ batchId: 'b2' })
    expect(service.recordAdministration.mock.calls[1][0].requestId).not.toBe(first)
  })

  it('l’auteur déclare sa saisie erronée avec un motif', async () => {
    renderCard(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Saisie erronée…' }))
    const form = screen.getByRole('form', { name: 'Déclarer la saisie erronée' })
    await userEvent.click(within(form).getByRole('button', { name: 'Déclarer erronée' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(within(form).getByLabelText('Motif de l’erreur'), 'Mauvais patient')
    await userEvent.click(within(form).getByRole('button', { name: 'Déclarer erronée' }))
    await waitFor(() => expect(service.markAdministrationError).toHaveBeenCalled())
    expect(service.markAdministrationError.mock.calls[0][0]).toEqual({ id: 'a1', reason: 'Mauvais patient', expectedUpdatedAt: '2026-12-20T18:49:00.5Z' })
  })

  it('le pharmacien consulte sans pouvoir noter ni corriger', async () => {
    renderCard(PHARMACIEN)
    expect(await screen.findByText('Douleur', { exact: false })).toBeInTheDocument()
    expect(screen.getAllByText('Paracétamol 500 mg', { selector: 'strong' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Noter l’administration' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Saisie erronée…' })).not.toBeInTheDocument()
    expect(screen.queryByText(/stock d’un service/)).not.toBeInTheDocument()
  })

  it('dotation d’un service : produits du service, pour ce patient', async () => {
    service.listPatientItems.mockResolvedValue([])
    service.listServiceItems.mockResolvedValue([{ request_item_id: 'i5', request_number: 'DMP-2026-000002', product_id: 'p-comp',
      product_name: 'Compresses stériles', dispensing_unit: 'sachet', quantity_served: 20, remaining: 20, last_handed_at: '' }])
    renderCard(MEDECIN)
    expect(await screen.findByText(/Rien de remis par la pharmacie/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /stock d’un service/ }))
    await userEvent.selectOptions(await screen.findByLabelText('Stock du service (dotation)'), 's1')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’administration' }))
    const form = screen.getByRole('form', { name: 'Administration : Compresses stériles' })
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    await waitFor(() => expect(service.recordAdministration).toHaveBeenCalled())
    expect(service.listServiceItems).toHaveBeenCalledWith('s1')
    expect(service.recordAdministration.mock.calls[0][0]).toMatchObject({ requestItemId: 'i5', patientId: 'pat1', quantity: 1 })
  })

  it('patient décédé : la date et l’heure sont obligatoires', async () => {
    renderCard(MEDECIN, true)
    expect(await screen.findByText(/ne notez que ce qui a été administré avant le décès/)).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’administration' }))
    const form = screen.getByRole('form', { name: 'Administration : Paracétamol 500 mg' })
    await within(form).findByText(/Lot PARA-L2/)
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer l’administration' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('indiquez la date et l’heure')
    expect(service.recordAdministration).not.toHaveBeenCalled()
  })
})
