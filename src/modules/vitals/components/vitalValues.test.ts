import { describe, expect, it } from 'vitest'
import { EMPTY_VITAL_FORM } from '../types'
import { computeBmi, parseMeasure, toMeasures, vitalFlags } from './vitalValues'

describe('constantes : saisie', () => {
  it('accepte la virgule décimale', () => {
    expect(parseMeasure('38,4')).toBe(38.4)
    expect(parseMeasure('')).toBeNull()
    expect(parseMeasure('abc')).toBeNaN()
  })
  it('exige au moins une mesure', () => {
    expect(toMeasures(EMPTY_VITAL_FORM)).toMatchObject({ problem: { message: 'Saisissez au moins une mesure.' } })
  })
  it('refuse une valeur hors limites', () => {
    expect(toMeasures({ ...EMPTY_VITAL_FORM, temperature: '52' })).toMatchObject({ problem: { field: 'temperature' } })
    expect(toMeasures({ ...EMPTY_VITAL_FORM, heartRate: '80,5' })).toMatchObject({ problem: { field: 'heartRate' } })
  })
  it('contrôle la tension', () => {
    expect(toMeasures({ ...EMPTY_VITAL_FORM, systolicBp: '120' })).toMatchObject({ problem: { field: 'diastolicBp' } })
    expect(toMeasures({ ...EMPTY_VITAL_FORM, systolicBp: '80', diastolicBp: '120' })).toMatchObject({
      problem: { message: 'La minima doit être inférieure à la maxima.' },
    })
  })
  it('convertit une saisie complète', () => {
    expect(toMeasures({ ...EMPTY_VITAL_FORM, temperature: '38,4', weight: '72,5', notes: ' ok ' })).toEqual({
      measures: expect.objectContaining({ temperature: 38.4, weight: 72.5, systolicBp: null, notes: 'ok' }),
    })
  })
  it('calcule l’IMC', () => expect(computeBmi(72.5, 175)).toBe(23.7))
  it('respecte les seuils (37,9 normal, 140/90 élevée, 94 normal, 89 basse)', () => {
    const base = { temperature: null, systolic_bp: null, diastolic_bp: null, heart_rate: null, respiratory_rate: null, oxygen_saturation: null }
    expect(vitalFlags({ ...base, temperature: 37.9 }, true).temperature).toBeNull()
    expect(vitalFlags({ ...base, temperature: 35.2 }, true).temperature).toBe('low')
    expect(vitalFlags({ ...base, systolic_bp: 130, diastolic_bp: 90 }, true).bp).toBe('high')
    expect(vitalFlags({ ...base, systolic_bp: 89, diastolic_bp: 60 }, true).bp).toBe('low')
    expect(vitalFlags({ ...base, oxygen_saturation: 94 }, true).oxygenSaturation).toBeNull()
    expect(parseMeasure('38.')).toBeNaN()
  })
  it('signale les valeurs à surveiller chez l’adulte seulement', () => {
    const v = { temperature: 38.4, systolic_bp: 150, diastolic_bp: 95, heart_rate: 80, respiratory_rate: null, oxygen_saturation: 92 }
    expect(vitalFlags(v, true)).toMatchObject({ temperature: 'high', bp: 'high', heartRate: null, oxygenSaturation: 'low' })
    expect(vitalFlags(v, false)).toEqual({})
  })
})
