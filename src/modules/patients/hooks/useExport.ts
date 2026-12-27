import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { todayIso } from '@/core/format/dates'
import type { ExportFormat, ExportReason, ExportSource } from '../export/exportTypes'
import * as service from '../services/exportService'

export interface ExportRequest { format: ExportFormat; reason: ExportReason; recipient: string }

async function makeFile(source: ExportSource, request: ExportRequest): Promise<Blob> {
  if (request.format === 'PDF') return (await import('../export/pdf')).makePdf(source, request)
  const { buildBundle } = await import('../export/fhir')
  return new Blob([JSON.stringify(buildBundle(source), null, 2)], { type: 'application/fhir+json' })
}

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Laisse au navigateur le temps de commencer l'enregistrement.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function useExports(patientId: string) {
  return useQuery({ queryKey: ['patients', 'exports', patientId], queryFn: () => service.listExports(patientId) })
}

/** Fabrique le fichier, laisse la trace, PUIS remet le fichier : sans trace, pas de fichier. */
export function useExportRecord(patientId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (request: ExportRequest) => {
      const source = await service.getExportSource(patientId)
      const file = await makeFile(source, request)
      await service.recordExport(patientId, request.format, request.reason, request.recipient)
      const name = `dossier-${source.patient.patient_number}-${todayIso()}.${request.format === 'PDF' ? 'pdf' : 'fhir.json'}`
      save(file, name)
      return name
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patients', 'exports', patientId] }),
  })
}
