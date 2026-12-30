import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { todayIso } from '@/core/format/dates'
import { ServiceError } from '@/core/data/serviceError'
import { checkApproval, checkProduct, checkSupplier } from './components/pharmacyChecks'
import * as pharmacyService from './services/pharmacyService'
import type { BatchRow, ProductInput, ProductRow, Responsible, SupplierInput, SupplierWithApprovers } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/store/services/storeSettingsService', async (importOriginal) => ({ ...(await importOriginal<object>()), listUnits: vi.fn(async () => []), listCategories: vi.fn(async () => []), getItemSheet: vi.fn(() => new Promise(() => undefined)) }))
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    getStock: vi.fn(), getProductStock: vi.fn(), listBatchMovements: vi.fn(),
    listProducts: vi.fn(), saveProduct: vi.fn(), getExpiryAlertDays: vi.fn(), setExpiryAlertDays: vi.fn(),
    listSuppliers: vi.fn(), saveSupplier: vi.fn(), approveSupplier: vi.fn(), decideSupplier: vi.fn(), suspendSupplier: vi.fn(),
    listResponsibles: vi.fn(), listPharmacists: vi.fn(), designateResponsible: vi.fn(), endResponsibility: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const PHARMACIEN: UserContext = {
  ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien',
  permissions: ['pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive', 'pharmacy.manage_catalog'],
}
const DF: UserContext = { ...BASE_USER, userId: 'u-df', displayName: 'Directeur financier', permissions: ['pharmacy.view', 'pharmacy.reports'] }
const CHEF: UserContext = {
  ...BASE_USER, userId: 'u-chef', displayName: 'Médecin-chef', permissions: ['pharmacy.request', 'pharmacy.supplier_approve'],
}
const DIRECTEUR: UserContext = {
  ...BASE_USER, userId: 'u-dir', displayName: 'Directrice', permissions: ['pharmacy.reports', 'pharmacy.supplier_confirm'],
}
const ADMIN: UserContext = { ...BASE_USER, userId: 'u-admin', displayName: 'Administrateur', permissions: ['admin.manage_users'] }

function product(over: Partial<ProductRow>): ProductRow {
  return {
    id: 'p-para', organization_id: 'o1', code: 'PARA-500', name: 'Paracétamol 500 mg', category: 'MEDICATION', inn: 'paracétamol',
    brand_name: 'Doliprane', form: 'comprimé', strength: '500 mg', dispensing_unit: 'comprimé', purchase_unit: 'boîte',
    units_per_purchase_unit: 100, medication_id: 'm1', requires_prescription: false, minimum_stock: 500, maximum_stock: null,
    storage_conditions: null, status: 'ACTIVE', status_reason: null, created_at: '', created_by: null,
    updated_at: '2026-12-20T10:00:00Z', updated_by: null,
    ...over,
  } as ProductRow
}

const PRODUCTS: ProductRow[] = [
  product({}),
  product({ id: 'p-genta', code: 'GENTA-80', name: 'Gentamicine 80 mg', inn: 'gentamicine', brand_name: null, status: 'WITHDRAWN', status_reason: 'Retrait du marché' }),
]

function supplier(over: Partial<SupplierWithApprovers>): SupplierWithApprovers {
  return {
    id: 's1', organization_id: 'o1', name: 'CAME Bénin', supplier_type: 'CENTRAL_PURCHASING', status: 'APPROVED',
    authorization_reference: 'AGR-2026-01', authorization_expires_on: '2099-12-31', status_reason: null, tax_id: null,
    address: null, phone: '+229 01 00 00 00', email: null, contact_name: 'M. Dossou', contact_phone: null, notes: null,
    approved_at: null, approved_by: null, created_at: '', created_by: null, updated_at: '2026-12-20T10:00:00Z', updated_by: null,
    first_approved_by: null, first_approved_at: null, first_approver_name: null, approver_name: null,
    ...over,
  } as SupplierWithApprovers
}

