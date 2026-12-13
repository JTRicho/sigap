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
  it('signale les valeurs à surveiller chez l’adulte seulement', () => {
    const v = { temperature: 38.4, systolic_bp: 150, diastolic_bp: 95, heart_rate: 80, respiratory_rate: null, oxygen_saturation: 92 }
    expect(vitalFlags(v, true)).toMatchObject({ temperature: 'high', bp: 'high', heartRate: null, oxygenSaturation: 'low' })
    expect(vitalFlags(v, false)).toEqual({})
  })
})
