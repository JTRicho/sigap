import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { EmergenciesToCheck, StaysToCheck } from '@/modules/cash/components/StaysToCheck'
import { formatFcfa } from '@/modules/cash/components/money'
import type { CatalogItem } from '@/modules/cash/types'
import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { ROOM_TYPE_LABELS } from '@/modules/hospitalization/components/hospitalizationDisplay'
import type { CareType, RoomType } from '@/modules/hospitalization/types'
import { FinanceTabs } from '../components/FinanceTabs'
import { useFullCatalog, useHospitalRates, useSetHospitalRate } from '../hooks/useFinance'
import * as service from '../services/financeService'

/** Une catégorie de chambre ou un type de soin, avec l'acte facturé. */
function RateRow({ label, current, options, onSave }: {
  label: string
  current: string | undefined
  options: CatalogItem[]
  onSave: (serviceId: string) => Promise<void>
}) {
  const save = useSetHospitalRate()
  const [chosen, setChosen] = useState<string | null>(null)
  const value = chosen ?? current ?? ''
  const act = options.find((c) => c.id === current)
  return (
    <li className="space-y-1 py-3">
      <form className="grid items-end gap-3 md:grid-cols-[1fr_9rem_9rem_8rem]" noValidate onSubmit={(e) => {
        e.preventDefault()
        if (value && value !== current && !save.isPending) save.mutate(() => onSave(value), { onSuccess: () => setChosen(null) })
      }}>
        <SelectField label={label} value={value} disabled={save.isPending} placeholder="— aucun acte choisi —"
          options={options.map((c) => ({ value: c.id, label: `${c.name} — ${formatFcfa(c.unit_price)}${c.is_active ? '' : ' (retiré du catalogue)'}` }))}
          onChange={(e) => { save.reset(); setChosen(e.target.value || null) }} />
        <p className="text-sm"><span className="block text-xs text-slate-600">Non assuré</span>{act ? formatFcfa(act.unit_price) : '—'}</p>
        <p className="text-sm"><span className="block text-xs text-slate-600">Assuré</span>{act ? formatFcfa(act.insured_price) : '—'}</p>
        {value !== '' && value !== current
          ? <Button type="submit" variant="module" disabled={save.isPending} aria-label={`Enregistrer : ${label}`}>Enregistrer</Button>
          : <span role="status" className="pb-2 text-sm font-semibold text-emerald-900">{save.isSuccess && 'Enregistré'}</span>}
      </form>
      {!act && <p className="text-sm font-semibold text-red-800">Aucun acte choisi : la caisse ne peut pas encaisser.</p>}
      {act && !act.is_active && <p className="text-sm font-semibold text-red-800">Cet acte est retiré du catalogue : la caisse ne peut pas encaisser.</p>}
      {save.isError && <p role="alert" className="text-sm text-red-800">{save.error.message}</p>}
    </li>
  )
}

/** Quel acte du catalogue est facturé pour une nuit, selon la chambre, pour la consultation d'urgence et pour chaque type de soin. */
export function HospitalRatesPage() {
  const { user } = useAuth()
  const canSeeInvoices = useCan('billing.view')
  const catalog = useFullCatalog()
  const rates = useHospitalRates()
  const error = catalog.error ?? rates.error
  const used = new Set(Object.values({ ...rates.data?.rooms, ...rates.data?.cares }))
  // Un acte ne sert que pour une seule catégorie ; un acte désactivé ou sans prix n'est montré que s'il est déjà choisi.
  const optionsFor = (category: string, current: string | undefined) =>
    (catalog.data ?? []).filter((c) => c.id === current || (c.category === category && c.is_active && !c.price_to_set && !used.has(c.id)))
  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="max-w-4xl space-y-6">
        {canSeeInvoices && user?.facilityId && <StaysToCheck facilityId={user.facilityId} />}
        {canSeeInvoices && user?.facilityId && <EmergenciesToCheck facilityId={user.facilityId} />}
        <p className="text-sm text-slate-700">
          Choisissez l’acte facturé pour chaque nuit d’hospitalisation, pour la consultation d’urgence et pour chaque soin (mêmes prix aux urgences et en hospitalisation). Le montant se change dans le{' '}
          <Link to="/finances/catalogue" className="underline">catalogue des prix</Link>. Un changement s’applique à tout ce qui n’est pas encore facturé, même pour des nuits
          déjà passées ; une facture déjà faite garde son prix. Un acte ne sert que pour une seule ligne : pour en changer, ajoutez-le d’abord au catalogue.
        </p>
        {error ? <p role="alert" className="text-red-800">{error.message}</p>
          : !catalog.data || !rates.data ? <p className="text-slate-600">Chargement…</p> : (
            <>
              <section aria-labelledby="prix-nuits">
                <h2 id="prix-nuits" className="font-semibold text-(--mod)">Prix d’une nuit, par catégorie de chambre</h2>
                <p className="text-xs text-slate-600">Actes de la catégorie « hospitalisation » du catalogue.</p>
                <ul className="divide-y divide-slate-100">
                  {(Object.keys(ROOM_TYPE_LABELS) as RoomType[]).map((t) => (
                    <RateRow key={t} label={ROOM_TYPE_LABELS[t]} current={rates.data.rooms[t]} options={optionsFor('HOSPITALIZATION', rates.data.rooms[t])}
                      onSave={(id) => service.setRoomRate(t, id)} />
                  ))}
                </ul>
              </section>
              <section aria-labelledby="prix-urgence">
                <h2 id="prix-urgence" className="font-semibold text-(--mod)">Prix de la consultation d’urgence</h2>
                <p className="text-xs text-slate-600">Acte de la catégorie « consultation » du catalogue, facturé une seule fois par passage aux urgences.</p>
                <ul>
                  <RateRow label="Consultation d’urgence" current={rates.data.emergency} options={optionsFor('CONSULTATION', rates.data.emergency)}
                    onSave={(id) => service.setEmergencyRate(id)} />
                </ul>
              </section>
              <section aria-labelledby="prix-soins">
                <h2 id="prix-soins" className="font-semibold text-(--mod)">Prix d’un soin, par type</h2>
                <p className="text-xs text-slate-600">Actes de la catégorie « soins infirmiers » du catalogue. Pour un soin gratuit, mettez 0 FCFA aux deux prix, assuré et non assuré.</p>
                <ul className="divide-y divide-slate-100">
                  {(Object.keys(CARE_LABELS) as CareType[]).map((t) => (
                    <RateRow key={t} label={CARE_LABELS[t]} current={rates.data.cares[t]} options={optionsFor('NURSING', rates.data.cares[t])}
                      onSave={(id) => service.setCareRate(t, id)} />
                  ))}
                </ul>
              </section>
            </>
          )}
      </div>
    </ModulePage>
  )
}
