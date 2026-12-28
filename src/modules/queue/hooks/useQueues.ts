import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import * as service from '../services/queueService'

export const queueKeys = {
  all: ['queue'] as const,
  queues: (facilityId: string) => ['queue', 'queues', facilityId] as const,
  board: (facilityId: string) => ['queue', 'board', facilityId] as const,
  visitTypes: (facilityId: string) => ['queue', 'visit-types', facilityId] as const,
  openEncounters: ['queue', 'open-encounter'] as const,
  openEncounter: (patientId: string) => ['queue', 'open-encounter', patientId] as const,
}

/** Heure courante, rafraîchie régulièrement (pour les temps d'attente affichés). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

export function useQueueList(facilityId: string) {
  return useQuery({
    queryKey: queueKeys.queues(facilityId),
    queryFn: () => service.listQueues(facilityId),
    enabled: facilityId !== '',
  })
}

/**
 * Tableau des files, tenu à jour en temps réel : chaque changement de ticket dans
 * l'établissement relance la lecture. Une relecture toutes les 30 s rattrape une
 * éventuelle coupure du temps réel.
 */
export function useQueueBoard(facilityId: string) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!facilityId) return
    return service.subscribeToTickets(facilityId, () => {
      void queryClient.invalidateQueries({ queryKey: queueKeys.board(facilityId) })
      void queryClient.invalidateQueries({ queryKey: queueKeys.openEncounters })
    })
  }, [facilityId, queryClient])
  return useQuery({
    queryKey: queueKeys.board(facilityId),
    queryFn: () => service.getBoard(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

/** Types de venue et praticiens disponibles, relus à l'ouverture : une absence a pu être notée depuis. */
export function useVisitTypes(facilityId: string) {
  return useQuery({
    queryKey: queueKeys.visitTypes(facilityId),
    queryFn: () => service.listVisitTypes(facilityId),
    enabled: facilityId !== '',
    staleTime: 0,
  })
}

export function useOpenEncounter(patientId: string) {
  return useQuery({
    queryKey: queueKeys.openEncounter(patientId),
    queryFn: () => service.getOpenEncounter(patientId),
    enabled: patientId !== '',
    refetchInterval: 30_000,
  })
}

function useInvalidateQueue() {
  const queryClient = useQueryClient()
  // Les tickets et venues ont changé ; la liste des files, elle, ne bouge pas.
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['queue', 'board'] }),
      queryClient.invalidateQueries({ queryKey: queueKeys.openEncounters }),
      // « Déjà payé » à la caisse : la facture a pu être annulée ou créée entre-temps.
      queryClient.invalidateQueries({ queryKey: ['billing', 'encounter'] }),
    ])
}

export function useOpenEncounterMutation() {
  const invalidate = useInvalidateQueue()
  return useMutation({ mutationFn: service.openEncounter, onSettled: invalidate })
}

export function useCancelEncounter() {
  const invalidate = useInvalidateQueue()
  return useMutation({
    mutationFn: ({ encounterId, reason }: { encounterId: string; reason: string }) =>
      service.cancelEncounter(encounterId, reason),
    onSettled: invalidate,
  })
}

export function useChangeVisitType() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateQueue()
  return useMutation({
    mutationFn: service.changeVisitType,
    onSettled: () =>
      Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['cash', 'visit-complements'] })]),
  })
}

export function useCallNext() {
  const invalidate = useInvalidateQueue()
  return useMutation({ mutationFn: service.callNext, onSettled: invalidate })
}

export function useTicketAction() {
  const invalidate = useInvalidateQueue()
  return useMutation({
    mutationFn: ({ action, ticketId }: { action: service.TicketAction; ticketId: string }) =>
      service.ticketAction(action, ticketId),
    onSettled: invalidate,
  })
}
