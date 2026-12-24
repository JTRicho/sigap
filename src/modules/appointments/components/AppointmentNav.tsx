import { NavLink } from 'react-router'
import { useCan } from '@/core/auth/useAuth'

const LINKS = [
  { to: '/rendez-vous', label: 'Agenda', end: true },
  { to: '/rendez-vous/appels', label: 'Appels de la veille' },
  { to: '/rendez-vous/controles', label: 'Contrôles à programmer' },
  { to: '/rendez-vous/horaires', label: 'Horaires et absences' },
]

/** Onglets du module ; en lecture seule, l'agenda suffit. */
export function AppointmentNav() {
  const manageAll = useCan('appointment.manage')
  const manageOwn = useCan('appointment.manage_own')
  const view = useCan('appointment.view')
  const settings = useCan('admin.manage_settings')
  const links = [
    ...(view && (manageAll || manageOwn) ? LINKS : view && settings ? LINKS.slice(0, 1) : []),
    ...(settings ? [{ to: '/rendez-vous/rappels', label: 'Rappels automatiques', end: false }] : []),
  ]
  // Un seul onglet n'apprend rien.
  if (links.length < 2) return null
  return (
    <nav aria-label="Rendez-vous" className="-mt-1 flex flex-wrap gap-1 border-b border-slate-200">
      {links.map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}
