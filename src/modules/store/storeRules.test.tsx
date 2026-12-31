import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as storeService from './services/storeService'
import * as settingsService from './services/storeSettingsService'
import type { AlertSetting, CategoryRow, LotStateRow, ReasonRow, StockRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => ({ ...(await importOriginal<typeof import('./services/storeService')>()), getStock: vi.fn(), getItem: vi.fn() }))
vi.mock('./services/storeSettingsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeSettingsService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'HISTORY_PAGE').map((k) => [k, vi.fn()])) }
})

const auth = vi.mocked(authService)
const service = vi.mocked(settingsService)
const store = vi.mocked(storeService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = { ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_settings', 'store.manage_stock'] }
const LECTEUR: UserContext = { ...BASE, userId: 'u-df', displayName: 'Paul', permissions: ['store.view'] }
const PHARMACIEN: UserContext = { ...BASE, userId: 'u-ph', displayName: 'Dr Agossou', permissions: ['pharmacy.view', 'store.release_medical'] }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['store.request'] }

const row = (over: Partial<StockRow> = {}) => ({
  item_id: 'i-pap', kind: 'GENERAL', category_id: 'c1', category: 'Bureau', subcategory: null, code: '', name: 'Papier A4', unit_label: 'ramette', purchase_unit: 'carton', units_per_purchase_unit: 5,
  units: [], status: 'ACTIVE', home_location_id: null, is_watched: true, critical_level: 10, safety_level: null, minimum_level: null, maximum_level: null, lead_days: null, reorder_quantity: null,
  own_lot_tracking: null, lot_tracking: 'NONE', rule_updated_at: 'r1', quantity_physical: 8, quantity_usable: 8, quantity_reserved: 3, quantity_available: 5, quantity_blocked: 0, quantity_expired: 0,
  quantity_awaited: 3, quantity_expected: 0, quantity_issued: 90, alerts: ['CRITICAL'], suggested_quantity: 15, ...over,
}) as StockRow
const lot = (over: Partial<LotStateRow> = {}) => ({
  lot_id: 'l1', item_id: 'i-gan', item_name: 'Gants', kind: 'MEDICAL', unit_label: 'paire', batch_number: 'G1', expiry_date: '2099-01-31', received_on: '2026-12-01', quantity: 50, places: 'MAG01',
  state: 'USABLE', hold_id: null, hold_type: null, hold_reason: null, held_at: null, held_by_name: null, can_hold: true, can_release: false, ...over,
}) as LotStateRow
const HELD = lot({ lot_id: 'l2', batch_number: 'G2', state: 'QUARANTINE', hold_id: 'h2', hold_type: 'QUARANTINE', hold_reason: 'emballage mouillé', held_at: '2026-12-29T10:00:00Z', held_by_name: 'Firmin' })
const alert = (key: string, over: Partial<AlertSetting> = {}) => ({ alert_key: key, is_active: true, delays: [], locked: false, updated_at: null, ...over }) as AlertSetting
const category = (id: string, parent: string | null, name: string) => ({ id, parent_id: parent, kind: 'GENERAL', code: id, name, is_active: true, updated_at: 'v' }) as CategoryRow

function open(user: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  store.getStock.mockResolvedValue([row(), row({ item_id: 'i-sav', name: 'Savon', critical_level: 0, alerts: ['NO_LEVEL'] })])
  service.listLocations.mockResolvedValue([])
  service.listLotStates.mockResolvedValue([lot(), HELD])
  service.listCategories.mockResolvedValue([category('c1', null, 'Bureau'), category('c2', 'c1', 'Papeterie')])
  service.listCategoryRules.mockResolvedValue([])
  service.listReasons.mockResolvedValue([{ id: 'q1', movement_type: 'QUARANTINE', name: 'Contrôle en cours', requires_note: true, is_default: true, is_active: true } as ReasonRow])
  service.listAlerts.mockResolvedValue([alert('OUT_OF_STOCK', { locked: true }), alert('EXPIRING', { delays: [90, 60, 30] }), alert('PURCHASE', { delays: [7] })])
})

describe('règles de stock', () => {
  it('règle les niveaux d’un article, avec la version lue à l’ouverture', async () => {
    service.saveRule.mockResolvedValue(undefined as never)
    open(MAGASINIER, '/magasin/parametres/regles')
    await userEvent.click(await screen.findByRole('button', { name: 'Régler Papier A4' }))
    const form = screen.getByRole('form', { name: 'Règles de Papier A4' })
    expect(form).toHaveTextContent('À 10 ramettes disponibles ou moins, l’achat est proposé pour revenir à 20 ramettes.')
    await userEvent.type(within(form).getByLabelText(/Stock minimum/), '5')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('minimum')
    expect(service.saveRule).not.toHaveBeenCalled()
    await userEvent.type(within(form).getByLabelText(/Stock minimum/), '0')
    await userEvent.type(within(form).getByLabelText(/Délai de livraison/), '10')
    expect(form).toHaveTextContent('soit environ 10 ramettes pendant le délai de livraison')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveRule).toHaveBeenCalled())
    expect(service.saveRule.mock.calls[0][0]).toMatchObject({ itemId: 'i-pap', watched: true, critical: 10, minimum: 50, safety: null, leadDays: 10, expectedUpdatedAt: 'r1' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
  it('retrouve les articles sans niveau', async () => {
    open(MAGASINIER, '/magasin/parametres/regles')
    await userEvent.selectOptions(await screen.findByLabelText('Réglage'), 'none')
    expect(screen.getByText('Savon')).toBeInTheDocument()
    expect(screen.queryByText('Papier A4')).not.toBeInTheDocument()
  })
  it('qui consulte le magasin lit les règles sans pouvoir les changer', async () => {
    open(LECTEUR, '/magasin/parametres/regles')
    expect(await screen.findByText('Papier A4')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Régler/ })).not.toBeInTheDocument()
  })
  it('une catégorie donne son emplacement et l’obligation du lot ; la relâcher demande un motif', async () => {
    service.listCategoryRules.mockResolvedValue([{ category_id: 'c1', location_id: null, instructions: 'au sec', lot_tracking: 'REQUIRED', updated_at: 'cr1' } as never])
    service.saveCategoryRule.mockResolvedValue(undefined as never)
    open(MAGASINIER, '/magasin/parametres/regles?vue=categories')
    await userEvent.click(await screen.findByRole('button', { name: 'Régler Bureau' }))
    const form = screen.getByRole('form', { name: 'Règles de la catégorie Bureau' })
    await userEvent.selectOptions(within(form).getByLabelText('Numéro de lot à l’entrée'), 'OPTIONAL')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(within(form).getByLabelText(/Pourquoi/), 'non périssable')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCategoryRule).toHaveBeenCalled())
    expect(service.saveCategoryRule.mock.calls[0][0]).toMatchObject({ categoryId: 'c1', instructions: 'au sec', lotTracking: 'OPTIONAL', reason: 'non périssable', expectedUpdatedAt: 'cr1' })
  })
})

