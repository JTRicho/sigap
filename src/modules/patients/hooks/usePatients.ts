import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import * as service from '../services/patientService'
import type { Patient, PatientFormValues } from '../types'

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
  const trimmed = query.trim()
  // Moins de 2 caractères : même liste (« derniers patients »), donc même clé de cache.
  const q = trimmed.length >= 2 ? trimmed : ''
  return useQuery({
    queryKey: keys.list(q),
    queryFn: () => (q ? service.searchPatients(q) : service.listRecentPatients()),
    placeholderData: keepPreviousData,
  })
}

export function usePatient(id: string) {
  return useQuery({ queryKey: keys.detail(id), queryFn: () => service.getPatient(id), enabled: id !== '' })
}

/** Doublons possibles pendant la saisie d'un nouveau patient. */
export function usePatientDuplicates(criteria: service.DuplicateCriteria, enabled: boolean) {
  // Seuls ces 4 champs comptent : taper l'adresse ou la profession ne relance rien.
  const debounced = useDebounced(
    {
      lastName: criteria.lastName.trim(),
      firstName: criteria.firstName.trim(),
      birthDate: criteria.birthDate,
      phone: criteria.phone.trim(),
    },
    500,
  )
  const ready = enabled && debounced.lastName.length >= 2 && debounced.firstName.length >= 2
  return useQuery({
    queryKey: keys.duplicates(debounced),
    queryFn: () => service.findDuplicates(debounced),
    enabled: ready,
    placeholderData: keepPreviousData,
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
    mutationFn: ({ expectedUpdatedAt, values }: { expectedUpdatedAt: string; values: PatientFormValues }) =>
      service.updatePatient(id, expectedUpdatedAt, values),
    onSuccess: (patient: Patient) => {
      // La fiche affichée juste après est déjà à jour (pas d'ancienne version entre-temps).
      queryClient.setQueryData(keys.detail(id), (old: Awaited<ReturnType<typeof service.getPatient>>) =>
        old ? { ...old, patient } : old,
      )
      return queryClient.invalidateQueries({ queryKey: keys.all })
    },
  })
}
