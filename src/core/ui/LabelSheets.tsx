import type { ReactNode } from 'react'

/** Planche A4 courante : 3 colonnes de 8 étiquettes de 70 × 37 mm. */
export const LABELS_PER_SHEET = 24

/** Étiquettes sur planches autocollantes ; les premières places d'une planche entamée restent vides. */
export function LabelSheets({ labels, first }: { labels: ReactNode[]; first: number }) {
  const start = Math.min(Math.max(first, 1), LABELS_PER_SHEET)
  const cells: ReactNode[] = [...Array.from({ length: start - 1 }, () => null), ...labels]
  const sheets = Array.from({ length: Math.ceil(cells.length / LABELS_PER_SHEET) }, (_, n) => cells.slice(n * LABELS_PER_SHEET, (n + 1) * LABELS_PER_SHEET))
  return (
    <div className="sigap-print sigap-labels w-[210mm]">
      {sheets.map((sheet, n) => (
        <div key={n} className="sigap-label-sheet mb-4 grid grid-cols-[repeat(3,70mm)] content-start outline outline-slate-300 print:mb-0 print:outline-none">
          {sheet.map((label, k) => <div key={k} className="h-[37mm] w-[70mm] overflow-hidden text-black">{label}</div>)}
        </div>
      ))}
    </div>
  )
}
