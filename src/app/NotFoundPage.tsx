import { Link } from 'react-router'
import { ModulePage } from '@/core/ui/ModulePage'

export function NotFoundPage() {
  return (
    <ModulePage color="admin" title="Page introuvable">
      <p className="text-slate-700">L'adresse demandée n'existe pas.</p>
      <Link to="/" className="mt-4 inline-block font-medium text-brand-600 underline">
        Retour au tableau de bord
      </Link>
    </ModulePage>
  )
}
