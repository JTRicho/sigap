import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { checkPeriod, csvDateTimeOf, presetOf, presetPeriod, toCsv } from './components/reportUtils'
import * as pharmacyService from './services/pharmacyService'
import type { DashboardRow, MovementReportRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    getStock: vi.fn(), getDashboard: vi.fn(), getBatchReport: vi.fn(), getReceiptReport: vi.fn(), getMovementReport: vi.fn(),
    getServiceIssueReport: vi.fn(), getActConsumptionReport: vi.fn(), getPatientConsumptionReport: vi.fn(), getInventoryReport: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const DF: UserContext = { ...BASE_USER, userId: 'u-df', displayName: 'Paul Finances', permissions: ['patient.view', 'pharmacy.view', 'pharmacy.reports'] }
const PHARMACIEN: UserContext = {
  ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien', permissions: ['patient.view', 'pharmacy.view', 'pharmacy.reports', 'pharmacy.patient_reports'],
}
const AUDITEUR: UserContext = { ...BASE_USER, userId: 'u-au', displayName: 'Auditeur', permissions: ['pharmacy.reports'] }
const MEDECIN: UserContext = { ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'pharmacy.request'] }

const DASHBOARD = {
  stock_value: 886060, blocked_value: 35000, expired_value: 3000, active_product_count: 22, out_of_stock_count: 1, below_minimum_count: 5,
  expiring_batch_count: 1, expired_batch_count: 1, blocked_batch_count: 1, uncosted_batch_count: 0, submitted_request_count: 2,
  to_serve_request_count: 1, open_inventory_count: 0, loss_value: 20, adjustment_value: -157200, receipt_value: 120000,
  service_issues: [{ service_id: 's1', service_name: 'Consultations', quantity: 30, value: 4500 }],
} as unknown as DashboardRow

function movement(over: Partial<MovementReportRow> = {}): MovementReportRow {
  return {
    movement_id: 'm1', performed_at: '2026-12-20T21:12:00Z', movement_type: 'DAMAGE', product_id: 'p1', product_code: 'PARA-500',
    product_name: 'Paracétamol 500 mg', batch_number: 'PARA-L2', expiry_date: '2028-01-01', quantity: -2, unit_cost: 10,
    movement_value: -20, cost_missing: false, reason: 'Flacon cassé; renversé', occurred_on: '2026-12-20', document_reference: null,
    performed_by: 'u-ph', performed_by_name: 'Dr Agossou', service_name: 'Consultations', supplier_name: null, receipt_number: null,
    request_number: 'DMP-2026-000003', handover_number: null, return_number: 'RET-2026-000004', inventory_number: null, total_count: 1,
    ...over,
  } as MovementReportRow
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
  service.getDashboard.mockResolvedValue(DASHBOARD)
  service.getBatchReport.mockResolvedValue([])
  service.getReceiptReport.mockResolvedValue([])
  service.getMovementReport.mockResolvedValue([movement()])
  service.getServiceIssueReport.mockResolvedValue([])
  service.getActConsumptionReport.mockResolvedValue([])
  service.getPatientConsumptionReport.mockResolvedValue([])
  service.getInventoryReport.mockResolvedValue([])
})

