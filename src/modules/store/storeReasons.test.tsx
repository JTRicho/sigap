import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { exitReasons, withType } from './components/reasons'
import { movementLabel } from './components/storeDisplay'
import * as storeService from './services/storeService'
import * as settingsService from './services/storeSettingsService'
import type { ItemDetail, JournalRow, LotStateRow, PlaceRow, ReasonRow, ReturnableRow, StockRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => !/^[A-Z]/.test(k)).map((k) => [k, vi.fn()])) }
})
vi.mock('./services/storeSettingsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeSettingsService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'HISTORY_PAGE').map((k) => [k, vi.fn()])) }
})

const auth = vi.mocked(authService)
const store = vi.mocked(storeService)
const settings = vi.mocked(settingsService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = { ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_settings', 'store.manage_stock', 'store.issue', 'store.receive'] }
const LECTEUR: UserContext = { ...BASE, userId: 'u-df', displayName: 'Paul', permissions: ['store.view'] }

const reason = (id: string, movement_type: string, name: string, over: Partial<ReasonRow> = {}) => ({ id, movement_type, name, description: null, requires_note: false, is_default: true, is_active: true, updated_at: `v-${id}`, ...over }) as ReasonRow
const REASONS = [
  reason('del', 'DELIVERY', 'Livraison fournisseur'), reason('ret', 'RETURN', 'Retour d’un service'), reason('use', 'INTERNAL_USE', 'Consommation interne'),
  reason('los', 'LOSS', 'Perte', { requires_note: true }), reason('vol', 'LOSS', 'Vol', { requires_note: true, is_default: false }), reason('old', 'LOSS', 'Ancien', { is_default: false, is_active: false }),
  reason('exp', 'EXPIRY', 'Péremption'), reason('oth', 'OTHER_EXIT', 'Autre sortie autorisée', { requires_note: true }), reason('put', 'PUT_AWAY', 'Rangement'),
]
const move = (over: Partial<JournalRow> = {}) => ({
  id: 'm1', performed_at: new Date().toISOString(), performed_by_name: 'Firmin', movement_type: 'LOSS', reason_label: 'Vol', reason: 'carton disparu', quantity: -3, value: -1500, item_id: 'i1', item_name: 'Papier A4',
  unit_label: 'ramette', batch_number: null, location_code: 'MAG01', from_code: null, service_name: null, document_number: null, returned_by_name: null, handover_id: null, corrected: false, ...over,
}) as JournalRow
const RETURNABLE = {
  movement_id: 'mv9', request_id: 'r1', handover_number: 'BSM-1', handed_at: '2026-12-28T10:00:00Z', received_by: 'u-acc', received_by_name: 'Awa', requested_by: 'u-acc', service_id: 's1', service_name: 'Accueil', item_id: 'i1', item_name: 'Papier A4',
  unit_label: 'ramette', batch_number: null, expiry_date: null, lot_state: 'USABLE', quantity: 10, quantity_returned: 4, location_id: null,
} as ReturnableRow

function open(user: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}
const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  settings.listReasons.mockResolvedValue(REASONS)
  settings.listLocations.mockResolvedValue([])
  store.getStock.mockResolvedValue([])
  settings.listLotStates.mockResolvedValue([])
  store.listMovements.mockResolvedValue([move()])
  store.listReturnable.mockResolvedValue([RETURNABLE])
  store.listReceivers.mockResolvedValue([{ user_id: 'u-acc', display_name: 'Awa', roles: '' }, { user_id: 'u-mag', display_name: 'Firmin', roles: '' }, { user_id: 'u-kof', display_name: 'Koffi', roles: '' }])
})