const SUPPLIERS: SupplierWithApprovers[] = [
  supplier({}),
  supplier({ id: 's2', name: 'Grossiste Ancien', supplier_type: 'WHOLESALER', authorization_expires_on: '2020-01-01' }),
  supplier({ id: 's3', name: 'Labo En Attente', supplier_type: 'MANUFACTURER', status: 'PENDING', authorization_reference: null, authorization_expires_on: null }),
  supplier({
    id: 's4', name: 'Grossiste Nouveau', supplier_type: 'WHOLESALER', status: 'TO_CONFIRM', authorization_reference: 'AGR-NEW',
    authorization_expires_on: '2099-01-31', first_approved_by: 'u-chef', first_approved_at: '2026-12-27T09:00:00Z',
    first_approver_name: 'Dr Kpadonou', updated_at: '2026-12-27T09:00:00Z',
  }),
]

function responsible(over: Partial<Responsible>): Responsible {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', pharmacist_id: 'u-ph', license_number: 'ONPB-123', qualification: null,
    starts_on: '2026-01-01', ends_on: null, end_reason: null, notes: null, designated_by: 'u-admin',
    created_at: '', created_by: null, updated_at: '', updated_by: null,
    pharmacist_name: 'Dr Akpovi', designated_by_name: 'Administrateur',
    ...over,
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
  service.getStock.mockResolvedValue([])
  service.listBatchMovements.mockResolvedValue([])
  service.listProducts.mockResolvedValue(PRODUCTS)
  service.getExpiryAlertDays.mockResolvedValue(90)
  service.setExpiryAlertDays.mockResolvedValue(undefined)
  service.saveProduct.mockImplementation(async (input) => product({ id: input.id ?? 'p-new', name: input.name }))
  service.listSuppliers.mockResolvedValue(SUPPLIERS)
  service.saveSupplier.mockImplementation(async (input) => supplier({ id: input.id ?? 's-new', name: input.name }))
  service.listResponsibles.mockResolvedValue([])
  service.listPharmacists.mockResolvedValue([
    { id: 'u-ph', name: 'Dr Akpovi', validTo: null },
    { id: 'u-admin', name: 'Moi-même', validTo: null },
    { id: 'u-old', name: 'Dr Parti', validTo: '2020-01-01T00:00:00Z' },
  ])
  service.designateResponsible.mockResolvedValue(undefined)
  service.endResponsibility.mockResolvedValue(undefined)
})

const PRODUCT_INPUT: ProductInput = {
  id: null, code: 'AMOX-500', name: 'Amoxicilline 500 mg', category: 'MEDICATION', dispensingUnit: 'gélule', form: '', strength: '',
  inn: '', brandName: '', medicationId: null, requiresPrescription: true, storageConditions: '', purchaseUnit: '',
  unitsPerPurchaseUnit: 1, minimumStock: 0, maximumStock: null, status: 'ACTIVE', statusReason: '', changeReason: '', expectedUpdatedAt: null, nationalProductId: null,
}

const SUPPLIER_INPUT: SupplierInput = {
  id: null, name: 'CAME', supplierType: 'CENTRAL_PURCHASING', status: 'PENDING', authorizationReference: 'AGR-1',
  authorizationExpiresOn: '2027-06-30', statusReason: '', taxId: '', address: '', phone: '', email: '', contactName: '',
  contactPhone: '', notes: '', expectedUpdatedAt: null,
}

describe('contrôles avant envoi', () => {
  it('fiche produit', () => {
    expect(checkProduct(PRODUCT_INPUT)).toBeNull()
    expect(checkProduct({ ...PRODUCT_INPUT, code: '1ABC' })).toMatch(/commence par une lettre/)
    expect(checkProduct({ ...PRODUCT_INPUT, dispensingUnit: ' ' })).toMatch(/unité de délivrance/)
    expect(checkProduct({ ...PRODUCT_INPUT, unitsPerPurchaseUnit: 20 })).toMatch(/conditionnement d’achat/)
    expect(checkProduct({ ...PRODUCT_INPUT, minimumStock: 50, maximumStock: 10 })).toMatch(/au moins égal/)
    expect(checkProduct({ ...PRODUCT_INPUT, maximumStock: 0 })).toMatch(/au moins 1/)
    expect(checkProduct({ ...PRODUCT_INPUT, minimumStock: 2000000 })).toMatch(/1 000 000/)
    expect(checkProduct({ ...PRODUCT_INPUT, status: 'SUSPENDED' })).toMatch(/pourquoi/)
  })

  it('fiche fournisseur', () => {
    expect(checkSupplier(SUPPLIER_INPUT)).toBeNull()
    expect(checkSupplier({ ...SUPPLIER_INPUT, authorizationReference: '', authorizationExpiresOn: '' })).toBeNull()
    expect(checkSupplier({ ...SUPPLIER_INPUT, status: 'SUSPENDED' })).toMatch(/suspendu/)
    expect(checkSupplier({ ...SUPPLIER_INPUT, email: 'pas-un-courriel' })).toMatch(/Courriel/)
  })

  it('agrément du médecin-chef', () => {
    expect(checkApproval('AGR-1', '2027-06-30', '2026-12-20')).toBeNull()
    expect(checkApproval(' ', '2027-06-30', '2026-12-20')).toMatch(/numéro d’agrément/)
    expect(checkApproval('AGR-1', '', '2026-12-20')).toMatch(/jusqu’à quand/)
    expect(checkApproval('AGR-1', '2026-12-19', '2026-12-20')).toMatch(/expiré/)
  })
})

