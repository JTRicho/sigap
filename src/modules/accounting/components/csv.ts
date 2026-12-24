import { download, toCsv, type ReportColumn } from '@/modules/pharmacy/components/reportUtils'

/** Les colonnes gardent des nombres sans espaces, pour que le tableur calcule. */
export function saveCsv<T>(name: string, columns: [string, (row: T) => string | number | null | undefined][], rows: T[]) {
  download(`${name}.csv`, toCsv(columns.map(([label, csv]): ReportColumn<T> => ({ label, csv, show: () => null })), rows))
}
