import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Database } from '@/core/supabase/database.types'
import type { DocumentBilling, DocumentDetail, DocumentKind, DocumentSources, DocumentPrint, MedicalDocument, PatientDocumentRow, RegisterRow } from '../types'

type IssueArgs = Database['public']['Functions']['issue_medical_document']['Args']
/** Faits choisis par le signataire ; la base relit elle-même les dates dans le dossier. */
export type IssueInput = Omit<IssueArgs, 'p_kind' | 'p_preview' | 'p_request_id'> & { p_kind: DocumentKind }

export async function getDocumentSources(patientId: string): Promise<DocumentSources> {
  const { data, error } = await getSupabase().rpc('document_sources', { p_patient_id: patientId })
  if (error) throw toServiceError(error)
  return data as unknown as DocumentSources
}

async function send(input: IssueInput, requestId: string, preview: boolean): Promise<MedicalDocument> {
  const { data, error } = await getSupabase().rpc('issue_medical_document', { ...input, p_request_id: requestId, p_preview: preview })
  if (error) throw toServiceError(error)
  return data as unknown as MedicalDocument
}

/** Le document tel qu'il sera signé, sans rien enregistrer. */
export const previewDocument = (input: IssueInput) => send(input, crypto.randomUUID(), true)
/** requestId : le même pour un envoi répété, qui ne crée alors pas de second document. */
export const issueDocument = ({ input, requestId }: { input: IssueInput; requestId: string }) => send(input, requestId, false)

export async function getDocument(id: string): Promise<DocumentDetail | null> {
  const db = getSupabase()
  const [doc, prints, next] = await Promise.all([
    db.from('medical_documents').select('*').eq('id', id).maybeSingle(),
    db.from('medical_document_prints')
      .select('id, kind, printed_at, printed_by, printer:profiles!medical_document_prints_printed_by_fkey(display_name)')
      .eq('document_id', id).order('printed_at'),
    db.from('medical_documents').select('id, document_number').eq('replaces_id', id).maybeSingle(),
  ])
  for (const { error } of [doc, prints, next]) if (error) throw toServiceError(error)
  if (!doc.data) return null
  return {
    document: doc.data as unknown as MedicalDocument,
    prints: (prints.data ?? []).map(({ printer, ...row }) => ({
      ...row, printedByName: (printer as { display_name: string } | null)?.display_name ?? null,
    })) as DocumentPrint[],
    replacedBy: next.data,
  }
}

export async function getDocumentBilling(id: string): Promise<DocumentBilling> {
  const { data, error } = await getSupabase().rpc('document_billing', { p_document_id: id })
  if (error) throw toServiceError(error)
  return data as unknown as DocumentBilling
}

/** Duplicata lancé par erreur : retiré de la caisse tant qu'il n'est pas facturé. */
export async function withdrawDuplicate(chargeId: string): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_duplicate_charge', { p_charge_id: chargeId })
  if (error) throw toServiceError(error)
}

export async function cancelDocument({ id, reason }: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_medical_document', { p_document_id: id, p_reason: reason })
  if (error) throw toServiceError(error)
}

/** Trace l'impression avant d'imprimer ; la base dit si c'est l'original ou un duplicata. */
export async function recordPrint({ id, spoiled }: { id: string; spoiled: boolean }): Promise<DocumentPrint> {
  const { data, error } = await getSupabase().rpc('record_document_print', { p_document_id: id, p_spoiled: spoiled })
  if (error) throw toServiceError(error)
  return { id: data.id, kind: data.kind as DocumentPrint['kind'], printed_at: data.printed_at, printed_by: data.printed_by, printedByName: null }
}

export async function listPatientDocuments(patientId: string): Promise<PatientDocumentRow[]> {
  const { data, error } = await getSupabase().rpc('patient_documents', { p_patient_id: patientId })
  if (error) throw toServiceError(error)
  return data as PatientDocumentRow[]
}

export async function getRegister(from: string, to: string): Promise<RegisterRow[]> {
  const { data, error } = await getSupabase().rpc('document_register', { p_from: from, p_to: to })
  if (error) throw toServiceError(error)
  return data as RegisterRow[]
}