describe('produits', () => {
  it('liste, recherche sans accents, état du produit', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/catalogue')
    expect(await screen.findByText('Paracétamol 500 mg')).toBeInTheDocument()
    expect(screen.getByText(/90 jours/)).toBeInTheDocument()
    expect(screen.getByText('Gentamicine 80 mg')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Rechercher un produit'), 'paracetamol')
    expect(screen.queryByText('Gentamicine 80 mg')).not.toBeInTheDocument()
    expect(screen.getByText('Paracétamol 500 mg')).toBeInTheDocument()
  })

  it('le pharmacien crée un produit puis arrive sur sa page', async () => {
    loginAs(PHARMACIEN)
    service.getProductStock.mockResolvedValue({ product: product({ id: 'p-new', name: 'Amoxicilline 500 mg' }), batches: [], expiryAlertDays: 90 })
    const router = renderAt('/pharmacie/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Nouveau produit' }))
    const form = screen.getByRole('form', { name: 'Nouveau produit' })
    await userEvent.type(within(form).getByLabelText('Code'), 'amox-500')
    await userEvent.type(within(form).getByLabelText('Désignation'), 'Amoxicilline 500 mg')
    await userEvent.selectOptions(within(form).getByLabelText('Catégorie'), 'MEDICATION')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/unité de délivrance/)
    expect(service.saveProduct).not.toHaveBeenCalled()
    await userEvent.type(within(form).getByLabelText('Unité de délivrance'), 'gélule')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/produits/p-new'))
    const sent = service.saveProduct.mock.calls[0][0]
    expect(sent).toMatchObject({ id: null, name: 'Amoxicilline 500 mg', category: 'MEDICATION', dispensingUnit: 'gélule' })
    expect(sent.code.toUpperCase()).toBe('AMOX-500')
  })

  it('le DF voit la liste sans pouvoir créer ni régler l’alerte', async () => {
    loginAs(DF)
    renderAt('/pharmacie/catalogue')
    expect(await screen.findByText('Paracétamol 500 mg')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouveau produit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
  })

  it('le pharmacien règle le délai d’alerte de péremption', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    const form = screen.getByRole('form', { name: 'Délai d’alerte de péremption' })
    const input = within(form).getByLabelText(/combien de jours/)
    await userEvent.clear(input)
    await userEvent.type(input, '800')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Entre 1 et 730 jours.')
    await userEvent.clear(input)
    await userEvent.type(input, '60')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setExpiryAlertDays.mock.calls[0][0]).toBe(60))
  })

  it('produit avec des lots : catégorie, forme, dosage et unité verrouillés', async () => {
    loginAs(PHARMACIEN)
    const lot = { id: 'b1', product_id: 'p-para', batch_number: 'L1', expiry_date: '2030-01-01', status: 'AVAILABLE',
      quantity_available: 10, quantity_received: 10, unit_cost: 25, updated_at: '' } as BatchRow
    service.getProductStock.mockResolvedValue({ product: PRODUCTS[0], batches: [lot], expiryAlertDays: 90 })
    renderAt('/pharmacie/produits/p-para')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier la fiche' }))
    const form = screen.getByRole('form', { name: 'Fiche du produit Paracétamol 500 mg' })
    expect(within(form).getByLabelText('Catégorie')).toBeDisabled()
    expect(within(form).getByLabelText('Unité de délivrance')).toBeDisabled()
    expect(within(form).getByLabelText('Désignation')).toBeEnabled()
    await userEvent.selectOptions(within(form).getByLabelText('État du produit'), 'SUSPENDED')
    await userEvent.type(within(form).getByLabelText('Motif de la suspension ou du retrait'), 'Rupture fabricant')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveProduct).toHaveBeenCalled())
    expect(service.saveProduct.mock.calls[0][0]).toMatchObject({
      id: 'p-para', status: 'SUSPENDED', statusReason: 'Rupture fabricant', medicationId: 'm1', expectedUpdatedAt: '2026-12-20T10:00:00Z',
    })
  })

  it('changer le contenu de la boîte montre l’avant et l’après, et demande pourquoi', async () => {
    loginAs(PHARMACIEN)
    service.getProductStock.mockResolvedValue({ product: PRODUCTS[0], batches: [], expiryAlertDays: 90 })
    renderAt('/pharmacie/produits/p-para')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier la fiche' }))
    const form = screen.getByRole('form', { name: 'Fiche du produit Paracétamol 500 mg' })
    const count = within(form).getByLabelText('Unités par conditionnement')
    await userEvent.clear(count)
    await userEvent.type(count, '50')
    expect(within(form).getByRole('group', { name: 'Changement de conditionnement' })).toHaveTextContent('1 boîte = 100 comprimés → 1 boîte = 50 comprimés')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    expect(service.saveProduct).not.toHaveBeenCalled()
    await userEvent.type(within(form).getByLabelText('Pourquoi ce changement'), 'Nouveau fournisseur')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveProduct).toHaveBeenCalled())
    expect(service.saveProduct.mock.calls[0][0]).toMatchObject({ purchaseUnit: 'boîte', unitsPerPurchaseUnit: 50, changeReason: 'Nouveau fournisseur' })
  })

  it('conflit : la fiche a changé entre-temps', async () => {
    loginAs(PHARMACIEN)
    service.getProductStock.mockResolvedValue({ product: PRODUCTS[0], batches: [], expiryAlertDays: 90 })
    service.saveProduct.mockRejectedValue(new ServiceError('Cette fiche a été modifiée entre-temps.', '40001'))
    renderAt('/pharmacie/produits/p-para')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier la fiche' }))
    const form = screen.getByRole('form', { name: 'Fiche du produit Paracétamol 500 mg' })
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('modifiée entre-temps')
  })
})

