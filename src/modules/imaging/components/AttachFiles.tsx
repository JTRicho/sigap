import { useEffect, useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { useAttachFile } from '../hooks/useImaging'
import { MAX_FILES, fileMime, fileProblem, formatFileSize, newFilePath } from './fileRules'

interface Chosen {
  /** Chemin tiré une seule fois : un nouvel essai après une coupure ne crée pas de doublon. */
  path: string
  file: File
  error: string | null
}

interface Props {
  itemId: string
  performanceId: string
  patientLine: string
  /** Fichiers déjà joints. */
  count: number
  /** Nombre de fichiers choisis mais pas encore joints. */
  onPending: (count: number) => void
}

/** Le radiologue choisit des images ou des PDF, vérifie le patient, puis les joint un par un. */
export function AttachFiles({ itemId, performanceId, patientLine, count, onPending }: Props) {
  const attach = useAttachFile()
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [refused, setRefused] = useState<string[]>([])
  const [sending, setSending] = useState<{ n: number; total: number; stopping?: boolean } | null>(null)
  const stop = useRef<AbortController | null>(null)
  const pending = chosen.length
  const dirty = pending > 0

  useEffect(() => {
    onPending(pending)
    return () => onPending(0)
  }, [pending, onPending])
  // Page quittée ou examen changé : ne plus rien rattacher à ce dossier.
  useEffect(() => () => stop.current?.abort(), [])

  function choose(list: FileList | null) {
    const problems: string[] = []
    const added: Chosen[] = []
    for (const file of list ?? []) {
      const problem = fileProblem(file)
      const mime = fileMime(file)
      if (problem || !mime) problems.push(`« ${file.name} » : ${problem}.`)
      else if (count + chosen.length + added.length >= MAX_FILES) problems.push(`« ${file.name} » : ${MAX_FILES} fichiers au plus par examen.`)
      else added.push({ path: newFilePath(performanceId, mime), file, error: null })
    }
    setRefused(problems)
    setChosen((c) => [...c, ...added])
    // Le même fichier peut être choisi à nouveau.
    if (input.current) input.current.value = ''
  }

  async function send() {
    const queue = chosen
    const controller = new AbortController()
    stop.current = controller
    setRefused([])
    for (const [i, c] of queue.entries()) {
      if (controller.signal.aborted) break
      setSending({ n: i + 1, total: queue.length })
      try {
        await attach.mutateAsync({ itemId, path: c.path, file: c.file, mime: fileMime(c.file)!, signal: controller.signal })
        setChosen((all) => all.filter((x) => x.path !== c.path))
      } catch (e) {
        setChosen((all) => all.map((x) => (x.path === c.path ? { ...x, error: e instanceof Error ? e.message : 'Envoi impossible.' } : x)))
      }
    }
    setSending(null)
  }

  return (
    <div className="space-y-2">
      <input ref={input} type="file" multiple hidden accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
        aria-label="Fichiers à joindre" onChange={(e) => choose(e.target.files)} />
      <Button variant="outline" disabled={sending !== null || count + chosen.length >= MAX_FILES} onClick={() => input.current?.click()}>
        {dirty ? 'Ajouter un autre fichier' : 'Joindre des images ou un PDF'}
      </Button>
      {refused.length > 0 && (
        <ul role="alert" className="text-sm text-red-800">{refused.map((r) => <li key={r}>{r}</li>)}</ul>
      )}
      {dirty && (
        <div className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-amber-950">
            Pas encore joint{chosen.length > 1 ? 's' : ''}. Vérifiez que {chosen.length > 1 ? 'ces fichiers sont' : 'ce fichier est'} bien de : {patientLine}
          </p>
          <ul className="space-y-1">
            {chosen.map((c) => (
              <li key={c.path}>
                <span className="break-all">{c.file.name}</span> <span className="text-xs text-slate-600">{formatFileSize(c.file.size)}</span>
                {sending === null && (
                  <button type="button" aria-label={`Ne pas joindre ${c.file.name}`} className="ml-3 min-h-6 text-xs underline"
                    onClick={() => setChosen((all) => all.filter((x) => x.path !== c.path))}>Enlever</button>
                )}
                {c.error && <p role="alert" className="text-red-800">{c.error}</p>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="module" disabled={sending !== null} onClick={() => void send()}>
              {sending ? `Envoi ${sending.n} sur ${sending.total}…` : 'Joindre au dossier du patient'}
            </Button>
            {sending && (
              <>
                <Button variant="outline" disabled={sending.stopping} onClick={() => { stop.current?.abort(); setSending({ ...sending, stopping: true }) }}>
                  {sending.stopping ? 'Arrêt…' : 'Arrêter'}
                </Button>
                <span role="status">Restez sur cette page jusqu’à la fin de l’envoi.</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
