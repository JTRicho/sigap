import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { LocationField } from './components/LocationField'
import { branch, flattenTree, levelsInside, pickPlan, primaryPlace, searchLocations } from './components/locations'
import { historyValue } from './components/storeDisplay'
import * as storeService from './services/storeService'
import * as settingsService from './services/storeSettingsService'
import type { CodeRule, ContentRow, DestinationRow, HistoryRow, LocationRow, PlaceRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => ({ ...(await importOriginal<typeof import('./services/storeService')>()), getStock: vi.fn() }))
vi.mock('./services/storeSettingsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeSettingsService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'HISTORY_PAGE').map((k) => [k, vi.fn()])) }
})

const auth = vi.mocked(authService)
const service = vi.mocked(settingsService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = { ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_settings'] }
const ADMIN: UserContext = { ...BASE, userId: 'u-adm', displayName: 'Admin', permissions: ['admin.manage_settings'] }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['store.request'] }

const place = (id: string, parent: string | null, level: number, code: string, full: string, name: string, is_active = true) =>
  ({ id, parent_id: parent, level, code, full_code: full, name, is_active, description: null, facility_id: 'f1', updated_at: `v-${id}` }) as LocationRow
const TREE = [
  place('r10', 'z1', 3, 'R010', 'MAG01-Z1-R010', 'Rayonnage dix'),
  place('m', null, 1, 'MAG01', 'MAG01', 'Magasin principal'),
  place('r2', 'z1', 3, 'R002', 'MAG01-Z1-R002', 'Étagères du fond'),
  place('z1', 'm', 2, 'Z1', 'MAG01-Z1', 'Zone médicale'),
  place('old', 'm', 2, 'Z9', 'MAG01-Z9', 'Ancienne réserve', false),
]
const part = (over: Partial<PlaceRow>) => ({ item_id: 'i', lot_id: 'a', location_id: 'r2', location_code: 'MAG01-Z1-R002', batch_number: 'A', quantity: 10, usable: true, ...over }) as PlaceRow
const DEST = (over: Partial<DestinationRow>): DestinationRow => ({
  id: 's1', code: 'INFO', name: 'Informatique', service_type: 'LOGISTICS', description: null, manager_id: null, manager_name: null, store_destination: true, store_managed: true, updated_at: 'v1', ...over,
})

function open(user: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  service.listLocations.mockResolvedValue(TREE)
  service.listLocationCounts.mockResolvedValue([{ location_id: null, item_count: 3 }, { location_id: 'r2', item_count: 1 }] as never)
  service.listCodeRules.mockResolvedValue([1, 2, 3, 4, 5, 6].map((level) => ({ level, prefix: 'MZRECP'[level - 1], digits: 2, separator: '-' })) as CodeRule[])
  service.getLocationContents.mockResolvedValue([])
  service.listPlannedPlaces.mockResolvedValue([])
  service.nextLocationCode.mockResolvedValue('R011')
  service.listDestinations.mockResolvedValue([DEST({}), DEST({ id: 's2', code: 'MAT', name: 'Maternité', service_type: 'MEDICAL', store_managed: false })])
  service.listPeople.mockResolvedValue([{ id: 'p1', display_name: 'Rita' }])
})

