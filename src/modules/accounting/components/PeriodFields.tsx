import { TextField } from '@/core/ui/TextField'

/** Du… au…, à l'intérieur d'un exercice. */
export function PeriodFields({ from, to, onChange }: { from: string; to: string; onChange: (next: { from: string; to: string }) => void }) {
  return (
    <>
      <TextField label="Du" type="date" className="w-44" value={from} onChange={(e) => onChange({ from: e.target.value, to })} />
      <TextField label="Au" type="date" className="w-44" value={to} onChange={(e) => onChange({ from, to: e.target.value })} />
    </>
  )
}