describe('motifs', () => {
  it('un lot bloqué, périmé ou médical ne se consomme pas au magasin', () => {
    const ids = (lot: Parameters<typeof exitReasons>[1]) => exitReasons(REASONS, lot).map((r) => r.id)
    expect(ids({ expired: false, medical: false, usable: true })).toEqual(['use', 'los', 'vol', 'oth'])
    expect(ids({ expired: false, medical: false, usable: false })).toEqual(['los', 'vol'])
    expect(ids({ expired: true, medical: true, usable: false })).toEqual(['los', 'vol', 'exp'])
  })
  it('le motif complète le type sans le répéter', () => {
    expect(withType('Perte', 'Vol')).toBe('Perte : Vol')
    expect(withType('Retour d’un service', 'Retour d\'un service')).toBe('Retour d\'un service')
    expect(withType('Perte', 'perte')).toBe('perte')
    expect(movementLabel({ movement_type: 'MOVE_IN', from_code: 'A' })).toBe('Déplacement')
  })
  it('ajoute un motif : l’explication reste exigée pour une perte', async () => {
    settings.saveReason.mockResolvedValue(undefined)
    open(MAGASINIER, '/magasin/parametres/motifs')
    await click('Nouveau motif')
    const form = screen.getByRole('form', { name: 'Nouveau motif' })
    expect(within(form).queryByRole('option', { name: /Livraison/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Type de mouvement'), 'LOSS')
    expect(within(form).getByRole('checkbox', { name: /Exiger une explication/ })).toBeDisabled()
    await userEvent.type(within(form).getByLabelText('Nom'), 'Incendie')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(settings.saveReason.mock.calls[0]?.[0]).toMatchObject({ id: null, type: 'LOSS', name: 'Incendie', requiresNote: true, isDefault: false }))
  })
  it('un motif posé par SIGAP se renomme seulement ; un autre se désactive avec une raison', async () => {
    settings.setReasonActive.mockResolvedValue(undefined)
    open(MAGASINIER, '/magasin/parametres/motifs')
    expect(await screen.findByRole('button', { name: /^Modifier Livraison fournisseur/ })).toHaveTextContent('Renommer')
    expect(screen.queryByRole('button', { name: /^Désactiver Livraison/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Désactiver Perte, Perte' })).not.toBeInTheDocument()
    await click('Désactiver Vol, Perte')
    await userEvent.type(screen.getByLabelText('Pourquoi le désactiver'), 'double emploi')
    await click('Désactiver')
    await waitFor(() => expect(settings.setReasonActive.mock.calls[0]?.[0]).toEqual({ id: 'vol', active: false, reason: 'double emploi', expectedUpdatedAt: 'v-vol' }))
  })
  it('qui consulte le magasin lit les motifs sans les changer', async () => {
    open(LECTEUR, '/magasin/parametres/motifs')
    expect(await screen.findByText('Vol')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Modifier|Nouveau|Désactiver/ })).not.toBeInTheDocument()
  })
})

describe('sortir du stock', () => {
  it('le motif choisi dit le type de sortie, et l’explication manque', async () => {
    store.recordExit.mockResolvedValue(undefined)
    store.getItem.mockResolvedValue({
      item: { id: 'i1', kind: 'GENERAL', name: 'Papier A4', unit_label: 'ramette', status: 'ACTIVE', category_id: 'c' }, movements: [],
      lots: [{ id: 'l1', facility_id: 'f1', item_id: 'i1', quantity_available: 9, batch_number: null, expiry_date: null, unit_cost: null }],
    } as unknown as ItemDetail)
    settings.listLotStates.mockResolvedValue([{ lot_id: 'l1', item_id: 'i1', kind: 'GENERAL', state: 'USABLE', hold_id: null, hold_type: null, can_hold: true, can_release: false } as LotStateRow])
    settings.listItemPlaces.mockResolvedValue([{ lot_id: 'l1', item_id: 'i1', location_id: 'p1', location_code: 'MAG01', quantity: 9 } as PlaceRow])
    store.getStock.mockResolvedValue([{ item_id: 'i1', name: 'Papier A4', unit_label: 'ramette', units: [], alerts: [], units_per_purchase_unit: 1 } as unknown as StockRow])
    open(MAGASINIER, '/magasin/articles/i1')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sortir du stock…' })).toBeEnabled())
    await click('Sortir du stock…')
    const form = screen.getByRole('form', { name: 'Sortir du stock' })
    expect(within(form).queryByRole('option', { name: 'Péremption' })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Motif'), 'Perte : Vol')
    await userEvent.type(within(form).getByLabelText('Quantité (ramette)'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Expliquez')
    expect(store.recordExit).not.toHaveBeenCalled()
    await userEvent.type(within(form).getByLabelText('Explication'), 'porte forcée')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    await waitFor(() => expect(store.recordExit.mock.calls[0]?.[0]).toMatchObject({ lotId: 'l1', type: 'LOSS', reasonId: 'vol', quantity: 2, reason: 'porte forcée', locationId: 'p1' }))
  })
})

describe('mouvements', () => {
  it('filtre le journal par type, et annule une sortie récente', async () => {
    store.cancelExit.mockResolvedValue(undefined)
    open(MAGASINIER, '/magasin/mouvements')
    expect(await screen.findByText('carton disparu')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Mouvement'), 'Retours des services')
    await click('Afficher')
    await waitFor(() => expect(store.listMovements.mock.lastCall?.[0]).toMatchObject({ types: ['RETURN', 'RETURN_CANCEL'] }))
    await click('Annuler cette sortie…')
    await userEvent.type(screen.getByLabelText('Pourquoi'), 'retrouvé')
    await click('Remettre en stock')
    await waitFor(() => expect(store.cancelExit.mock.calls[0]?.[0]).toEqual({ movementId: 'm1', reason: 'retrouvé' }))
  })
  it('qui consulte ne note ni retour ni annulation', async () => {
    open(LECTEUR, '/magasin/mouvements')
    expect(await screen.findByText('carton disparu')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler|Retour/ })).not.toBeInTheDocument()
  })
  it('note un retour : pas plus que ce qui reste, articles intacts, personne du service', async () => {
    store.recordReturn.mockResolvedValue(undefined)
    open(MAGASINIER, '/magasin/mouvements/retour?remise=BSM-1')
    await click(/Noter le retour de Papier A4/)
    const form = screen.getByRole('form', { name: 'Retour de Papier A4' })
    await waitFor(() => expect(within(form).getByLabelText('Rapporté par')).toHaveDisplayValue('Awa'))
    expect(within(form).queryByRole('option', { name: 'Firmin' })).not.toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Quantité rendue (ramette)'), '7')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre en stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('de 1 à 6 ramettes')
    await userEvent.clear(within(form).getByLabelText('Quantité rendue (ramette)'))
    await userEvent.type(within(form).getByLabelText('Quantité rendue (ramette)'), '6')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre en stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('état des articles')
    await userEvent.click(within(form).getByRole('checkbox'))
    await userEvent.selectOptions(within(form).getByLabelText('Rapporté par'), 'Koffi')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre en stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('ni demandé ni reçu')
    await userEvent.selectOptions(within(form).getByLabelText('Rapporté par'), 'Awa')
    await userEvent.click(within(form).getByRole('button', { name: 'Remettre en stock' }))
    await waitFor(() => expect(store.recordReturn.mock.calls[0]?.[0]).toMatchObject({ movementId: 'mv9', quantity: 6, returnedBy: 'u-acc', reasonId: 'ret', locationId: null }))
  })
})
