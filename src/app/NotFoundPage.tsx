import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <section className="text-center">
      <h1 className="text-2xl font-semibold">Page introuvable</h1>
      <p className="mt-2 text-slate-600">L'adresse demandée n'existe pas.</p>
      <Link to="/" className="mt-6 inline-block text-brand-600 underline">
        Retour à l'accueil
      </Link>
    </section>
  )
}
