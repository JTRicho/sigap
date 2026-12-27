import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import { eventKey } from '../hooks/useTimeline'
import type { ExportData, ExportFormat, ExportReason, ExportSource } from '../export/exportTypes'
import type { TimelineEvent } from '../timelineTypes'
import { getMedicalSummary } from './medicalService'
import { getPatient } from './patientService'
import { getTimeline } from './timelineService'

const PAGE = 1000

/** Toute la chronologie, page par page ; un export ne s'arrête pas en silence à une limite. */
async function getAllEvents(patientId: string): Promise<TimelineEvent[]> {
  const events = new Map<string, TimelineEvent>()
  let before: string | undefined
  for (;;) {
    const page = await getTimeline(patientId, null, PAGE, before)
    for (const e of page) events.set(eventKey(e), e)
    if (page.length < PAGE) return [...events.values()]
    const next = page[page.length - 1].occurred_at
    if (next === before) throw new Error('Ce dossier est trop chargé pour être exporté en entier. Prévenez l’administrateur.')
    before = next
  }
}

/** Relit tout le dossier au moment de l'export, sous les droits de la personne connectée. */
export async function getExportSource(patientId: string): Promise<ExportSource> {
  const [record, summary, data, events] = await Promise.all([
    getPatient(patientId), getMedicalSummary(patientId),
    getSupabase().rpc('patient_export_data', { p_patient_id: patientId }), getAllEvents(patientId),
  ])
  if (data.error) throw toServiceError(data.error)
  if (!record) throw new Error('Ce patient est introuvable.')
  const content = data.data as unknown as ExportData
  return { patient: record.patient, contact: record.contact, summary, data: content, events, can: (code) => code in content.access }
}

export async function recordExport(patientId: string, format: ExportFormat, reason: ExportReason, recipient: string): Promise<void> {
  const { error } = await getSupabase().rpc('record_patient_export', {
    p_patient_id: patientId, p_format: format, p_reason: reason, p_recipient: recipient.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

export interface PastExport { id: string; format: ExportFormat; reason: ExportReason; recipient: string | null; exported_at: string; author: { display_name: string } | null }

export async function listExports(patientId: string): Promise<PastExport[]> {
  const { data, error } = await getSupabase().from('patient_record_exports')
    .select('id, format, reason, recipient, exported_at, author:profiles!patient_record_exports_exported_by_fkey(display_name)')
    .eq('patient_id', patientId).order('exported_at', { ascending: false }).limit(50)
  if (error) throw toServiceError(error)
  return data as unknown as PastExport[]
}
