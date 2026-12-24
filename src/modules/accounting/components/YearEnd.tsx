import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { useCloseYear, useIncomeStatement, useLockQuarter, useYearChecks, useYears } from '../hooks/useAccounting'
import type { PeriodCheck, PeriodRow, YearRow } from '../types'
import { checkText, endedQuarters, type Quarter } from './accountingDisplay'
import { Loaded } from './Parts'

/** Oublis qui se corrigent par une écriture au 31 décembre. */
const IN_DECEMBER = ['NO_DEPRECIATION', 'NO_STOCK_CHANGE', 'NO_INCOME_TAX', 'LATE_DOCUMENTS']

const ORDER = 'Dans l’ordre : amortissements, stocks, autres corrections, puis l’impôt en dernier.'

/** Ce qui bloque, puis ce qui mérite un regard. */
export function CheckLists({ rows, clean }: { rows: PeriodCheck[]; clean: string }) {
  const blocking = rows.filter((c) => c.is_blocking)
  const warnings = rows.filter((c) => !c.is_blocking)
  return (
    <>
      {blocking.length > 0 && <div><p className="font-semibold text-red-800">À régler d’abord :</p><ul className="list-disc pl-5">{blocking.map((c) => <li key={c.code}>{checkText(c)}</li>)}</ul></div>}
      {warnings.length > 0 && <div><p className="font-semibold text-amber-900">À regarder avant de clôturer :</p><ul className="list-disc pl-5">{warnings.map((c) => <li key={c.code}>{checkText(c)}</li>)}</ul></div>}
      {warnings.some((c) => IN_DECEMBER.includes(c.code)) && <p>Pour passer une de ces écritures dans l’année, elle doit entrer en décembre. S’il est clos, rouvrez-le d’abord dans la liste des mois, après avoir rouvert les mois clos plus récents. Une pièce déjà passée l’année suivante s’annule d’abord là-bas, puis se ressaisit en décembre, pour ne pas compter deux fois. {ORDER}</p>}
      {rows.length === 0 && <p className="text-emerald-900">{clean}</p>}
    </>
  )
}

function LockPanel({ yearId, quarter, onDone }: { yearId: string; quarter: Quarter; onDone: () => void }) {
  const lock = useLockQuarter()
  return (
    <div role="group" aria-label={`Arrêter le ${quarter.label}`} className="max-w-2xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
      <p>Le {quarter.label} ne pourra plus jamais se rouvrir, ni aucun mois plus ancien. Une erreur trouvée plus tard se corrigera par une écriture dans un mois ouvert.</p>
      {lock.isError && <ErrorText>{lock.error.message}</ErrorText>}
      <div className="flex gap-2">
        <Button variant="module" disabled={lock.isPending} onClick={() => lock.mutate({ yearId, quarter: quarter.number }, { onSuccess: onDone })}>{lock.isPending ? 'Envoi…' : 'Arrêter définitivement'}</Button>
        <Button variant="outline" onClick={onDone}>Revenir</Button>
      </div>
    </div>
  )
}

function CloseYearPanel({ year, onDone }: { year: YearRow; onDone: () => void }) {
  const checks = useYearChecks(year.id)
  const income = useIncomeStatement({ from: year.start_date, to: year.end_date }, true)
  const close = useCloseYear()
  const [sure, setSure] = useState(false)
  const result = income.data?.find((r) => r.code === 'XI')?.amount
  return (
    <div role="group" aria-label={`Clôturer l’année ${year.code}`} className="max-w-2xl space-y-3 rounded-sm border border-slate-300 p-3 text-sm">
      <Loaded query={checks}>
        {(rows) => (
          <>
            <CheckLists rows={rows} clean="Tout est en ordre pour cette année." />
            {rows.some((c) => c.is_blocking) ? null : (
              <Loaded query={income}>
                {() => (
                  <>
                    <p>{result !== undefined && result < 0 ? 'Perte' : 'Bénéfice'} de l’année {year.code} : <strong>{formatFcfa(Math.abs(result ?? 0))}</strong>. <Link className="text-(--mod) underline" to="/comptabilite/etats/resultat">Voir le compte de résultat</Link></p>
                    <p>SIGAP remet les charges et les produits à zéro et porte ce résultat au bilan. L’année {year.code} ne se rouvrira plus.</p>
                    <label className="flex gap-2"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> L’expert-comptable a relu les comptes, et je sais que c’est définitif.</label>
                  </>
                )}
              </Loaded>
            )}
            {close.isError && <ErrorText>{close.error.message}</ErrorText>}
            <div className="flex gap-2">
              {!rows.some((c) => c.is_blocking) && result !== undefined && (
                <Button variant="module" disabled={!sure || close.isPending || income.isFetching || checks.isFetching} onClick={() => close.mutate({ yearId: year.id, expectedResult: result }, { onSuccess: onDone, onError: () => setSure(false) })}>
                  {close.isPending ? 'Clôture…' : `Clôturer l’année ${year.code}`}
                </Button>
              )}
              <Button variant="outline" onClick={onDone}>Revenir</Button>
            </div>
          </>
        )}
      </Loaded>
    </div>
  )
}