describe('lots et péremptions', () => {
  it('met un lot en quarantaine avec un motif', async () => {
    service.holdLot.mockResolvedValue(undefined as never)
    open(MAGASINIER, '/magasin/parametres/lots')
    await userEvent.click(await screen.findByRole('button', { name: 'Quarantaine…' }))
    expect(screen.getByText(/Seul le pharmacien pourra le remettre en stock/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Motif')).toHaveDisplayValue('Contrôle en cours'))
    await userEvent.type(screen.getByLabelText('Explication'), 'doute sur le froid')
    await userEvent.click(screen.getByRole('button', { name: 'Mettre en quarantaine' }))
    await waitFor(() => expect(service.holdLot).toHaveBeenCalled())
    expect(service.holdLot.mock.calls[0][0]).toMatchObject({ lotId: 'l1', type: 'QUARANTINE', reasonId: 'q1', reason: 'doute sur le froid', currentHoldId: null })
  })
  it('le pharmacien arrive sur les lots retenus et les remet en stock', async () => {
    service.listLotStates.mockResolvedValue([lot({ can_hold: false }), { ...HELD, can_hold: false, can_release: true }])
    service.releaseLot.mockResolvedValue(undefined as never)
    open(PHARMACIEN, '/magasin/parametres/lots?etat=held')
    expect(await screen.findByText(/emballage mouillé/)).toBeInTheDocument()
    expect(screen.queryByText('G1')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Numéros de lot exigés' })).not.toBeInTheDocument()
    expect(store.getStock).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Remettre en stock…' }))
    await userEvent.type(screen.getByLabelText('Ce qui a été vérifié'), 'intact')
    await userEvent.click(screen.getByRole('button', { name: 'Remettre en stock' }))
    await waitFor(() => expect(service.releaseLot.mock.calls[0][0]).toMatchObject({ holdId: 'h2', reason: 'intact' }))
  })
  it('un formulaire ouvert puis masqué par la recherche ne bloque pas les autres lots', async () => {
    open(MAGASINIER, '/magasin/parametres/lots')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Bloquer…' }))[0])
    await userEvent.type(screen.getByLabelText('Rechercher'), 'G2')
    expect(screen.getByRole('button', { name: 'Bloquer…' })).toBeInTheDocument()
  })
  it('un lot rappelé se retrouve parmi les bloqués, et lever un blocage ne promet pas sa sortie', async () => {
    service.listLotStates.mockResolvedValue([lot({ state: 'RECALLED' }), { ...HELD, state: 'EXPIRED', can_release: true }])
    open(PHARMACIEN, '/magasin/parametres/lots?etat=held')
    expect(await screen.findByText('G1')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Lever le blocage…' }))
    expect(screen.getByText(/ce lot est périmé : il ne sortira toujours pas/)).toBeInTheDocument()
  })
  it('un autre profil n’y entre pas', async () => {
    open(ACCUEIL, '/magasin/parametres/lots')
    await waitFor(() => expect(auth.loadUserContext).toHaveBeenCalled())
    expect(await screen.findByText(/n’a pas accès|aux paramètres du magasin|aux lots/)).toBeInTheDocument()
    expect(service.listLotStates).not.toHaveBeenCalled()
  })
})

describe('alertes', () => {
  it('la rupture reste activée ; désactiver une autre demande pourquoi', async () => {
    service.saveAlert.mockResolvedValue(undefined as never)
    open(MAGASINIER, '/magasin/parametres/alertes')
    expect(await screen.findByText('Toujours activée')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Régler l’alerte Rupture' })).not.toBeInTheDocument()
    expect(screen.getByText('Signalée 90, 60 et 30 jours avant la péremption.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Régler l’alerte Demande d’achat/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Alerte activée' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(screen.getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(screen.getByLabelText('Pourquoi la désactiver'), 'suivi ailleurs')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveAlert.mock.calls[0][0]).toMatchObject({ key: 'PURCHASE', active: false, delays: [7], reason: 'suivi ailleurs' }))
  })
})

describe('accueil des paramètres', () => {
  it('qui ne règle pas ne voit que ce qu’il peut lire', async () => {
    open(LECTEUR, '/magasin/parametres')
    expect(await screen.findByText('1 lot en quarantaine, bloqué ou rappelé')).toBeInTheDocument()
    expect(screen.getByText('1 article sans niveau d’alerte')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Emplacements/ })).not.toBeInTheDocument()
    expect(service.listDestinations).not.toHaveBeenCalled()
  })
})
