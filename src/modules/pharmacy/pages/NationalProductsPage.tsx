import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { NationalImportForm } from '../components/NationalImportForm'
import { draftFromNational, importSummary, NATIONAL_STATUS_LABELS } from '../components/nationalProducts'
import { NationalStatusBadge } from '../components/Parts'
import { formatUnitCost } from '../components/pharmacyDisplay'
import { PharmacyNav } from '../components/PharmacyNav'
import { ProductForm } from '../components/ProductForm'
import { useLastNationalImport, useNationalProducts } from '../hooks/usePharmacy'
import { NATIONAL_PAGE_SIZE } from '../services/pharmacyService'
import type { NationalProductRow, NationalProductStatus } from '../types'

const STATUSES = Object.keys(NATIONAL_STATUS_LABELS) as NationalProductStatus[]

/** Texte recherché, une fois la frappe finie. */
function useDebounced(value: string, delay = 300): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

/** Nouvelle fiche préremplie depuis le répertoire : rien n'est enregistré sans le pharmacien. */
function NewFromNational({ source, onCancel }: { source: NationalProductRow; onCancel: () => void }) {
  const navigate = useNavigate()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section aria-labelledby="from-national" className="space-y-3">
      <h2 id="from-national" ref={heading} tabIndex={-1} className="font-semibold text-(--mod) outline-none">Nouvelle fiche depuis le répertoire national</h2>
      <p className="text-sm text-slate-700">
        {source.designation} · {source.authorization_number} <NationalStatusBadge status={source.status} />
        {source.expires_on && source.status !== 'REMOVED' && ` (${source.status === 'EXPIRED' ? 'expirée le' : 'jusqu’au'} ${formatDate(source.expires_on)})`}
      </p>
      {source.status !== 'VALID' && (
        <p role="note" className="max-w-3xl rounded-sm bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {source.status === 'EXPIRED' ? 'D’après la liste, cette autorisation est expirée.'
            : source.status === 'REMOVED' ? 'Ce produit ne figure plus dans la liste.'
            : 'La liste ne donne pas de date d’expiration.'}{' '}
          Vérifiez auprès de l’ABMed avant d’acheter ce produit.
        </p>
      )}
      <p className="max-w-3xl text-sm text-slate-700">
        Vérifiez d’abord que ce produit n’est pas déjà dans vos « Produits ». La fiche est proposée d’après la désignation : vérifiez le dosage, la forme, l’unité et le nombre
        d’unités par boîte, complétez ce qui est vide, puis cochez s’il faut une prescription.
      </p>
      <ProductForm key={source.id} product={null} draft={draftFromNational(source)} locked={false} onCancel={onCancel}
        onSaved={(p) => navigate(`/pharmacie/produits/${p.id}`)} />
    </section>
  )
}

