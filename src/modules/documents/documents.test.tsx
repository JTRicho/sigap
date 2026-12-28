import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import { validatePatientForm } from '@/modules/patients/components/validatePatientForm'
import { EMPTY_PATIENT_FORM, type Patient } from '@/modules/patients/types'
import * as documentService from './services/documentService'
import { EMPTY_DRAFT, draftFrom, draftProblem, initialDraft, restUntil, toIssueInput, unavailable } from './components/documentDraft'
import { babyText, birthText, pregnancyAge, presenceText } from './components/documentDisplay'
import type { DocumentSources, MedicalDocument } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/documentService', () => ({
  getDocumentSources: vi.fn(), previewDocument: vi.fn(), issueDocument: vi.fn(), getDocument: vi.fn(), cancelDocument: vi.fn(),
  recordPrint: vi.fn(), listPatientDocuments: vi.fn(), getRegister: vi.fn(), getDocumentBilling: vi.fn(), withdrawDuplicate: vi.fn(),
}))

const auth = vi.mocked(authService)
const service = vi.mocked(documentService)

const MEDECIN: UserContext = {
  userId: 'u-med', displayName: 'Dr Test', roleLabels: ['Médecin généraliste'], facilityId: 'f1', facilityName: 'Clinique test',
  permissions: ['patient.view', 'document.issue_medical', 'document.issue_presence', 'document.view'],
}
const ACCUEIL: UserContext = { ...MEDECIN, userId: 'u-acc', permissions: ['patient.view', 'document.issue_presence'] }
const DIRECTEUR: UserContext = { ...MEDECIN, userId: 'u-dir', permissions: ['patient.view', 'document.view_register'] }

const PATIENT = {
  id: 'p1', facility_id: 'f1', patient_number: 'PAT-1', last_name: 'HOUNKPÈ', first_name: 'Aïcha', middle_name: null, gender: 'F',
  birth_date: '1990-04-12', birth_date_is_estimated: false, birth_place: 'Cotonou', status: 'ACTIVE', created_at: '2026-12-13T07:00:00Z', updated_at: 'x',
} as Patient

const SOURCES: DocumentSources = {
  identity_pending: false,
  encounters: [{ id: 'e1', arrived_at: '2026-12-28T07:00:00Z', closed_at: '2026-12-28T09:30:00Z' }],
  consultations: [{ id: 'c1', examined_at: '2026-12-28T08:00:00Z', draft: true, report_number: null }],
  admissions: [], care_days: [{ day: '2026-12-28', label: 'Consultation' }],
  rests: [{ id: 'r1', number: 'DOC-2026-000001', rest_from: '2026-12-20', rest_until: '2026-12-27' }], death: null,
  antenatal_visits: null, pregnancy: null, deliveries: null, surgeries: null,
}

const DOC: MedicalDocument = {
  id: 'd1', patient_id: 'p1', facility_id: 'f1', document_number: 'DOC-2026-000007', kind: 'REST', status: 'ISSUED',
  content: {
    patient: { last_name: 'HOUNKPÈ', first_name: 'Aïcha', gender: 'F', birth_date: '1990-04-12', birth_date_is_estimated: false, birth_place: 'Cotonou', patient_number: 'PAT-1' },
    facility: { name: 'Clinique test', phone: '+229 01 02 03 04' }, signer: { name: 'Dr Test', title: 'Médecin généraliste' },
    facts: { examined_on: '2026-12-28', rest_from: '2026-12-28', rest_until: '2026-12-30', rest_days: 3 },
  },
  consultation_id: 'c1', admission_id: null, encounter_id: null, antenatal_visit_id: null, delivery_id: null, surgery_id: null, extends_document_id: null,
  signed_at: new Date().toISOString(), signed_by: 'u-med', cancelled_at: null, cancel_reason: null,
}

function open(path: string, user: UserContext) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(patientService.getPatient).mockResolvedValue({ patient: PATIENT, contact: null })
  service.getDocumentSources.mockResolvedValue(SOURCES)
  service.getDocument.mockResolvedValue({ document: DOC, prints: [], replacedBy: null })
  service.getDocumentBilling.mockResolvedValue({ duplicate_charged: false, charges: [] })
})