describe('périodes et export', () => {
  it('préréglages et contrôles de période', () => {
    expect(presetPeriod('month', '2026-12-20')).toEqual({ from: '2026-12-01', to: '2026-12-20' })
    expect(presetPeriod('last-month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(presetPeriod('30', '2026-12-20')).toEqual({ from: '2026-11-21', to: '2026-12-20' })
    expect(checkPeriod({ from: '2026-12-21', to: '2026-12-20' })).toMatch(/après/)
    expect(checkPeriod({ from: '2025-01-01', to: '2026-12-20' })).toMatch(/un an/)
    expect(checkPeriod({ from: '2025-12-20', to: '2026-12-20' })).toBeNull()
  })

  it('CSV pour tableur français : « ; », guillemets, virgule décimale', () => {
    const csv = toCsv([
      { label: 'Produit', show: () => null, csv: (r: { p: string; v: number }) => r.p },
      { label: 'Valeur', show: () => null, csv: (r: { p: string; v: number }) => r.v },
    ], [{ p: 'Sirop "enfant"; 100 ml', v: 2.5 }])
    expect(csv).toBe('\uFEFFProduit;Valeur\r\n"Sirop ""enfant""; 100 ml";2,5\r\n')
  })

  it('CSV : pas de formule exécutée, dates à l’heure du Bénin', () => {
    const cols = [{ label: 'Motif', show: () => null, csv: (r: { m: string }) => r.m }]
    expect(toCsv(cols, [{ m: '=HYPERLINK("x")' }])).toContain(`"'=HYPERLINK(""x"")"`)
    expect(toCsv(cols, [{ m: '-2 boîtes' }])).toContain("'-2 boîtes")
    expect(csvDateTimeOf('2026-12-20T23:30:00Z')).toBe('21/12/2026 00:30')
    expect(presetOf({ from: '2026-12-01', to: '2026-12-20' }, '2026-12-20')).toBe('month')
    expect(presetOf({ from: '2026-12-02', to: '2026-12-20' }, '2026-12-20')).toBe('custom')
  })
})

describe('tableau de bord et états', () => {
  it('le directeur financier voit le tableau de bord', async () => {
    loginAs(DF)
    renderAt('/pharmacie/tableau-de-bord')
    expect(await screen.findByText('886 060 FCFA')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Lots qui périment bientôt/ })).toHaveAttribute('href', '/pharmacie/etats?etat=lots&lots=EXPIRING')
    expect(screen.getByText('−157 200 FCFA')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Sorties par service' })).getByText('Consultations')).toBeInTheDocument()
    expect(service.getDashboard.mock.calls[0][0]).toBe('f1')
  })

  it('changer de période recharge l’activité', async () => {
    loginAs(DF)
    renderAt('/pharmacie/tableau-de-bord')
    await screen.findByText('886 060 FCFA')
    await userEvent.selectOptions(screen.getByLabelText('Période'), '365')
    await waitFor(() => expect(service.getDashboard).toHaveBeenCalledTimes(2))
    const p = service.getDashboard.mock.calls[1][1]
    expect(p.to > p.from).toBe(true)
    // Les liens vers les états gardent la période choisie.
    expect(screen.getByRole('link', { name: /Pertes, casses/ })).toHaveAttribute('href', `/pharmacie/etats?etat=mouvements&types=pertes&du=${p.from}&au=${p.to}`)
  })

  it('un état ouvert depuis un lien garde sa période', async () => {
    loginAs(DF)
    renderAt('/pharmacie/etats?etat=mouvements&types=pertes&du=2026-11-01&au=2026-11-30')
    await screen.findByText('Casse ou détérioration')
    expect(service.getMovementReport.mock.calls[0][1]).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(screen.getByText(/du 01\/11\/2026 au 30\/11\/2026/)).toBeInTheDocument()
  })

  it('l’auditeur ne voit pas de lien vers des pages qui lui sont fermées', async () => {
    loginAs(AUDITEUR)
    renderAt('/pharmacie/tableau-de-bord')
    await screen.findByText('886 060 FCFA')
    expect(screen.queryByRole('link', { name: /Demandes à examiner/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Inventaire en cours/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Produits en rupture/ })).not.toBeInTheDocument()
  })

  it('le directeur financier ne voit pas l’état nominatif', async () => {
    loginAs(DF)
    renderAt('/pharmacie/etats?etat=patients')
    const select = await screen.findByLabelText('État')
    expect(within(select).queryByRole('option', { name: /par patient/ })).not.toBeInTheDocument()
    expect(select).toHaveValue('lots')
    expect(service.getPatientConsumptionReport).not.toHaveBeenCalled()
  })

  it('le pharmacien a l’état des consommations par patient', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/etats?etat=patients')
    expect(await screen.findByText(/Données de santé nominatives/)).toBeInTheDocument()
    await waitFor(() => expect(service.getPatientConsumptionReport).toHaveBeenCalled())
  })

  it('journal des mouvements filtré sur les pertes, liste coupée signalée', async () => {
    loginAs(DF)
    service.getMovementReport.mockResolvedValue([movement({ total_count: 1500 })])
    renderAt('/pharmacie/etats?etat=mouvements&types=pertes')
    expect(await screen.findByText('Casse ou détérioration')).toBeInTheDocument()
    expect(service.getMovementReport.mock.calls[0][2]).toEqual(['LOSS', 'DAMAGE', 'EXPIRY', 'RECALL'])
    expect(screen.getByText(/premières lignes sur 1500/)).toBeInTheDocument()
    expect(screen.getByText(/sur les 1 lignes affichées seulement|sur les 1 lignes affichées/)).toBeInTheDocument()
    expect(screen.getByText('RET-2026-000004')).toBeInTheDocument()
  })

  it('un rôle qui n’a que les états arrive sur le tableau de bord', async () => {
    loginAs(AUDITEUR)
    const router = renderAt('/pharmacie')
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/tableau-de-bord'))
    expect(service.getStock).not.toHaveBeenCalled()
  })

  it('le médecin n’a pas accès aux états', async () => {
    loginAs(MEDECIN)
    renderAt('/pharmacie/etats')
    expect(await screen.findByText(/accès/)).toBeInTheDocument()
    expect(service.getBatchReport).not.toHaveBeenCalled()
  })
})