describe('emplacements : calculs', () => {
  it('range l’arbre par code, et replie', () => {
    expect(flattenTree(TREE, new Set()).map((n) => `${n.depth}${n.location.code}`)).toEqual(['0MAG01', '1Z1', '2R002', '2R010', '1Z9'])
    expect(flattenTree(TREE, new Set(['z1'])).map((n) => n.location.code)).toEqual(['MAG01', 'Z1', 'Z9'])
  })
  it('la recherche ignore les accents, garde les parents et cache les désactivés', () => {
    expect(searchLocations(TREE, 'etageres', false).map((l) => l.id).sort()).toEqual(['m', 'r2', 'z1'])
    expect(searchLocations(TREE, 'ancienne', false)).toEqual([])
    expect(searchLocations(TREE, 'ancienne', true).map((l) => l.id).sort()).toEqual(['m', 'old'])
  })
  it('une branche contient tout ce qui est dedans, et les niveaux descendent', () => {
    expect(branch(TREE, 'z1').map((l) => l.id).sort()).toEqual(['r10', 'r2', 'z1'])
    expect(levelsInside(null)).toEqual([1])
    expect(levelsInside(TREE[0])).toEqual([4, 5, 6])
  })
  it('l’emplacement principal désactivé n’est plus proposé', () => {
    expect(primaryPlace('i', [{ item_id: 'i', location_code: 'MAG01-Z1' }], TREE)).toBe('z1')
    expect(primaryPlace('i', [{ item_id: 'i', location_code: 'MAG01-Z9' }], TREE)).toBe('')
  })
  it('dit où prendre une quantité, sans les lots qui ne sortent plus', () => {
    const places = [part({ usable: false }), part({ lot_id: 'b', batch_number: 'B', quantity: 4 }), part({ lot_id: 'c', batch_number: 'C', location_id: null, location_code: null }), part({ item_id: 'autre' })]
    expect(pickPlan(places, 'i', 6).map((p) => [p.code, p.batch, p.quantity])).toEqual([['MAG01-Z1-R002', 'B', 4], [null, 'C', 2]])
    expect(pickPlan(places, 'i', 0)).toEqual([])
  })
  it('l’historique se lit en français', () => {
    expect(historyValue('is_active', false)).toBe('non')
    expect(historyValue('service_type', 'LOGISTICS')).toMatch(/Logistique/)
    expect(historyValue('manager_id', null)).toBe('aucun')
  })
})

