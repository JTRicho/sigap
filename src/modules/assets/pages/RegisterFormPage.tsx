import { useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { formatDate } from '@/core/format/dates'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { draftValues, newDraft } from '../components/assetChecks'
import { AssetForm } from '../components/AssetForm'
import { AssetsPage } from '../components/Parts'
import { toOther, useFormLists } from '../hooks/useFormContext'
import { useRegisterAssets } from '../hooks/useAssets'

/** Inscrire au registre un ou plusieurs biens depuis leur écriture d'achat. */
export function RegisterFormPage() {
  const { lineId = '' } = useParams()
  const lists = useFormLists()
  const register = useRegisterAssets()
  const navigate = useNavigate()
  // Même numéro d'envoi tant que la fiche n'est pas enregistrée : un second clic ne crée pas de doublon.
  const submission = useRef<{ content: string; id: string } | null>(null)
  return (
    <AssetsPage title="nouvelle fiche">
      <Loaded query={lists}>
        {({ purchases, ...context }) => {
          const line = purchases.find((l) => l.entry_line_id === lineId)
          // Fiche enregistrée : l'achat a quitté la liste juste avant le changement d'écran.
          if (!line && (register.isPending || register.isSuccess)) return <p className="text-slate-600">Fiche enregistrée…</p>
          if (!line) return <p className="text-slate-600">Cet achat n’est plus à inscrire : il a déjà sa fiche, a été laissé hors du registre, ou son écriture est annulée.</p>
          return (
            <div className="space-y-4">
              <p className="text-sm">
                Achat <strong>{line.document_reference}</strong> du {formatDate(line.document_date)}{line.supplier_name && `, ${line.supplier_name}`} : {line.description}, {formatFcfa(line.amount)}.
                {line.items && line.items.length > 1 && ` Sur la facture : ${line.items.map((i) => `${i.quantity} × ${i.description}`).join(', ')}. Faites une fiche par sorte de bien ; ce qui reste à inscrire demeure dans la liste.`}
              </p>
              <AssetForm key={line.entry_line_id} initial={newDraft(line, context.categories)} submitLabel="Envoyer au directeur financier" action={register} backTo="/immobilisations/a-inscrire"
                context={{
                  ...context, accountId: line.account_id, accountNumber: line.account_number, accountName: line.account_name, isOpening: line.is_opening, available: line.remaining_amount,
                  others: purchases.filter((l) => l.account_id === line.account_id && l.entry_line_id !== lineId).map(toOther),
                }}
                onSubmit={async (draft) => {
                  const assets = draftValues(draft)
                  const content = JSON.stringify(assets)
                  if (submission.current?.content !== content) submission.current = { content, id: crypto.randomUUID() }
                  const ids = await register.mutateAsync({ lineId, assets, submissionId: submission.current.id })
                  await navigate(ids.length === 1 ? `/immobilisations/biens/${ids[0]}` : '/immobilisations/registre?etat=TO_VALIDATE')
                }} />
            </div>
          )
        }}
      </Loaded>
    </AssetsPage>
  )
}