describe('fournisseurs', () => {
  it('seul l’agréé au justificatif valable peut livrer', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/fournisseurs')
    const came = (await screen.findByText('CAME Bénin')).closest('tr')!
    expect(within(came).getByText('Agréé')).toBeInTheDocument()
    const old = screen.getByText('Grossiste Ancien').closest('tr')!
    expect(within(old).getByText('Agrément expiré')).toBeInTheDocument()
    expect(within(old).getByText('ne peut pas livrer')).toBeInTheDocument()
    const pending = screen.getByText('Labo En Attente').closest('tr')!
    expect(within(pending).getByText('ne peut pas livrer')).toBeInTheDocument()
  })

  it('le pharmacien crée un fournisseur « à agréer » et ne peut pas l’agréer', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/fournisseurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Nouveau fournisseur' }))
    const form = screen.getByRole('form', { name: 'Nouveau fournisseur' })
    expect(within(form).queryByRole('option', { name: 'Agréé' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Agréer / })).not.toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Raison sociale'), 'Ubipharm Bénin')
    await userEvent.selectOptions(within(form).getByLabelText('Catégorie'), 'WHOLESALER')
    await userEvent.type(within(form).getByLabelText('N° d’agrément ou d’autorisation (proposé)'), 'AGR-77')
    await userEvent.type(within(form).getByLabelText('Justificatif valable jusqu’au (proposé)'), '2099-06-30')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveSupplier).toHaveBeenCalled())
    expect(service.saveSupplier.mock.calls[0][0]).toMatchObject({
      id: null, name: 'Ubipharm Bénin', supplierType: 'WHOLESALER', status: 'PENDING', authorizationReference: 'AGR-77',
    })
  })

  it('sur un fournisseur agréé, le pharmacien ne touche pas au numéro d’agrément', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/fournisseurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le fournisseur CAME Bénin' }))
    const form = screen.getByRole('form', { name: 'Fiche du fournisseur CAME Bénin' })
    expect(within(form).getByLabelText('N° d’agrément')).toBeDisabled()
    expect(within(form).getByLabelText('Raison sociale')).toBeDisabled()
    expect(within(form).getByLabelText('IFU (facultatif)')).toBeDisabled()
    expect(within(form).queryByRole('option', { name: 'À agréer' })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Statut'), 'SUSPENDED')
    expect(within(form).getByLabelText('Motif de la suspension')).toBeInTheDocument()
  })

  it('le médecin-chef arrive sur les fournisseurs et agrée', async () => {
    loginAs(CHEF)
    service.approveSupplier.mockResolvedValue(supplier({ id: 's3', status: 'TO_CONFIRM' }))
    const router = renderAt('/pharmacie')
    expect(await screen.findByText('Labo En Attente')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/pharmacie/fournisseurs')
    expect(screen.getByRole('status')).toHaveTextContent('1 fournisseur attend votre accord : Labo En Attente.')
    expect(screen.queryByRole('button', { name: /Modifier le fournisseur/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Second accord/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Agréer Labo En Attente' }))
    const form = screen.getByRole('form', { name: 'Agréer le fournisseur Labo En Attente' })
    await userEvent.click(within(form).getByRole('button', { name: 'Agréer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/numéro d’agrément/)
    await userEvent.type(within(form).getByLabelText('N° d’agrément ou d’autorisation'), 'AGR-9')
    await userEvent.type(within(form).getByLabelText('Agrément valable jusqu’au'), '2099-03-31')
    await userEvent.click(within(form).getByRole('button', { name: 'Agréer' }))
    await waitFor(() => expect(service.approveSupplier).toHaveBeenCalled())
    expect(service.approveSupplier.mock.calls[0][0]).toEqual({
      id: 's3', reference: 'AGR-9', expiresOn: '2099-03-31', expectedUpdatedAt: '2026-12-20T10:00:00Z',
    })
    // Un fournisseur agréé se renouvelle.
    expect(screen.getByRole('button', { name: 'Renouveler l’agrément de CAME Bénin' })).toBeInTheDocument()
  })

  it('le directeur donne le second accord ou renvoie avec un motif', async () => {
    loginAs(DIRECTEUR)
    service.decideSupplier.mockResolvedValue(supplier({ id: 's4', status: 'APPROVED' }))
    renderAt('/pharmacie/fournisseurs')
    const row = (await screen.findByText('Grossiste Nouveau')).closest('tr')!
    expect(within(row).getByText('En attente de la direction')).toBeInTheDocument()
    expect(within(row).getByText(/Accord du médecin-chef : Dr Kpadonou/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Agréer / })).not.toBeInTheDocument()
    await userEvent.click(within(row).getByRole('button', { name: 'Second accord pour Grossiste Nouveau' }))
    const group = screen.getByRole('group', { name: 'Second accord pour Grossiste Nouveau' })
    expect(group).toHaveTextContent('Grossiste Nouveau (Grossiste-répartiteur, IFU non renseigné).')
    expect(group).toHaveTextContent('Agrément n° AGR-NEW, valable jusqu’au 31/01/2099, donné par Dr Kpadonou.')
    await userEvent.click(within(group).getByRole('button', { name: 'Renvoyer le dossier' }))
    await userEvent.click(within(group).getByRole('button', { name: 'Renvoyer au médecin-chef' }))
    expect(within(group).getByRole('alert')).toHaveTextContent('Indiquez pourquoi vous renvoyez le dossier.')
    expect(service.decideSupplier).not.toHaveBeenCalled()
    await userEvent.type(within(group).getByLabelText('Motif du renvoi'), 'Copie illisible')
    await userEvent.click(within(group).getByRole('button', { name: 'Renvoyer au médecin-chef' }))
    await waitFor(() => expect(service.decideSupplier).toHaveBeenCalled())
    expect(service.decideSupplier.mock.calls[0][0]).toEqual({
      id: 's4', confirm: false, reason: 'Copie illisible', expectedUpdatedAt: '2026-12-27T09:00:00Z',
    })
  })

  it('qui a donné le premier accord ne donne pas le second', async () => {
    loginAs({ ...DIRECTEUR, userId: 'u-chef' })
    renderAt('/pharmacie/fournisseurs')
    const row = (await screen.findByText('Grossiste Nouveau')).closest('tr')!
    expect(within(row).queryByRole('button', { name: /Second accord/ })).not.toBeInTheDocument()
    expect(within(row).getByText('Vous avez donné le premier accord : le second vient d’une autre personne.')).toBeInTheDocument()
  })

  it('le DF consulte sans modifier', async () => {
    loginAs(DF)
    renderAt('/pharmacie/fournisseurs')
    expect(await screen.findByText('CAME Bénin')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouveau fournisseur' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Modifier le fournisseur/ })).not.toBeInTheDocument()
  })
})

describe('pharmacien responsable', () => {
  it('l’administrateur arrive sur le pharmacien responsable et ne voit pas le stock', async () => {
    loginAs(ADMIN)
    const router = renderAt('/pharmacie')
    expect(await screen.findByText('Aucun pharmacien responsable désigné pour aujourd’hui.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/pharmacie/responsable')
    expect(screen.queryByRole('link', { name: 'Stock' })).not.toBeInTheDocument()
    expect(service.getStock).not.toHaveBeenCalled()
  })

  it('l’administrateur désigne un pharmacien (jamais lui-même)', async () => {
    loginAs(ADMIN)
    renderAt('/pharmacie/responsable')
    await userEvent.click(await screen.findByRole('button', { name: 'Désigner un pharmacien responsable' }))
    const form = screen.getByRole('form', { name: 'Désigner le pharmacien responsable' })
    const select = within(form).getByLabelText('Pharmacien')
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Dr Akpovi' })).toBeInTheDocument())
    expect(within(select).queryByRole('option', { name: 'Moi-même' })).not.toBeInTheDocument()
    expect(within(select).queryByRole('option', { name: 'Dr Parti' })).not.toBeInTheDocument()
    await userEvent.selectOptions(select, 'u-ph')
    await userEvent.click(within(form).getByRole('button', { name: 'Désigner' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/Ordre des pharmaciens/)
    await userEvent.type(within(form).getByLabelText('N° d’inscription à l’Ordre des pharmaciens'), 'ONPB-123')
    await userEvent.click(within(form).getByRole('button', { name: 'Désigner' }))
    await waitFor(() => expect(service.designateResponsible).toHaveBeenCalled())
    expect(service.designateResponsible.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', pharmacistId: 'u-ph', startsOn: todayIso(), licenseNumber: 'ONPB-123',
    })
  })

  it('le pharmacien voit qui est responsable, sans pouvoir désigner', async () => {
    loginAs(PHARMACIEN)
    service.listResponsibles.mockResolvedValue([responsible({})])
    renderAt('/pharmacie/responsable')
    expect(await screen.findByText(/Pharmacien responsable aujourd’hui/)).toHaveTextContent('Dr Akpovi')
    expect(screen.queryByRole('button', { name: /Désigner/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clore' })).not.toBeInTheDocument()
  })

  it('l’administrateur clôt une désignation avec un motif', async () => {
    loginAs(ADMIN)
    service.listResponsibles.mockResolvedValue([responsible({})])
    renderAt('/pharmacie/responsable')
    await userEvent.click(await screen.findByRole('button', { name: 'Clore' }))
    const form = screen.getByRole('form', { name: 'Fin de la responsabilité' })
    await userEvent.click(within(form).getByRole('button', { name: 'Clore la désignation' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/motif/)
    await userEvent.type(within(form).getByLabelText('Motif'), 'Mutation')
    await userEvent.click(within(form).getByRole('button', { name: 'Clore la désignation' }))
    await waitFor(() => expect(service.endResponsibility).toHaveBeenCalled())
    expect(service.endResponsibility.mock.calls[0][0]).toMatchObject({ id: 'r1', endsOn: todayIso(), reason: 'Mutation' })
  })
})
