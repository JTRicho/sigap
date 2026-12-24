import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { useImagingFile } from '../hooks/useImaging'
import type { ImagingFile } from '../types'

function FileContent({ file }: { file: ImagingFile }) {
  const { data: blob, isError, error, isFetching, refetch } = useImagingFile(file.storage_path)
  const [url, setUrl] = useState<string | null>(null)
  const [fullSize, setFullSize] = useState(false)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    if (!blob) return
    const created = URL.createObjectURL(blob)
    // Adresse à libérer à la fermeture : elle se crée et se rend dans le même effet.
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(created)
    return () => URL.revokeObjectURL(created)
  }, [blob])

  if (isError) {
    return (
      <div role="alert" className="space-y-2 p-4 text-red-800">
        <p>{error.message}</p>
        <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>Réessayer</Button>
      </div>
    )
  }
  if (!url) return <p role="status" className="p-4 text-slate-700">Chargement du fichier…</p>
  const isPdf = file.mime_type === 'application/pdf'
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-3 py-1.5">
        {!isPdf && !broken && (
          <Button variant="outline" aria-pressed={fullSize} onClick={() => setFullSize((v) => !v)}>{fullSize ? 'Voir en entier' : 'Taille réelle'}</Button>
        )}
        {isPdf && <a href={url} target="_blank" rel="noreferrer" className="text-sm underline">Ouvrir dans un nouvel onglet</a>}
      </div>
      {isPdf ? (
        <iframe src={url} title={file.file_name} className="min-h-0 w-full flex-1" />
      ) : broken ? (
        <p role="alert" className="p-4 text-red-800">Cette image est illisible : le fichier est peut-être abîmé. Signalez-le à la radiologie.</p>
      ) : (
        <div className={`min-h-0 flex-1 bg-black ${fullSize ? 'overflow-auto' : 'flex items-center justify-center overflow-hidden'}`}>
          <img src={url} alt={file.file_name} onError={() => setBroken(true)} className={fullSize ? 'max-w-none' : 'max-h-full max-w-full object-contain'} />
        </div>
      )}
    </>
  )
}

interface Props {
  files: ImagingFile[]
  startId: string
  /** Patient et examen : rappelés au-dessus de chaque image. */
  heading: string
  /** Avertissement, par exemple un compte rendu annulé. */
  warning?: string
  onClose: () => void
}

/** Images et PDF d'un examen, en grand ; le fichier n'est chargé qu'à l'ouverture. */
export function FileViewer({ files, startId, heading, warning, onClose }: Props) {
  const [currentId, setCurrentId] = useState(startId)
  const box = useRef<HTMLDivElement>(null)
  const index = files.findIndex((f) => f.id === currentId)
  const file = files[index]

  useEffect(() => {
    // Le reste de la page est mis hors d'atteinte, même depuis un PDF qui garde le clavier.
    const before = document.activeElement
    const page = document.getElementById('root')
    page?.setAttribute('inert', '')
    box.current?.focus()
    return () => {
      page?.removeAttribute('inert')
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  // Écouté sur toute la page : un bouton qui devient inactif (« Suivante » sur la dernière image) perd le clavier.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      if (e.key !== 'Tab') return
      // Le clavier reste dans la fenêtre.
      const stops = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], iframe') ?? [])]
      const at = stops.indexOf(document.activeElement as HTMLElement)
      if (at === -1 || at === (e.shiftKey ? 0 : stops.length - 1)) {
        e.preventDefault()
        stops.at(e.shiftKey ? -1 : 0)?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/60 p-3">
      <div ref={box} role="dialog" aria-modal="true" aria-label={`Images : ${heading}`} tabIndex={-1} className="flex h-full flex-col rounded-sm bg-white outline-none">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-3 py-2">
          <div className="mr-auto min-w-0">
            <p className="font-semibold text-slate-900">{heading}</p>
            {file && <p className="truncate text-xs text-slate-600">{file.file_name}{files.length > 1 ? ` (${index + 1} sur ${files.length})` : ''}</p>}
            {warning && <p className="text-sm font-bold text-red-800">{warning}</p>}
          </div>
          {files.length > 1 && (
            <>
              <Button variant="outline" disabled={index <= 0} onClick={() => setCurrentId(files[index - 1].id)}>Précédente</Button>
              <Button variant="outline" disabled={index < 0 || index === files.length - 1} onClick={() => setCurrentId(files[index + 1].id)}>Suivante</Button>
            </>
          )}
          <Button variant="dark" onClick={onClose}>Fermer</Button>
        </div>
        {file ? <FileContent key={file.id} file={file} />
          : <p role="alert" className="p-4 text-red-800">Ce fichier vient d’être retiré par la radiologie.</p>}
      </div>
    </div>,
    document.body,
  )
}
