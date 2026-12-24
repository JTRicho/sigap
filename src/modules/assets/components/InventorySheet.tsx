import { useAuth } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import type { Inventory, InventoryLine } from '../types'
import { CONDITION_LABELS, INVENTORY_STATUS, isChanged, placeText } from './assetDisplay'

const seenText = (l: InventoryLine) => (l.result !== null && l.added ? `Pas sur la liste, vu : ${placeText(l.found_service_name, l.found_location, l.found_condition)}` : l.result === null ? '' : l.result === 'MISSING' ? 'Pas trouvé' : isChanged(l) ? `Vu : ${placeText(l.found_service_name, l.found_location, l.found_condition)}` : 'Vu')

const sum = (lines: InventoryLine[], key: 'cost' | 'net_value') => lines.reduce((total, l) => total + l[key], 0)
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** Papier : feuille à remplir pendant le comptage, puis procès-verbal à signer. */
export function InventorySheet({ inventory: i }: { inventory: Inventory }) {
  const { user } = useAuth()
  const counting = i.status === 'OPEN'
  // Un bien sorti pendant l'inventaire n'a pas été compté : il ne figure pas au procès-verbal.
  const lines = counting ? i.lines : i.lines.filter((l) => l.result !== null)
  const missing = i.lines.filter((l) => l.result === 'MISSING')
  const cell = 'border border-slate-400 px-1.5 py-1 align-top'
  return (
    <article aria-label="Feuille d’inventaire" className="sigap-print hidden space-y-3 text-xs text-slate-900 print:block">
      <header className="flex items-end justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div><p>{user?.facilityName}</p><h2 className="text-base font-semibold">{counting ? 'Feuille de comptage des immobilisations' : 'Procès-verbal d’inventaire des immobilisations'}</h2></div>
        <div className="text-right"><p className="font-medium">{i.inventory_number}, au {formatDate(i.count_date)}</p><p>{i.service_name ?? 'Toute la clinique'}{!counting && `. ${INVENTORY_STATUS[i.status]}`}</p></div>
      </header>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>{['Numéro', 'Bien', 'Devait être', ...(counting ? ['Vu', 'Où et dans quel état, si différent'] : ['Constat', 'Valeur d’achat', 'Valeur nette'])].map((h) => <th key={h} className={`${cell} font-semibold`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.asset_id}>
              <td className={`${cell} whitespace-nowrap`}>{l.asset_number}{l.tag && <div>{l.tag}</div>}</td>
              <td className={cell}>{l.name}{l.serial_number && <div>série {l.serial_number}</div>}</td>
              <td className={cell}>{placeText(l.expected_service_name, l.expected_location, l.expected_condition)}</td>
              {counting ? <><td className={`${cell} w-12`}>{l.result === 'FOUND' ? 'oui' : l.result === 'MISSING' ? 'non' : ''}</td><td className={`${cell} w-60`}>{isChanged(l) ? seenText(l) : ''}</td></>
                : <><td className={cell}>{seenText(l)}{l.note && ` (${l.note})`}</td><td className={`${cell} text-right whitespace-nowrap`}>{formatNumber(l.cost)}</td><td className={`${cell} text-right whitespace-nowrap`}>{formatNumber(l.net_value)}</td></>}
            </tr>
          ))}
        </tbody>
        {!counting && <tfoot><tr className="font-semibold"><td className={cell} colSpan={4}>Total</td><td className={`${cell} text-right whitespace-nowrap`}>{formatNumber(sum(lines, 'cost'))}</td><td className={`${cell} text-right whitespace-nowrap`}>{formatNumber(sum(lines, 'net_value'))}</td></tr></tfoot>}
      </table>
      {!counting && <p>{plural(lines.length, 'bien', 'biens')}, {plural(i.lines.filter((l) => l.result === 'FOUND').length, 'vu', 'vus')}, {plural(missing.length, 'pas trouvé', 'pas trouvés')}{missing.length > 0 && ` (valeur nette ${formatNumber(sum(missing, 'net_value'))} FCFA)`}. Montants en FCFA, valeurs nettes au {formatDate(i.count_date)}.</p>}

      {(counting || i.extras.length > 0) && (
        <section>
          <h3 className="font-semibold">Biens trouvés sans fiche</h3>
          {i.extras.map((x) => <p key={x.id}>{x.description}{x.location && `, ${x.location}`}</p>)}
          {counting && Array.from({ length: 4 }, (_, n) => <p key={n} className="mt-5 border-b border-slate-400" />)}
        </section>
      )}
      {!counting && (missing.length > 0 || i.extras.length > 0 || i.lines.some(isChanged)) && (
        <section className="break-inside-avoid">
          <h3 className="font-semibold">Explication des écarts et suites à donner</h3>
          {Array.from({ length: 3 }, (_, n) => <p key={n} className="mt-5 border-b border-slate-400" />)}
        </section>
      )}
      <footer className="flex flex-wrap justify-between gap-6 pt-4 break-inside-avoid">
        {(counting ? [''] : i.counters).map((name) => <p key={name}>Compté par {name}<br /><br />Signature :</p>)}
        <p>{counting ? 'Service, nom du responsable' : 'Responsable du service, présent au comptage'}<br /><br />{counting ? 'Signature :' : 'Nom et signature :'}</p>
        {!counting && <p>Validé par {i.status === 'CLOSED' && `${i.decided_by_name}, le ${formatDate(i.decided_at)}`}<br /><br />Signature :</p>}
      </footer>
      {counting && <p>État d’un bien : {Object.values(CONDITION_LABELS).join(', ').toLowerCase()}.</p>}
    </article>
  )
}