describe('règles du formulaire', () => {
  it('part de l’examen d’où l’on vient, sinon du plus récent', () => {
    const none = { consultation: null, sejour: null, venue: null }
    const s = { ...SOURCES, admissions: [
      { id: 's1', admitted_at: '2026-12-28T09:00:00Z', discharged_at: null, exams: ['2026-12-28T10:00:00Z', '2026-12-28T09:30:00Z'], service: null },
      { id: 's2', admitted_at: '2026-12-28T11:00:00Z', discharged_at: null, exams: [], service: null }] }
    expect(initialDraft(s, none, '2026-12-28').exam).toBe('sejour:s1|2026-12-28T10:00:00Z')
    expect(initialDraft(s, { ...none, consultation: 'c1' }, '2026-12-28').exam).toBe('consultation:c1')
    expect(initialDraft(s, { ...none, consultation: 'autre' }, '2026-12-28').exam).toBe('sejour:s1|2026-12-28T10:00:00Z')
    // La visite choisie part avec son heure : le certificat ne dit pas une autre date.
    expect(toIssueInput({ ...EMPTY_DRAFT, kind: 'INJURY', exam: 'sejour:s1|2026-12-28T09:30:00Z' }, 'p1', null)).toMatchObject({ p_admission_id: 's1', p_examined_at: '2026-12-28T09:30:00Z' })
  })

  it('compte le premier jour dans le repos et demande de confirmer plus de 30 jours', () => {
    expect(restUntil({ restFrom: '2026-12-30', restDays: '3' })).toBe('2027-01-01')
    expect(restUntil({ restFrom: '2026-12-30', restDays: '1.5' })).toBe('')
    const long = { ...EMPTY_DRAFT, kind: 'REST' as const, exam: 'consultation:c1', restFrom: '2026-12-30', restDays: '31' }
    expect(draftProblem(long, false)).toMatch('30 jours')
    expect(draftProblem({ ...long, confirmLong: true }, false)).toBeNull()
  })

  it('n’envoie jamais un diagnostic décoché, ni les champs d’un autre document', () => {
    const draft = { ...EMPTY_DRAFT, kind: 'REST' as const, exam: 'consultation:c1', restFrom: '2026-12-28', restDays: '3', diagnosis: 'Paludisme', body: 'secret' }
    const input = toIssueInput(draft, 'p1', null)
    expect(input).not.toHaveProperty('p_diagnosis')
    expect(input).not.toHaveProperty('p_body')
    expect(input).toMatchObject({ p_consultation_id: 'c1', p_rest_days: 3 })
    expect(toIssueInput({ ...draft, diagnosisRequested: true }, 'p1', null).p_diagnosis).toBe('Paludisme')
  })

  it('dit pourquoi un document n’est pas possible', () => {
    expect(unavailable('HOSPITALIZATION', SOURCES, false, false)).toMatch('jamais été installé')
    expect(unavailable('DEATH', SOURCES, false, false)).toMatch('pas déclaré')
    const death = { ...SOURCES, death: { died_at: null, national_id: null, issued_number: 'DOC-9' } }
    expect(unavailable('DEATH', death, true, false)).toMatch('DOC-9')
    expect(unavailable('DEATH', death, true, true)).toBeNull()
    expect(unavailable('REST', SOURCES, true, false)).toMatch('décédé')
  })

  it('reprend le document à corriger', () => {
    expect(draftFrom(DOC, EMPTY_DRAFT)).toMatchObject({ kind: 'REST', exam: 'consultation:c1', restDays: '3', diagnosisRequested: false })
  })

  it('écrit la naissance et la présence en toutes lettres', () => {
    expect(birthText(DOC.content.patient)).toBe('née le 12/04/1990 à Cotonou')
    expect(birthText({ ...DOC.content.patient, birth_date_is_estimated: true, gender: 'M' })).toBe('né vers 1990 à Cotonou')
    expect(presenceText({ arrived_at: '2026-12-28T07:00:00Z', left_at: '2026-12-28T09:30:00Z' })).toBe('le 28/12/2026 de 08:00 à 10:30')
    expect(presenceText({ arrived_at: '2026-12-28T07:00:00Z', present_at: '2026-12-28T09:30:00Z' })).toBe('le 28/12/2026 depuis 08:00, et l’est encore à 10:30')
  })

  it('contrôle le NPI de la fiche patient', () => {
    const v = { ...EMPTY_PATIENT_FORM, lastName: 'A', firstName: 'B', gender: 'F' as const, birthDate: '1990-01-01' }
    expect(validatePatientForm({ ...v, nationalId: 'AB12' })?.field).toBe('nationalId')
    expect(validatePatientForm({ ...v, nationalId: '12 3456 7890' })).toBeNull()
  })
})

