import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { serviceReminder } from './components/serviceReminder'
import * as hrService from './services/hrService'
import * as scheduleService from './services/scheduleService'
import type { AttendanceRow, Employee } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/hrService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/hrService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/scheduleService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/scheduleService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: (now?: Date) => (now ? original.todayIso(now) : '2026-12-24') }
})

const auth = vi.mocked(authService)
const hr = vi.mocked(hrService)
const service = vi.mocked(scheduleService)

const AGENT: UserContext = { userId: 'u1', displayName: 'Awa', facilityId: null, facilityName: null, roleLabels: [], permissions: ['hr.self', 'appointment.view'] }
const row = (over: Partial<AttendanceRow> = {}) => ({
  work_date: '2026-12-24', shift_id: 's1', shift_name: 'Matin', starts_at: '2026-12-24T06:00:00Z', ends_at: '2026-12-24T13:00:00Z', clocked_in_at: null, clocked_out_at: null, state: 'EXPECTED', ...over,
}) as AttendanceRow
const PRESENT = row({ state: 'PRESENT', clocked_in_at: '2026-12-24T06:05:00Z' })

let notify: ((session: never) => void) | undefined

function open(path = '/', who = AGENT) {
  auth.onSessionChange.mockImplementation((callback) => {
    notify = callback as never
    queueMicrotask(() => callback({ user: { id: who.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(who)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  sessionStorage.clear()
  hr.getOwnEmployee.mockResolvedValue({ id: 'e1', facility_id: 'f1' } as Employee)
  service.listOwnAttendance.mockResolvedValue([])
  auth.signOut.mockImplementation(async () => notify?.(null as never))
})

describe('ce qu’il faut rappeler', () => {
  const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`)
  const kind = (rows: AttendanceRow[], time = '08:00') => serviceReminder(rows, '2026-12-24', at(time))?.kind ?? null

  it('suit le planning du jour et le pointage', () => {
    expect(kind([])).toBe('NOT_PLANNED')
    expect(kind([row()])).toBe('EXPECTED')
    expect(kind([row({ state: 'UPCOMING' })], '04:30')).toBe('EXPECTED')
    expect(kind([row({ state: 'UPCOMING' })], '02:00')).toBe('LATER')
    expect(kind([row({ state: 'MISSING' })], '18:00')).toBe('MISSED')
    expect(kind([row({ state: 'DONE' })], '18:00')).toBeNull()
    expect(kind([PRESENT])).toBeNull()
  })

  it('compte la nuit commencée hier, pas un oubli d’hier', () => {
    expect(kind([row({ work_date: '2026-12-23' })])).toBe('EXPECTED')
    expect(kind([row({ work_date: '2026-12-23', state: 'MISSING' })])).toBe('NOT_PLANNED')
    expect(kind([row({ work_date: '2026-12-23', state: 'OVERDUE', clocked_in_at: '2026-12-23T06:00:00Z' })])).toBe('STILL_OPEN')
    const night = row({ work_date: '2026-12-23', state: 'DONE', clocked_in_at: '2026-12-23T20:00:00Z', clocked_out_at: '2026-12-24T06:05:00Z' })
    expect(kind([night])).toBeNull()
    expect(kind([{ ...night, clocked_out_at: '2026-12-23T22:30:00Z' }])).toBe('NOT_PLANNED')
  })
})

describe('à la connexion', () => {
  it('rappelle de noter la prise de service, et la note', async () => {
    service.listOwnAttendance.mockResolvedValue([row()])
    open()
    expect(await screen.findByText(/Pensez à noter votre prise de service/)).toHaveTextContent('matin, 07:00 à 14:00')
    service.listOwnAttendance.mockResolvedValue([PRESENT])
    await userEvent.click(screen.getByRole('button', { name: 'Je prends mon service' }))
    expect(service.clockIn).toHaveBeenCalledWith(false, expect.anything())
    expect(await screen.findByText(/Prise de service notée à/)).toBeInTheDocument()
  })

  it('dit qu’on n’est pas au planning ; fermé, il ne revient qu’à la connexion suivante', async () => {
    open()
    expect(await screen.findByText(/Vous n’êtes pas au planning aujourd’hui/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(screen.queryByText(/pas au planning/)).not.toBeInTheDocument()
    expect(sessionStorage.getItem('sigap.dismissed.u1')).toContain('2026-12-24')
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
    expect(sessionStorage.getItem('sigap.dismissed.u1')).toBeNull()
  })

  it('garde le message et dit pourquoi si la base refuse', async () => {
    service.clockIn.mockRejectedValue(new ServiceError('Votre arrivée est déjà notée le 24/12 à 07h05.', '22023'))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Je prends mon service' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('déjà notée')
  })

  it('ne dit rien sans dossier du personnel, ni en cas de panne', async () => {
    hr.getOwnEmployee.mockResolvedValue(null)
    open()
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument()
    await waitFor(() => expect(service.listOwnAttendance).toHaveBeenCalled())
    expect(screen.queryByText(/au planning/)).not.toBeInTheDocument()
  })

  it('ne dit rien si le planning ne peut pas être lu', async () => {
    service.listOwnAttendance.mockRejectedValue(new ServiceError('Réseau coupé.'))
    open()
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument()
    await waitFor(() => expect(service.listOwnAttendance).toHaveBeenCalled())
    expect(screen.queryByText(/au planning/)).not.toBeInTheDocument()
  })
})

describe('à la déconnexion', () => {
  async function quit() {
    await userEvent.click(await screen.findByRole('button', { name: 'Se déconnecter' }))
  }

  it('demande si le service est fini, puis note le départ et quitte', async () => {
    service.listOwnAttendance.mockResolvedValue([PRESENT])
    open()
    await quit()
    const dialog = await screen.findByRole('alertdialog', { name: 'Avez-vous terminé votre service ?' })
    expect(dialog).toHaveTextContent('07:05')
    expect(auth.signOut).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Oui, noter mon départ et quitter' }))
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce())
    expect(service.clockOut).toHaveBeenCalledWith(null, expect.anything())
  })

  it('« je reviens » quitte sans noter de départ', async () => {
    service.listOwnAttendance.mockResolvedValue([PRESENT])
    open()
    await quit()
    await userEvent.click(await screen.findByRole('button', { name: /je reviens/ }))
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce())
    expect(service.clockOut).not.toHaveBeenCalled()
  })

  describe('sans réponse', () => {
    beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
    afterEach(() => { vi.useRealTimers() })
    const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const press = async (name: RegExp) => user().click(await screen.findByRole('button', { name }))

    it('de la personne : déconnecte au bout d’une minute, sans noter de départ', async () => {
      service.listOwnAttendance.mockResolvedValue([PRESENT])
      open()
      await press(/Se déconnecter/)
      await screen.findByRole('alertdialog')
      await act(() => vi.advanceTimersByTimeAsync(50_000))
      expect(auth.signOut).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(11_000))
      expect(auth.signOut).toHaveBeenCalledOnce()
      expect(service.clockOut).not.toHaveBeenCalled()
    })

    it('de la base à l’ouverture : part au bout de trois secondes', async () => {
      open()
      const button = await screen.findByRole('button', { name: 'Se déconnecter' })
      service.listOwnAttendance.mockReturnValue(new Promise(() => {}))
      await user().click(button)
      await act(() => vi.advanceTimersByTimeAsync(3100))
      expect(auth.signOut).toHaveBeenCalledOnce()
    })

    it('de la base à l’envoi du départ : rend la main et le dit', async () => {
      service.listOwnAttendance.mockResolvedValue([PRESENT])
      service.clockOut.mockReturnValue(new Promise(() => {}))
      open()
      await press(/Se déconnecter/)
      await press(/Oui, noter mon départ/)
      expect(screen.getByRole('button', { name: /je reviens/ })).toBeDisabled()
      await act(() => vi.advanceTimersByTimeAsync(8100))
      expect(screen.getByRole('alert')).toHaveTextContent('votre départ n’est peut-être pas noté')
      await press(/je reviens/)
      expect(auth.signOut).toHaveBeenCalledOnce()
    })
  })

  it('un départ refusé laisse la personne choisir', async () => {
    service.listOwnAttendance.mockResolvedValue([PRESENT])
    service.clockOut.mockRejectedValue(new ServiceError('Aucune arrivée en cours.', '22023'))
    open()
    await quit()
    await userEvent.click(await screen.findByRole('button', { name: 'Oui, noter mon départ et quitter' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucune arrivée en cours.')
    expect(auth.signOut).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Rester connecté(e)' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeEnabled()
  })

  it('part sans question si l’on n’est pas au travail, ou si la base ne répond pas', async () => {
    service.listOwnAttendance.mockRejectedValue(new ServiceError('Réseau coupé.'))
    open()
    await quit()
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('menu', () => {
  it('place « Mon dossier » entre l’accueil et la date, qui ouvre l’agenda', async () => {
    hr.getOwnEmployee.mockResolvedValue(null)
    const router = open()
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' })
    const links = within(menu).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Tableau de bord', 'Mon dossier', expect.stringContaining('Agenda.')])
    expect(links[2]).toHaveAttribute('href', '/rendez-vous')
    await userEvent.click(links[1])
    await waitFor(() => expect(router.state.location.pathname).toBe('/personnel/mon-dossier'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mon dossier' })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Mon dossier' })).toHaveAttribute('aria-current', 'page')
  })

  it('garde une date simple pour qui n’a pas l’agenda, et distingue « Personnel » de « Mon dossier »', async () => {
    open('/personnel/annuaire', { ...AGENT, permissions: ['hr.self', 'hr.view'] })
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' })
    expect(within(menu).getByRole('img', { name: /Aujourd'hui/ })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Personnel' })).toHaveAttribute('aria-current', 'page')
    expect(within(menu).getByRole('link', { name: 'Mon dossier' })).not.toHaveAttribute('aria-current')
  })
})
