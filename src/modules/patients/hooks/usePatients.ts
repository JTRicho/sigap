import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import * as service from '../services/patientService'
import type { PatientFormValues } from '../types'

const keys = {
  all: ['patients'] as const,
  list: (query: string) => ['patients', 'list', query] as const,
  detail: (id: string) => ['patients', 'detail', id] as const,
  duplicates: (v: object) => ['patients', 'duplicates', v] as const,
}

/** Retarde une valeur (ex. la saisie de recherche) pour ne pas interroger le serveur à chaque touche. */
export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

/** Liste : derniers patients si la recherche est vide, sinon résultats de recherche. */
export function usePatientList(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: keys.list(q),
    queryFn: () => (q.length >= 2 ? service.searchPatients(q) : service.listRecentPatients()),
    placeholderData: (previous) => previous,
  })
}

export function usePatient(id: string) {
  return useQuery({ queryKey: keys.detail(id), queryFn: () => service.getPatient(id) })
}

/** Doublons possibles pendant la saisie d'un nouveau patient. */
export function usePatientDuplicates(
  values: Pick<PatientFormValues, 'lastName' | 'firstName' | 'birthDate' | 'phone'>,
  enabled: boolean,
) {
  const debounced = useDebounced(values, 500)
  const ready = enabled && debounced.lastName.trim().length >= 2 && debounced.firstName.trim().length >= 2
  return useQuery({
    queryKey: keys.duplicates(debounced),
    queryFn: () => service.findDuplicates(debounced),
    enabled: ready,
  })
}

export function useCreatePatient() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ facilityId, values }: { facilityId: string; values: PatientFormValues }) =>
      service.createPatient(facilityId, values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  })
}

export function useUpdatePatient(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: PatientFormValues) => service.updatePatient(id, values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.all }),
  })
}
