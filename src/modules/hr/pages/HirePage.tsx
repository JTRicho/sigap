import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { AssignmentFields, IdentityFields } from '../components/EmployeeFields'
import { checkAssignment, checkIdentity, EMPTY_IDENTITY, identityValues, values } from '../components/hrChecks'
import { FORM, HrPage } from '../components/Parts'
import { useSubmit } from '../components/useSubmit'
import { useAssignmentLists } from '../hooks/useAssignmentLists'
import { useRegisterEmployee } from '../hooks/useHr'

/** Nouveau dossier ; le contrat se propose ensuite, depuis le dossier. */
export function HirePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const navigate = useNavigate()
  const lists = useAssignmentLists(facilityId)
  const [identity, setIdentity] = useState(EMPTY_IDENTITY)
  const [assignment, setAssignment] = useState({ position_id: '', service_id: '', manager_id: '' })
  const [hireDate, setHireDate] = useState('')
  const register = useRegisterEmployee()
  const { error, submit } = useSubmit()
  // Même numéro d'envoi tant que la saisie ne change pas : un second clic ne crée pas de doublon.
  const submission = useRef<{ content: string; id: string } | null>(null)
  const duplicate = register.error instanceof ServiceError && register.error.hint === 'CONFIRM_DUPLICATE'
  const message = error ?? register.error?.message
  function send(confirmDuplicate: boolean) {
    void submit(checkIdentity(identity) ?? checkAssignment(assignment) ?? (hireDate ? null : 'Indiquez la date d’embauche.'), async () => {
      const all = { ...identityValues(identity), ...values(assignment), hire_date: hireDate }
      const content = JSON.stringify(all)
      if (submission.current?.content !== content) submission.current = { content, id: crypto.randomUUID() }
      const id = await register.mutateAsync({ facilityId, values: all, submissionId: submission.current.id, confirmDuplicate })
      await navigate(`/personnel/dossiers/${id}`)
    })
  }
  return (
    <HrPage title="nouvel agent">
      <div className="space-y-4">
        <Hint><p>Seuls le profil, le nom, le prénom, le sexe, la date de naissance, le poste et la date d’embauche sont obligatoires : le reste se complète plus tard. Pour une personne déjà en poste, mettez sa vraie date d’embauche. Ensuite, proposez le contrat depuis le dossier.</p></Hint>
        <Loaded query={lists}>
          {(data) => (
            <form noValidate aria-label="Nouvel agent" className={FORM} onSubmit={(e) => { e.preventDefault(); send(false) }}>
              <IdentityFields value={identity} onChange={(v) => { setIdentity(v); if (duplicate) register.reset() }} />
              <AssignmentFields value={assignment} lists={data} onChange={setAssignment} />
              <TextField label="Date d’embauche (l’ancienneté part de ce jour)" type="date" className="max-w-xs" value={hireDate} onChange={(e) => setHireDate(e.target.value)} />
              {message && <ErrorText>{message}</ErrorText>}
              <div className="flex gap-2">
                <Button type="submit" variant="module" disabled={register.isPending}>{register.isPending ? 'Envoi…' : 'Créer le dossier'}</Button>
                {duplicate && !error && <Button variant="outline" disabled={register.isPending} onClick={() => send(true)}>C’est une autre personne : créer quand même</Button>}
              </div>
            </form>
          )}
        </Loaded>
      </div>
    </HrPage>
  )
}
