import type { useLabTestOpenOrders } from '../../hooks/useLab'
/** « 3 demandes en cours comprennent cet examen » : lu au moment de retirer (n°87). */
export function OpenOrdersLine({ query }: { query: ReturnType<typeof useLabTestOpenOrders> }) {
  if (query.isPending) return <p>Recherche des demandes en cours…</p>
  if (query.isError) return <p role="alert" className="text-red-800">{query.error.message}</p>
  const n = query.data
  return (
    <p>
      {n === 0
        ? 'Aucune demande en cours ne comprend cet examen.'
        : `${n} demande${n > 1 ? 's' : ''} en cours ${n > 1 ? 'comprennent' : 'comprend'} cet examen, pas encore rendu.`}
    </p>
  )
}