/** Trimestres à arrêter et années à clôturer. */
export function YearEnd({ periods }: { periods: PeriodRow[] }) {
  const today = todayIso()
  const canClose = useCan('accounting.close')
  const years = useYears()
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Loaded query={years}>
      {(rows) => {
        const started = rows.filter((y) => y.start_date <= today).reverse()
        return (
          <div className="space-y-4 text-sm">
            <p className="max-w-4xl text-slate-700">La loi comptable demande d’arrêter chaque trimestre définitivement, au plus tard à la fin du trimestre suivant. En fin d’année, on vérifie les comptes avec l’expert-comptable, puis on clôture l’année.</p>
            {started.map((y) => {
              const quarters = endedQuarters(periods, y.id, today, rows.some((r) => r.start_date < y.start_date && r.status === 'OPEN'))
              const ended = y.end_date < today
              return (
                <section key={y.id} aria-label={`Année ${y.code}`} className="space-y-2">
                  <h3 className="font-semibold">Année {y.code} {y.status === 'CLOSED' ? <Badge tone="slate">Close</Badge> : ended ? <Badge tone="amber">À clôturer</Badge> : <Badge tone="green">En cours</Badge>}</h3>
                  {y.closed_at ? <p>Clôturée le {formatFullDayTime(y.closed_at)}. Ses comptes restent lisibles dans « États ». Son résultat attend la décision des propriétaires de la clinique : le comptable la passe ensuite avec les modèles « Bénéfice » ou « Perte de l’année passée », après avis de l’expert-comptable (réserve légale, dividendes).</p> : (
                    <>
                      {quarters.length === 0 && <p className="text-slate-600">Aucun trimestre terminé pour l’instant.</p>}
                      <ul className="space-y-1">
                        {quarters.map((q) => (
                          <li key={q.number} className="flex flex-wrap items-center gap-3">
                            <span className="w-44 font-medium">{q.label}</span>
                            {q.state === 'LOCKED' ? <Badge tone="slate">Arrêté définitivement</Badge>
                              : <span className={today > q.deadline ? 'font-medium text-red-800' : 'text-slate-700'}>{today > q.deadline ? 'En retard, à arrêter' : 'À arrêter'} au plus tard le {formatDate(q.deadline)}{q.state === 'WAITING' ? ' : clôturez d’abord ses mois' : q.state === 'PREVIOUS_YEAR' ? ' : clôturez d’abord l’année précédente' : q.state === 'WITH_YEAR' ? ', avec la clôture de l’année : passez d’abord les écritures d’inventaire' : ''}</span>}
                            {canClose && q.state === 'READY' && open !== `${y.id}/${q.number}` && <Button variant="outline" aria-label={`Arrêter le ${q.label}`} onClick={() => setOpen(`${y.id}/${q.number}`)}>Arrêter…</Button>}
                          </li>
                        ))}
                      </ul>
                      {quarters.filter((q) => q.state === 'READY' && open === `${y.id}/${q.number}`).map((q) => <LockPanel key={q.number} yearId={y.id} quarter={q} onDone={() => setOpen(null)} />)}
                      {ended && canClose && open !== y.id && <Button onClick={() => setOpen(y.id)}>{`Clôturer l’année ${y.code}…`}</Button>}
                      {ended && open === y.id && <CloseYearPanel year={y} onDone={() => setOpen(null)} />}
                    </>
                  )}
                </section>
              )
            })}
          </div>
        )
      }}
    </Loaded>
  )
}

/** En clôturant décembre : ce qui manque souvent à l'inventaire. */
export function DecemberChecks({ yearId }: { yearId: string }) {
  const checks = useYearChecks(yearId)
  const missing = checks.data?.filter((c) => IN_DECEMBER.includes(c.code)) ?? []
  return missing.length === 0 ? null : (
    <div>
      <p className="font-semibold text-amber-900">Décembre reçoit les écritures d’inventaire. À vérifier avec l’expert-comptable :</p>
      <ul className="list-disc pl-5">{missing.map((c) => <li key={c.code}>{checkText(c)}</li>)}</ul>
      <p>{ORDER}</p>
    </div>
  )
}
