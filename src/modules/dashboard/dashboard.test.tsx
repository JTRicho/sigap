import { screen, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ServiceError } from '@/core/data/serviceError'
import { axisTop, CHARTS, comparison, figureNote, formatDuration, formatValue, levelsText, pointName, shiftText } from './components/dashboardDisplay'
import { DashboardPanel } from './components/DashboardPanel'
import * as dashboardService from './services/dashboardService'
import type { Dashboard } from './types'

vi.mock('./services/dashboardService', () => ({ getDashboard: vi.fn() }))
const getDashboard = vi.mocked(dashboardService.getDashboard)

const DOCTOR = { code: 'MEDECIN_GENERALISTE', name: 'Médecin généraliste' }
const URGENT = { code: 'URGENTISTE', name: 'Urgentiste' }
function board(over: Partial<Dashboard> = {}): Dashboard {
  return {
    role: DOCTOR.code, roles: [DOCTOR],
    tasks: [
      { key: 'consultation_waiting', value: 3, alert: 1 },
      { key: 'drafts', value: 2, alert: 0, target: 'c-1' },
      { key: 'lab_results', value: 0, alert: 0 },
    ],
    figures: [
      { key: 'my_consultations_today', value: 5, previous: 2 },
      { key: 'consultation_wait', value: null, base: 0 },
    ],
    chart: { key: 'my_consultations_by_day', points: [{ label: '2026-12-24', values: [4] }, { label: '2026-12-25', values: [5] }] },
    own: null, computed_at: '2026-12-25T09:00:00Z', ...over,
  }
}
function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><DashboardPanel facilityId="f1" /></MemoryRouter>
    </QueryClientProvider>,
  )
}
beforeEach(() => getDashboard.mockReset())