describe('délivrer un document', () => {
  it('montre le document avant de le délivrer, puis ouvre la page d’impression', async () => {
    service.previewDocument.mockResolvedValue({ ...DOC, document_number: null })
    service.issueDocument.mockResolvedValue(DOC)
    const router = open('/patients/p1/documents/nouveau?consultation=c1', MEDECIN)
    await userEvent.click(await screen.findByRole('radio', { name: /Certificat de repos/ }))
    await userEvent.type(screen.getByLabelText('Nombre de jours'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Voir le document' }))
    expect(await screen.findByText('Numéro donné à la signature')).toBeInTheDocument()
    expect(screen.getByText(/ressources humaines/)).toBeInTheDocument()
    expect(service.issueDocument).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Délivrer ce document' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/documents/d1'))
    expect(service.issueDocument.mock.calls[0][0].input).toMatchObject({ p_kind: 'REST', p_consultation_id: 'c1' })
  })

  it('ouvre le nouveau document après un remplacement', async () => {
    service.previewDocument.mockResolvedValue({ ...DOC, document_number: null })
    service.issueDocument.mockImplementation(async () => {
      service.getDocument.mockImplementation(async (id) => ({ document: { ...DOC, id, status: id === 'd1' ? 'CANCELLED' : 'ISSUED' }, prints: [], replacedBy: null }))
      return { ...DOC, id: 'd2' }
    })
    const router = open('/patients/p1/documents/nouveau?remplace=d1', MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Voir le document' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif du remplacement')
    await userEvent.type(screen.getByLabelText('Motif du remplacement'), 'Faute')
    await userEvent.click(screen.getByRole('button', { name: 'Voir le document' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Délivrer ce document' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/documents/d2'))
    expect(service.issueDocument.mock.calls[0][0].input).toMatchObject({ p_replaces_id: 'd1', p_replace_reason: 'Faute' })
  })

  it('ne délivre rien au nom d’un patient inconnu', () => {
    expect(unavailable('PRESENCE', { ...SOURCES, identity_pending: true }, false, false)).toMatch('Identité provisoire')
  })

  it('après une panne de réseau, renvoie le même document sans le laisser changer', async () => {
    service.previewDocument.mockResolvedValue({ ...DOC, document_number: null })
    service.issueDocument.mockRejectedValue(new ServiceError('Une erreur est survenue.'))
    open('/patients/p1/documents/nouveau', MEDECIN)
    await userEvent.click(await screen.findByRole('radio', { name: /Certificat médical/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Ce que vous avez constaté' }), 'Plaie')
    await userEvent.click(screen.getByRole('button', { name: 'Voir le document' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Délivrer ce document' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    const ids = service.issueDocument.mock.calls.map(([x]) => x.requestId)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  it('demande si le patient est encore là quand sa venue du jour reste ouverte', async () => {
    service.getDocumentSources.mockResolvedValue({ ...SOURCES, encounters: [{ id: 'e1', arrived_at: new Date().toISOString(), closed_at: null }] })
    service.previewDocument.mockResolvedValue(DOC)
    open('/patients/p1/documents/nouveau', ACCUEIL)
    await userEvent.click(await screen.findByRole('button', { name: 'Voir le document' }))
    expect(screen.getByRole('alert')).toHaveTextContent('encore là')
    await userEvent.click(screen.getByRole('radio', { name: 'Non' }))
    await userEvent.click(screen.getByRole('button', { name: 'Voir le document' }))
    await waitFor(() => expect(service.previewDocument.mock.calls[0][0]).toMatchObject({ p_encounter_id: 'e1', p_still_present: false }))
  })

  it('prévient avant de quitter une saisie non délivrée', async () => {
    const router = open('/patients/p1/documents/nouveau', MEDECIN)
    await userEvent.click(await screen.findByRole('radio', { name: /Attestation de soins/ }))
    await userEvent.click(screen.getByRole('link', { name: 'Annuler' }))
    expect(await screen.findByRole('dialog', { name: 'Quitter sans délivrer ?' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/patients/p1/documents/nouveau')
  })

  it('ne propose à l’accueil que l’attestation de présence', async () => {
    service.getDocumentSources.mockResolvedValue({ ...SOURCES, consultations: null, admissions: null, care_days: null, rests: null })
    open('/patients/p1/documents/nouveau', ACCUEIL)
    expect(await screen.findByRole('radio', { name: /Attestation de présence/ })).toBeChecked()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
  })

  it('refuse l’écran à qui ne délivre rien', async () => {
    open('/patients/p1/documents/nouveau', DIRECTEUR)
    expect(await screen.findByText(/ne donne pas accès/)).toBeInTheDocument()
  })
})

describe('imprimer et annuler', () => {
  it('trace l’impression avant d’imprimer, et n’imprime rien si la trace échoue', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    service.recordPrint.mockRejectedValueOnce(new Error('Réseau coupé'))
    open('/documents/d1', MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Imprimer' }))
    expect(await screen.findByText('Réseau coupé')).toBeInTheDocument()
    expect(print).not.toHaveBeenCalled()
    service.recordPrint.mockResolvedValue({ id: 'i1', kind: 'DUPLICATE', printed_at: new Date().toISOString(), printed_by: 'u-med', printedByName: null })
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer' }))
    await waitFor(() => expect(print).toHaveBeenCalledOnce())
    expect(screen.getByText('Duplicata')).toBeInTheDocument()
    print.mockRestore()
  })

  it('demande un motif pour annuler, et ne laisse pas un confrère annuler', async () => {
    open('/documents/d1', MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Annuler ce document' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif')
    expect(service.cancelDocument).not.toHaveBeenCalled()
  })

  it('ne montre pas « Annuler » à un confrère', async () => {
    open('/documents/d1', { ...MEDECIN, userId: 'u-autre' })
    await screen.findByRole('button', { name: 'Imprimer' })
    expect(screen.queryByRole('button', { name: 'Annuler…' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Corriger et remplacer' })).not.toBeInTheDocument()
  })
})

describe('registre', () => {
  it('ne montre au directeur ni nom de patient ni lien', async () => {
    service.getRegister.mockResolvedValue([{ id: 'd1', document_number: 'DOC-2026-000007', kind: 'REST', status: 'ISSUED', signed_at: '2026-12-28T08:00:00Z',
      signer_name: 'Dr Test', facility_name: 'Cotonou', prints: 1, patient_name: null, can_open: false }])
    open('/documents', DIRECTEUR)
    expect(await screen.findByText('DOC-2026-000007')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Patient' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'DOC-2026-000007' })).not.toBeInTheDocument()
  })
})

describe('documents spécialisés', () => {
  const none = { consultation: null, sejour: null, venue: null }
  const FULL: DocumentSources = {
    ...SOURCES,
    consultations: [{ id: 'c1', examined_at: '2026-12-28T08:00:00Z', draft: true, report_number: null }, { id: 'c0', examined_at: '2026-12-20T08:00:00Z', draft: false, report_number: null }],
    antenatal_visits: [{ id: 'v1', examined_at: '2026-12-28T10:00:00Z' }], pregnancy: { number: 'GRO-1', due_on: '2027-07-23' },
    deliveries: [{ id: 'a1', number: 'ACC-1', delivered_at: '2026-01-02T08:00:00Z', has_addenda: true, issued_number: 'DOC-9' }], surgeries: [],
  }
  const draft = (change: Partial<typeof EMPTY_DRAFT>) => ({ ...initialDraft(FULL, none, '2026-12-28'), ...change })

  it('envoie la consultation prénatale comme examen', () => {
    expect(toIssueInput(draft({ kind: 'PREGNANCY' }), 'p1', null)).toMatchObject({ p_kind: 'PREGNANCY', p_antenatal_visit_id: 'v1', p_consultation_id: undefined })
  })
  it('ne propose pas de brouillon comme compte rendu', () => {
    expect(toIssueInput(draft({ kind: 'MEDICAL_REPORT' }), 'p1', null)).toMatchObject({ p_consultation_id: 'c0' })
    expect(unavailable('MEDICAL_REPORT', SOURCES, false, false)).toMatch(/signé aucune consultation/)
  })
  it('dit pourquoi un document n’est pas possible', () => {
    expect(unavailable('PREGNANCY', SOURCES, false, false)).toMatch(/Aucune grossesse/)
    expect(unavailable('DELIVERY', FULL, false, false)).toMatch(/DOC-9/)
    expect(unavailable('DELIVERY', FULL, false, true)).toBeNull()
    expect(unavailable('FITNESS', FULL, true, false)).toBe('Patient décédé.')
  })
  it('n’envoie pas des réserves effacées par un changement de conclusion', () => {
    const d = draft({ kind: 'FITNESS', purpose: 'SPORT', activity: 'Football', conclusion: 'FIT', limits: 'Pas de saut' })
    expect(draftProblem(d, false)).toBeNull()
    expect(toIssueInput(d, 'p1', null).p_details).toEqual({ purpose: 'SPORT', activity: 'Football', conclusion: 'FIT', limits: null })
    expect(draftProblem({ ...d, conclusion: 'LIMITED', limits: ' ' }, false)).toBe('Écrivez les réserves.')
  })
  it('demande la date de l’accident et sépare déclarations et constatations', () => {
    const d = draft({ kind: 'WORK_ACCIDENT', declared: 'Chute', body: 'Plaie' })
    expect(draftProblem(d, false)).toBe('Indiquez la date de l’accident.')
    expect(toIssueInput({ ...d, occurredOn: '2026-12-27' }, 'p1', null)).toMatchObject({ p_body: 'Plaie', p_details: { declared: 'Chute', incapacity_days: null, occurred_on: '2026-12-27' } })
  })
  it('n’écrit le diagnostic d’un compte rendu que si le patient le demande', () => {
    expect(toIssueInput(draft({ kind: 'MEDICAL_REPORT' }), 'p1', null).p_diagnosis_requested).toBe(false)
    expect(toIssueInput(draft({ kind: 'MEDICAL_REPORT', diagnosisRequested: true }), 'p1', null).p_diagnosis_requested).toBe(true)
  })
  it('imprime une réquisition et une incapacité non évaluée', async () => {
    service.getDocument.mockResolvedValue({ document: { ...DOC, kind: 'INJURY', content: { ...DOC.content, facts: {
      examined_at: '2026-12-28T08:00:00Z', declared: 'Coup', body: 'Hématome', requisition: 'Commissariat, PV 12' } } }, prints: [], replacedBy: null })
    open('/documents/d1', MEDECIN)
    expect(await screen.findByText('non évaluée à ce jour')).toBeInTheDocument()
    expect(screen.getByText(/sur réquisition \(Commissariat, PV 12\)/)).toBeInTheDocument()
    expect(screen.queryByText(/remis en main propre/)).not.toBeInTheDocument()
  })
  it('écrit la naissance et l’âge de la grossesse en toutes lettres', () => {
    expect(pregnancyAge(73)).toBe('10 semaines d’aménorrhée et 3 jours')
    expect(babyText({ born_at: '2026-12-28T07:42:00Z', sex: 'F', alive: true })).toBe('une fille, née vivante le 28/12/2026 à 08:42')
    expect(babyText({ born_at: '2026-12-28T07:42:00Z', sex: 'M', alive: false })).toBe('un garçon, mort-né le 28/12/2026 à 08:42')
  })
  it('la sage-femme ne voit que la grossesse, l’accouchement et la présence', async () => {
    service.getDocumentSources.mockResolvedValue({ ...FULL, consultations: null, admissions: null, care_days: null, rests: null, surgeries: null })
    open('/patients/p1/documents/nouveau', { ...MEDECIN, userId: 'u-sf', permissions: ['patient.view', 'document.issue_maternity', 'document.issue_presence', 'document.view'] })
    expect(await screen.findByRole('radio', { name: /Certificat de grossesse/ })).toBeEnabled()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
  })
  it('imprime les rubriques et les avenants d’un compte rendu', async () => {
    service.getDocument.mockResolvedValue({ document: { ...DOC, kind: 'OPERATIVE_REPORT', content: { ...DOC.content, facts: {
      examined_on: '2026-12-28', surgery_number: 'INT-1', sections: [{ title: 'Technique', text: 'Voie de McBurney' }], addenda: [{ at: '2026-12-28T10:00:00Z', author: 'Dr Bloc', text: 'Drain retiré' }] } } }, prints: [], replacedBy: null })
    open('/documents/d1', MEDECIN)
    expect(await screen.findByText('Voie de McBurney')).toBeInTheDocument()
    expect(screen.getByText('Drain retiré')).toBeInTheDocument()
    expect(screen.getByText(/Compte rendu établi par/)).toBeInTheDocument()
  })
})

describe('paiement du document', () => {
  const billing = (status: 'NOT_BILLED' | 'PAID', duplicate = false) => ({
    duplicate_charged: duplicate, charges: [{ id: 'dc1', is_duplicate: false, charged_at: '2026-12-28T10:00:00Z', status }],
  })
  const printed = { id: 'i1', kind: 'ORIGINAL' as const, printed_at: '2026-12-28T10:00:00Z', printed_by: 'u-med', printedByName: null }

  it('dit qu’il reste à payer, sans montant, et prévient du duplicata payant', async () => {
    service.getDocument.mockResolvedValue({ document: DOC, prints: [printed], replacedBy: null })
    service.getDocumentBilling.mockResolvedValue(billing('NOT_BILLED', true))
    open('/documents/d1', MEDECIN)
    expect(await screen.findByText('À payer à la caisse. Remettez le document sans attendre le paiement.')).toBeInTheDocument()
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer un duplicata (payant)' }))
    expect(service.recordPrint).not.toHaveBeenCalled()
    service.recordPrint.mockResolvedValue({ ...printed, id: 'i2', kind: 'DUPLICATE' })
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer le duplicata payant' }))
    await waitFor(() => expect(service.recordPrint.mock.calls[0][0]).toEqual({ id: 'd1', spoiled: false }))
  })

  it('duplicata lancé par erreur : se retire de la caisse', async () => {
    service.getDocument.mockResolvedValue({ document: DOC, prints: [printed, { ...printed, id: 'i2', kind: 'DUPLICATE' }], replacedBy: null })
    service.getDocumentBilling.mockResolvedValue({ duplicate_charged: false, charges: [{ id: 'dc2', is_duplicate: true, charged_at: '2026-12-28T10:00:00Z', status: 'NOT_BILLED' }] })
    service.withdrawDuplicate.mockResolvedValue()
    open('/documents/d1', MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Ne pas facturer ce duplicata' }))
    await waitFor(() => expect(service.withdrawDuplicate.mock.calls[0][0]).toBe('dc2'))
  })

  it('gratuit : ne parle pas de paiement', async () => {
    service.getDocument.mockResolvedValue({ document: DOC, prints: [printed], replacedBy: null })
    open('/documents/d1', MEDECIN)
    expect(await screen.findByRole('button', { name: 'Imprimer un duplicata' })).toBeInTheDocument()
    expect(screen.queryByText(/caisse|payé/)).not.toBeInTheDocument()
  })

  it('annulé après paiement : oriente vers le remboursement', async () => {
    service.getDocument.mockResolvedValue({ document: { ...DOC, status: 'CANCELLED' }, prints: [], replacedBy: null })
    service.getDocumentBilling.mockResolvedValue(billing('PAID'))
    open('/documents/d1', MEDECIN)
    expect(await screen.findByText(/Si le patient a payé ce document, adressez-le au directeur financier/)).toBeInTheDocument()
  })
})