describe('paramètres du magasin', () => {
  it('dans une longue liste, Entrée après un code scanné choisit l’emplacement sans envoyer', async () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    const many = [1, 2, 3, 4, 5, 6].map((n) => place(`e${n}`, null, 1, `E${n}`, `E${n}`, `Étagère ${n}`))
    render(<form onSubmit={onSubmit}><LocationField label="Vers" locations={many} value="e1" placeholder="—" onChange={onChange} /></form>)
    await userEvent.type(screen.getByLabelText('Chercher ou scanner'), 'e5{Enter}')
    expect(onChange).toHaveBeenCalledWith('e5')
    await userEvent.type(screen.getByLabelText('Chercher ou scanner'), 'E99{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('E99')
    expect(onSubmit).not.toHaveBeenCalled()
  })
  it('l’accueil montre les rubriques et ce qui reste à ranger', async () => {
    open(MAGASINIER, '/magasin/parametres')
    expect(await screen.findByText('4 emplacements, 3 articles à ranger')).toBeInTheDocument()
    expect(screen.getByText('2 destinations ouvertes')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Historique/ })).toHaveAttribute('href', '/magasin/parametres/historique')
  })
  it('un autre profil n’y entre pas', async () => {
    open(ACCUEIL, '/magasin/parametres/emplacements')
    expect(await screen.findByText(/aux paramètres du magasin/)).toBeInTheDocument()
    expect(service.listLocations).not.toHaveBeenCalled()
  })
  it('ajoute un emplacement avec le code proposé', async () => {
    service.saveLocation.mockResolvedValue(place('new', 'z1', 3, 'R011', 'MAG01-Z1-R011', 'Neuf'))
    open(MAGASINIER, '/magasin/parametres/emplacements')
    await userEvent.click(await screen.findByRole('button', { name: /MAG01-Z1 · Zone médicale/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter dedans' }))
    const form = await screen.findByRole('form', { name: 'Nouvel emplacement' })
    await waitFor(() => expect(within(form).getByLabelText(/^Code/)).toHaveAttribute('placeholder', 'R011'))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('désignation')
    await userEvent.type(within(form).getByLabelText('Désignation'), 'Neuf')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveLocation.mock.calls[0][0]).toMatchObject({ id: null, parentId: 'z1', level: 3, code: 'R011', name: 'Neuf' }))
  })
  it('désactive avec un motif, et montre le refus de la base', async () => {
    service.setLocationActive.mockRejectedValue(new ServiceError('Il reste du stock dans cet emplacement.', '22023'))
    open(MAGASINIER, '/magasin/parametres/emplacements?lieu=r2')
    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver…' }))
    await userEvent.type(screen.getByLabelText('Pourquoi le désactiver'), 'démonté')
    await userEvent.click(screen.getByRole('button', { name: 'Désactiver' }))
    expect(await screen.findByText('Il reste du stock dans cet emplacement.')).toBeInTheDocument()
    expect(service.setLocationActive.mock.calls[0][0]).toEqual({ id: 'r2', active: false, reason: 'démonté', expectedUpdatedAt: 'v-r2' })
  })
  it('range tout après confirmation', async () => {
    service.getLocationContents.mockResolvedValue([{ item_id: 'i', item_name: 'Papier', lot_id: 'a', location_id: null, quantity: 5, unit_label: 'ramette', usable: true, batch_number: null, expiry_date: null } as ContentRow])
    vi.mocked(storeService.getStock).mockResolvedValue([{ item_id: 'i', location_code: 'MAG01-Z1-R002' } as never])
    service.putAwayStock.mockResolvedValue(2)
    open(MAGASINIER, '/magasin/parametres/emplacements?lieu=a-ranger')
    await userEvent.click(await screen.findByRole('button', { name: /Tout ranger/ }))
    expect(screen.getByText('MAG01-Z1-R002')).toBeInTheDocument()
    expect(service.putAwayStock).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Oui, tout ranger' }))
    expect(await screen.findByText('2 lots rangés.')).toBeInTheDocument()
  })
  it('changer les règles des codes demande un motif', async () => {
    open(MAGASINIER, '/magasin/parametres/emplacements')
    const button = await screen.findByRole('button', { name: 'Règles des codes…' })
    await waitFor(() => expect(button).toBeEnabled())
    await userEvent.click(button)
    const form = screen.getByRole('form', { name: 'Règles des codes' })
    expect(within(form).getByText('M01-Z01-R01-E01-C01-P01')).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer les règles' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    expect(service.saveCodeRules).not.toHaveBeenCalled()
  })
  it('imprime une étiquette par emplacement en service', async () => {
    open(MAGASINIER, '/magasin/parametres/etiquettes')
    expect(await screen.findByRole('button', { name: 'Imprimer 4 étiquettes' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Dans'), 'z1')
    expect(screen.getByRole('button', { name: 'Imprimer 3 étiquettes' })).toBeInTheDocument()
    expect(screen.queryByText('Ancienne réserve')).not.toBeInTheDocument()
  })
  it('le magasinier ne tient pas les services de soins', async () => {
    open(MAGASINIER, '/magasin/parametres/destinations')
    expect(await screen.findByRole('button', { name: 'Modifier Informatique' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier Maternité' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nouvelle destination' }))
    expect(within(screen.getByLabelText('Type')).queryByRole('option', { name: 'Soins' })).not.toBeInTheDocument()
  })
  it('l’administrateur les tient toutes', async () => {
    open(ADMIN, '/magasin/parametres/destinations')
    expect(await screen.findByRole('button', { name: 'Modifier Maternité' })).toBeInTheDocument()
    expect(screen.queryByText('← Tous les paramètres')).not.toBeInTheDocument()
  })
  it('l’historique montre l’avant, l’après et le motif', async () => {
    service.listHistory.mockResolvedValue([{ id: 7, occurred_at: '2026-12-29T10:00:00Z', author: 'Firmin', section: 'LOCATIONS', action: 'UPDATE', label: 'MAG01-Z9', changes: [{ field: 'is_active', before: true, after: false }], reason: 'vidée' } as HistoryRow])
    open(MAGASINIER, '/magasin/parametres/historique')
    expect(await screen.findByText('Désactivation')).toBeInTheDocument()
    expect(screen.getByText('Motif : vidée')).toBeInTheDocument()
    expect(screen.getByText('MAG01-Z9')).toBeInTheDocument()
  })
})
