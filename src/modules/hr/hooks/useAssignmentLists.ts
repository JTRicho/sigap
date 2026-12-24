import type { AssignmentLists } from '../components/EmployeeFields'
import { useDirectory, usePositions, useServices } from './useHr'

/** Postes, services et responsables possibles, lus en une fois. */
export function useAssignmentLists(facilityId: string): { data: AssignmentLists | undefined; isError: boolean; error: Error | null } {
  const positions = usePositions()
  const services = useServices(facilityId)
  const staff = useDirectory(facilityId)
  const failed = [positions, services, staff].find((q) => q.isError)
  return {
    data: positions.data && services.data && staff.data ? { positions: positions.data, services: services.data, staff: staff.data } : undefined,
    isError: failed !== undefined, error: failed?.error ?? null,
  }
}