/** Répertoire national des produits homologués (ABMed), à part des produits de la pharmacie. */
export function NationalProductsPage() {
  const canEdit = useCan('pharmacy.manage_catalog')
  const last = useLastNationalImport()
  const [text, setText] = useState('')
  const [status, setStatus] = useState<NationalProductStatus | ''>('')
  const [vaccinesOnly, setVaccinesOnly] = useState(false)
  const query = useDebounced(text.trim())
  // La page demandée ne vaut que pour la recherche où elle a été choisie.
  const filter = JSON.stringify([query, status, vaccinesOnly])
  const [paging, setPaging] = useState({ filter, page: 0 })
  const page = paging.filter === filter ? paging.page : 0
  const results = useNationalProducts({ query, status, vaccinesOnly, page })
  const [importing, setImporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [source, setSource] = useState<NationalProductRow | null>(null)
  // « Annuler » ramène à la recherche, clavier compris.
  const searchInput = useRef<HTMLInputElement>(null)
  const backToSearch = useRef(false)
  useEffect(() => {
    if (!source && backToSearch.current) {
      backToSearch.current = false
      searchInput.current?.focus()
    }
  }, [source])

  const rows = results.data ?? []
  const total = rows[0]?.total_count ?? 0
  const pages = Math.ceil(total / NATIONAL_PAGE_SIZE)

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : répertoire national">
      <PharmacyNav />
      {source ? <NewFromNational source={source} onCancel={() => { backToSearch.current = true; setSource(null) }} /> : (
        <div className="space-y-4">
          <div className="max-w-4xl space-y-1 text-sm text-slate-700">
            <p>
              Produits de santé homologués au Bénin, d’après la liste publiée par l’ABMed. Ce n’est pas le stock de la pharmacie.
            </p>
            {last.isError ? <p role="alert" className="text-red-800">{last.error.message}</p> : last.data ? (
              <p>Liste du <strong>{formatDate(last.data.extracted_on)}</strong> : {last.data.row_count.toLocaleString('fr-FR')} produits.
                Une autorisation renouvelée depuis peut encore y paraître expirée.</p>
            ) : last.isSuccess && (
              <p>Aucune liste importée pour l’instant.{!canEdit && ' Le pharmacien l’importe.'}</p>
            )}
          </div>
          {message && <p role="status" className="text-sm font-medium text-emerald-900">{message}</p>}
          {canEdit && (importing ? (
            <NationalImportForm onCancel={() => setImporting(false)}
              onDone={(r) => { setImporting(false); setMessage(importSummary(r)) }} />
          ) : (
            <Button variant="outline" onClick={() => { setMessage(null); setImporting(true) }}>
              {last.data ? 'Mettre à jour la liste' : 'Importer la liste'}
            </Button>
          ))}

          {last.data && (
            <>
              <div className="flex flex-wrap items-end gap-4">
                <div className="w-96 max-w-full">
                  <label htmlFor="national-search" className="mb-1 block text-sm font-semibold text-(--mod)">Rechercher</label>
                  <input id="national-search" ref={searchInput} type="search" value={text} onChange={(e) => setText(e.target.value)}
                    placeholder="nom, DCI, titulaire ou numéro d’AMM"
                    className="w-full rounded-sm border border-slate-300 px-3 py-2 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
                </div>
                <SelectField label="Autorisation" className="w-52" value={status} placeholder="Toutes"
                  options={STATUSES.map((s) => ({ value: s, label: NATIONAL_STATUS_LABELS[s] }))}
                  onChange={(e) => setStatus(e.target.value as NationalProductStatus | '')} />
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={vaccinesOnly} onChange={(e) => setVaccinesOnly(e.target.checked)} />
                  Vaccins seulement
                </label>
              </div>
              {results.isPending ? (
                <p className="text-slate-600">Chargement…</p>
              ) : results.isError ? (
                <p role="alert" className="text-red-800">{results.error.message}</p>
              ) : rows.length === 0 ? (
                <p className="text-slate-600">Aucun produit ne correspond.</p>
              ) : (
                <div className={results.isPlaceholderData ? 'opacity-60' : ''}>
                  <p className="mb-1 text-sm text-slate-600">{total.toLocaleString('fr-FR')} produit{total > 1 ? 's' : ''}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-600">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Produit</th>
                          <th className="py-1 pr-3 font-medium">Titulaire</th>
                          <th className="py-1 pr-3 font-medium">Autorisation</th>
                          <th className="py-1 pr-3 text-right font-medium">Prix PGHT indicatif</th>
                          <th className="py-1 font-medium">Pharmacie</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rows.map((r) => (
                          <tr key={r.id} className="align-top">
                            <td className="max-w-md py-1.5 pr-3">
                              <span className="font-medium">{r.designation}</span>
                              {r.inn && <div className="line-clamp-2 text-xs text-slate-600" title={r.inn}>{r.inn}</div>}
                            </td>
                            <td className="py-1.5 pr-3">
                              {r.holder ?? '—'}
                              {r.country && <div className="text-xs text-slate-600">{r.country}</div>}
                            </td>
                            <td className="py-1.5 pr-3 whitespace-nowrap">
                              <NationalStatusBadge status={r.status} />{r.expires_on && ` ${formatDate(r.expires_on)}`}
                              <div className="text-xs text-slate-600">{r.authorization_number}</div>
                            </td>
                            <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">
                              {r.wholesale_price == null ? '—' : formatUnitCost(r.wholesale_price)}
                            </td>
                            <td className="py-1.5">
                              {r.pharmacy_product_id ? (
                                <Link to={`/pharmacie/produits/${r.pharmacy_product_id}`} className="text-(--mod) underline">{r.pharmacy_product_name}</Link>
                              ) : canEdit ? (
                                <Button variant="outline" className="whitespace-nowrap" aria-label={`Créer la fiche de ${r.designation}`} onClick={() => { setMessage(null); setSource(r) }}>
                                  Créer la fiche
                                </Button>
                              ) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {pages > 1 && (
                    <nav aria-label="Pages" className="mt-3 flex items-center gap-3 text-sm">
                      <Button variant="outline" disabled={page === 0} onClick={() => setPaging({ filter, page: page - 1 })}>Précédent</Button>
                      <span>Page {page + 1} sur {pages}</span>
                      <Button variant="outline" disabled={page + 1 >= pages} onClick={() => setPaging({ filter, page: page + 1 })}>Suivant</Button>
                    </nav>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </ModulePage>
  )
}
