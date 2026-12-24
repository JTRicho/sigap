import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, LinkButton, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { isSmallEquipment } from '../components/assetChecks'
import { AssetsPage } from '../components/Parts'
import { useIgnorePurchase, usePurchases } from '../hooks/useAssets'
import type { PurchaseLine } from '../types'

function Purchase({ line: l, canRecord }: { line: PurchaseLine; canRecord: boolean }) {
  const [leaving, setLeaving] = useState(false)
  const ignore = useIgnorePurchase()
  const name = l.document_reference
  const ignored = l.ignored_reason !== null
  return (
    <li className="space-y-1.5 border-b border-slate-200 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <Link to={`/comptabilite/ecritures/${l.entry_id}`} className="font-semibold text-(--mod) underline">{name}</Link>
        <span>{formatDate(l.document_date)}</span>
        {l.supplier_name && <span>{l.supplier_name}</span>}
        <span className="font-medium">{l.description}</span>
        {l.is_opening && <Badge tone="slate">Soldes de départ</Badge>}
        {ignored && <Badge tone="slate">Hors du registre</Badge>}
        <span className="ml-auto font-semibold whitespace-nowrap">{formatFcfa(l.remaining_amount)}</span>
      </div>
      <p className="text-xs text-slate-600">
        Compte {l.account_number} {l.account_name}
        {l.registered_amount > 0 && `. Déjà inscrit : ${formatFcfa(l.registered_amount)} sur ${formatFcfa(l.amount)}`}
        {ignored && `. Motif : « ${l.ignored_reason} »`}
      </p>
      {l.items && l.items.length > 0 && <p className="text-xs text-slate-600">Sur la facture : {l.items.map((i) => `${i.quantity} × ${i.description}`).join(', ')}</p>}
      {!ignored && isSmallEquipment(l.account_number, l.amount) && (
        <p className="text-xs text-amber-900">Moins de 250 000 FCFA : ce petit matériel va peut-être plutôt en charge (compte 6056). Voyez l’explication en haut de l’écran.</p>
      )}
      {canRecord && !leaving && (
        <div className="flex flex-wrap items-center gap-3">
          {ignored
            ? <Button variant="outline" aria-label={`Remettre ${name} dans la liste`} disabled={ignore.isPending} onClick={() => ignore.mutate({ lineId: l.entry_line_id, reason: '' })}>{ignore.isPending ? 'Envoi…' : 'Remettre dans la liste'}</Button>
            : (
              <>
                <LinkButton to={`/immobilisations/a-inscrire/${l.entry_line_id}`}>{l.registered_amount > 0 ? 'Inscrire le reste' : 'Remplir la fiche'}</LinkButton>
                <Button variant="outline" onClick={() => setLeaving(true)}>Laisser hors du registre</Button>
              </>
            )}
        </div>
      )}
      {ignored && ignore.isError && <ErrorText>{ignore.error.message}</ErrorText>}
      {leaving && (
        <ReasonForm title={`Laisser ${name} hors du registre`} label="Pourquoi ?" placeholder="ex. petit matériel, reclassé en 6056" submitLabel="Laisser hors du registre" missing="Indiquez pourquoi cet achat n’a pas de fiche."
          warning="Cet achat n’aura pas de fiche et ne s’amortira pas. S’il n’est pas une immobilisation, reclassez-le aussi en comptabilité, sinon le contrôle montrera un écart." onDone={() => setLeaving(false)}
          action={{ mutateAsync: (reason) => ignore.mutateAsync({ lineId: l.entry_line_id, reason }), isPending: ignore.isPending, error: ignore.error }} />
      )}
    </li>
  )
}

/** Achats d'équipements validés en comptabilité et qui n'ont pas encore leur fiche. */
export function ToRegisterPage() {
  const { user } = useAuth()
  const canRecord = useCan('asset.record')
  const [params] = useSearchParams()
  const entryId = params.get('ecriture')
  const [withIgnored, setWithIgnored] = useState(false)
  const lines = usePurchases(user?.facilityId ?? '', withIgnored)
  return (
    <AssetsPage title="achats à inscrire">
      <div className="space-y-3">
        <Hint>
          <p>Chaque achat passé sur un compte d’immobilisation (21 à 24) arrive ici dès que son écriture est validée. Remplissez sa fiche : après la validation du directeur financier, SIGAP l’amortit tout seul chaque mois.</p>
          <p>Un petit matériel (moins de 250 000 FCFA) va d’habitude en charge : laissez-le hors du registre, et passez une écriture qui le reclasse au compte 6056.</p>
        </Hint>
        {entryId
          ? <p className="text-sm">Seulement les achats d’une écriture. <Link to="/immobilisations/a-inscrire" className="text-(--mod) underline">Voir tous les achats</Link></p>
          : <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={withIgnored} onChange={(e) => setWithIgnored(e.target.checked)} /> Montrer aussi ceux laissés hors du registre</label>}
        <Loaded query={lines}>
          {(all) => {
            const rows = entryId ? all.filter((l) => l.entry_id === entryId) : all
            return rows.length === 0
              ? <p className="text-slate-600">{entryId ? 'Cette écriture n’a plus rien à inscrire : ses biens ont leur fiche, ou ont été laissés hors du registre.' : 'Tous les achats d’équipements ont leur fiche.'}</p>
              : <ul aria-label="Achats à inscrire">{rows.map((l) => <Purchase key={l.entry_line_id} line={l} canRecord={canRecord} />)}</ul>
          }}
        </Loaded>
      </div>
    </AssetsPage>
  )
}
