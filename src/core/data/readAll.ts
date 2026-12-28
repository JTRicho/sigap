import { toServiceError } from './serviceError'

/** Lignes rendues par l'API en une fois (`max_rows`) : au-delà, elle coupe la liste sans rien dire. */
const PAGE = 1000

/** Lit une liste entière, page par page. La requête doit finir son tri par une colonne unique (id). */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Parameters<typeof toServiceError>[0] | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1)
    if (error) throw toServiceError(error)
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE) return rows
  }
}
