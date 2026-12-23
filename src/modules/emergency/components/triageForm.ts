import { EMPTY_VITAL_FORM, type VitalFormValues } from '@/modules/vitals/types'
import { toMeasures, type FormProblem } from '@/modules/vitals/components/vitalValues'
import type { TriageVitals } from '../types'

/** Constantes du tri : toutes facultatives. Une saisie incomplète ou impossible est signalée, jamais ignorée. */
export function toTriageVitals(values: VitalFormValues): { vitals: TriageVitals | null; problem: FormProblem | null } {
  if (Object.values({ ...values, notes: '' }).every((v) => v.trim() === '')) return { vitals: null, problem: null }
  const result = toMeasures({ ...EMPTY_VITAL_FORM, ...values, notes: '' })
  if ('problem' in result) return { vitals: null, problem: result.problem }
  const m = result.measures
  const all = {
    temperature: m.temperature, heart_rate: m.heartRate, respiratory_rate: m.respiratoryRate, systolic_bp: m.systolicBp,
    diastolic_bp: m.diastolicBp, oxygen_saturation: m.oxygenSaturation, weight: m.weight, height: m.height,
  }
  return { vitals: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null)) as TriageVitals, problem: null }
}