describe('DashboardPanel', () => {
  it('montre les compteurs avec leur lien, les chiffres et le graphique', async () => {
    getDashboard.mockResolvedValue(board())
    show()
    const waiting = await screen.findByRole('link', { name: /Patients en attente de consultation/ })
    expect(waiting).toHaveAttribute('href', '/file-attente')
    expect(waiting).toHaveTextContent('dont 1 urgent')
    expect(screen.getByRole('link', { name: /Mes consultations à signer/ })).toHaveAttribute('href', '/consultations/c-1')
    expect(screen.getByText(/^3 de plus que/)).toBeInTheDocument()
    expect(screen.getByText('Aucun patient appelé')).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: '25/12/2026 — 5' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Mes profils' })).not.toBeInTheDocument()
  })

  it('ignore un indicateur que cet écran ne connaît pas encore', async () => {
    getDashboard.mockResolvedValue(board({ tasks: [{ key: 'nouveau', value: 9, alert: 0 }], figures: [{ key: 'nouveau', value: 9 }], chart: { key: 'nouveau', points: [] } }))
    show()
    expect(await screen.findByText('Chiffres clés')).toBeInTheDocument()
    expect(screen.queryByText('9')).not.toBeInTheDocument()
  })

  it('un onglet par profil : demande celui choisi', async () => {
    getDashboard.mockImplementation(async (_f, role) => board({ role: role ?? DOCTOR.code, roles: [DOCTOR, URGENT] }))
    show()
    expect(await screen.findByRole('button', { name: 'Médecin généraliste' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Urgentiste' }))
    expect(getDashboard).toHaveBeenLastCalledWith('f1', 'URGENTISTE')
    expect(screen.getByRole('button', { name: 'Urgentiste' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('profil choisi en panne : on peut revenir à l’autre', async () => {
    getDashboard.mockImplementation(async (_f, role) => {
      if (role === URGENT.code) throw new ServiceError('Erreur serveur.')
      return board({ roles: [DOCTOR, URGENT] })
    })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Urgentiste' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Erreur serveur.')
    await userEvent.click(screen.getByRole('button', { name: 'Médecin généraliste' }))
    expect(await screen.findByText('Chiffres clés')).toBeInTheDocument()
  })

  it('soins en retard : service nommé et ouvert ; caisse fermée : le dit ; singulier pour un seul', async () => {
    getDashboard.mockResolvedValue(board({ tasks: [
      { key: 'overdue_cares', value: 3, alert: 3, target: 's-1', split: [{ name: 'Maternité', value: 2 }, { name: 'Médecine', value: 1 }] },
      { key: 'to_bill', value: 4, alert: 0, closed: true },
      { key: 'identity_pending', value: 1, alert: 0 },
    ] }))
    show()
    const late = await screen.findByRole('link', { name: /Soins d’hospitalisation en retard/ })
    expect(late).toHaveAttribute('href', '/hospitalisation/plan-de-soins?service=s-1')
    expect(late).toHaveTextContent('2 Maternité · 1 Médecine')
    expect(screen.getByRole('link', { name: /Actes et séjours à facturer/ })).toHaveTextContent('Ouvrez votre caisse')
    expect(screen.getByRole('link', { name: /Patient inconnu à identifier/ })).toBeInTheDocument()
  })

  it('graphiques par mois à trois séries, et par type d’appareil', async () => {
    getDashboard.mockResolvedValue(board({
      tasks: [{ key: 'operative_reports', value: 1, alert: 1, target: 's-1' }, { key: 'batches_expired', value: 2, alert: 2 }],
      chart: { key: 'deliveries_by_month', points: [{ label: '2026-11-01', values: [4, 0, 1] }, { label: '2026-12-01', values: [3, 1, 2] }] },
    }))
    show()
    expect(await screen.findByRole('link', { name: /Mon compte rendu opératoire à signer/ })).toHaveAttribute('href', '/bloc/s-1')
    expect(screen.getByRole('link', { name: /Lots périmés encore en stock/ })).toHaveAttribute('href', '/pharmacie/etats?etat=lots&lots=EXPIRED')
    expect(screen.getByRole('listitem', { name: 'Décembre 2026 — Voie basse : 3, Avec instruments : 1, Césarienne : 2' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Mois', hidden: true })).toBeInTheDocument()
  })

  it('direction : listes comptées ensemble, compteur sans écran, séries côte à côte', async () => {
    getDashboard.mockResolvedValue(board({
      tasks: [
        { key: 'purchases_to_decide', value: 3, alert: 1, target: 'ORDERS', split: [{ name: 'ORDERS', value: 1 }, { name: 'INVOICES', value: 2 }] },
        { key: 'payments_to_sign', value: 0, alert: 0, split: [] },
        { key: 'payments_to_complete', value: 1, alert: 0, target: 'STAFF', split: [{ name: 'STAFF', value: 1 }] },
        { key: 'accounts_after_departure', value: 1, alert: 1 },
      ],
      chart: { key: 'billed_collected_by_month', points: [{ label: '2026-11-01', values: [900, 700] }, { label: '2026-12-01', values: [500, 0] }] },
    }))
    show()
    const purchases = await screen.findByRole('link', { name: /Achats qui attendent votre avis, votre accord ou votre signature/ })
    expect(purchases).toHaveAttribute('href', '/achats/commandes')
    expect(purchases).toHaveTextContent(/dont 1 urgente.*1 dépassement de commande · 2 factures/)
    expect(screen.getByRole('link', { name: /Paiements à signer/ })).toHaveAttribute('href', '/tresorerie/paiements')
    expect(screen.getByRole('link', { name: /Paiement signé à faire partir, hors espèces/ })).toHaveAttribute('href', '/personnel/paiements?filtre=TO_PAY')
    expect(screen.getByText('Compte encore ouvert après un départ')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /après un départ/ })).not.toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: /Novembre 2026 — Facturé : 900.FCFA, Encaissé : 700.FCFA/ })).toBeInTheDocument()
  })

  it('nom des points : semaine, code connu, code inconnu', () => {
    expect(pointName({ label: '2026-12-21', values: [1] }, CHARTS.my_surgeries_by_week)).toBe('Semaine du 21/12/2026')
    expect(pointName({ label: 'XRAY', values: [1] }, CHARTS.imaging_by_modality)).toBe('Radiographie')
    expect(pointName({ label: 'PET', values: [1] }, CHARTS.imaging_by_modality)).toBe('PET')
    expect(pointName({ label: 2, values: [1] }, CHARTS.surgeries_by_asa)).toBe('ASA 2 : maladie légère')
  })

  it('profil sans tableau de bord : ni titre ni erreur', async () => {
    getDashboard.mockResolvedValue(board({ role: null, roles: [], tasks: [], figures: [], chart: null, own: { shift: null, leave_days: 12.5 } }))
    show()
    expect(await screen.findByText(/12,5 jours/)).toBeInTheDocument()
    expect(screen.queryByText('Chiffres clés')).not.toBeInTheDocument()
  })

  it('en cas de panne : le dit et propose de réessayer', async () => {
    getDashboard.mockRejectedValueOnce(new ServiceError('Connexion impossible.')).mockResolvedValue(board())
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible.')
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Chiffres clés')).toBeInTheDocument()
  })
})

describe('textes', () => {
  const now = new Date('2026-12-25T09:00:00Z')
  it('durées', () => {
    expect([0, 59.6, 65, 1500].map(formatDuration)).toEqual(['0 min', '1 h 00', '1 h 05', '1 j 1 h'])
  })
  it('comparaisons', () => {
    expect(comparison(5, 2, 'day', now)).toBe('3 de plus que vendredi dernier à la même heure')
    expect(comparison(1, 2, 'month', now)).toBe('1 de moins que le mois dernier à la même date')
    expect(comparison(2, 2, 'day', now)).toBe('Autant que vendredi dernier à la même heure')
    expect(comparison(12000, 10000, 'month', now, 'fcfa').replace(/\s/g, ' ')).toBe('2 000 FCFA de plus que le mois dernier à la même date')
    expect(figureNote({ key: 'treasury_cash', value: 0, base: 36 })).toMatch(/^sans 36 documents pas encore comptabilisés/)
    expect(figureNote({ key: 'orders_open', value: 2, base: 12000 }).replace(/\s/g, ' ')).toBe('pour 12 000 FCFA')
    expect([formatValue(1.5, 'hours'), formatValue(1, 'days'), formatValue(3.5, 'days')].map((t) => t.replace(/\s/g, ' '))).toEqual(['1,5 h', '1 jour', '3,5 jours'])
    expect(figureNote({ key: 'no_show_rate', value: 10, base: 20 })).toBe('sur 20 rendez-vous')
  })
  it('axe : juste au-dessus du maximum, moitié entière', () => {
    expect([0, 1, 3, 5, 11, 25, 99, 100, 101].map(axisTop)).toEqual([2, 2, 4, 6, 20, 40, 100, 100, 200])
  })
  it('couleurs de tri', () => {
    expect(levelsText([{ level: null, name: null, value: 1 }, { level: 2, name: 'Très urgent', value: 2 }])).toBe('1\u00a0à\u00a0trier · 2\u00a0orange')
  })
  it('service', () => {
    const at = (starts_at: string, ends_at: string) => shiftText({ starts_at, ends_at }, now)
    expect(at('2026-12-25T07:00:00Z', '2026-12-25T15:00:00Z')).toBe('prévu en ce moment, jusqu’à 16:00')
    expect(at('2026-12-25T13:00:00Z', '2026-12-25T18:00:00Z')).toBe('aujourd’hui de 14:00 à 19:00')
    expect(at('2026-12-26T06:00:00Z', '2026-12-26T13:00:00Z')).toBe('demain de 07:00 à 14:00')
  })
})
