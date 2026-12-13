import { describe, expect, it } from 'vitest'
import { ageInYears, birthDateFromAge, formatAge, formatDate, formatTimestampDate, todayIso } from './dates'

describe('dates', () => {
  it('formate une date à la française', () => {
    expect(formatDate('1990-04-12')).toBe('12/04/1990')
    expect(formatDate(null)).toBe('')
  })

  it('calcule l’âge en années révolues', () => {
    expect(ageInYears('1990-04-12', '2026-04-11')).toBe(35)
    expect(ageInYears('1990-04-12', '2026-04-12')).toBe(36)
  })

  it('affiche l’âge en mois pour un nourrisson et signale une date estimée', () => {
    expect(formatAge('2026-05-20', false, '2026-12-13')).toBe('6 mois')
    expect(formatAge('2026-12-01', false, '2026-12-13')).toBe('moins d’un mois')
    expect(formatAge('1990-01-01', true, '2026-12-13')).toBe('env. 36 ans')
    expect(formatAge('2025-12-13', false, '2026-12-13')).toBe('1 an')
  })

  it('déduit une date de naissance estimée d’un âge', () => {
    expect(birthDateFromAge(40, '2026-12-13')).toBe('1986-01-01')
  })

  it('donne la date du jour au Bénin', () => {
    // 23 h 30 UTC le 31/12 = 0 h 30 le 01/01 à Porto-Novo (UTC+1).
    expect(todayIso(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
  })
})

describe('formatTimestampDate', () => {
  it('lit la date à l’heure du Bénin (UTC+1)', () => {
    expect(formatTimestampDate('2026-12-13T23:30:00Z')).toBe('14/12/2026')
    expect(formatTimestampDate('2026-12-13T10:00:00Z')).toBe('13/12/2026')
    expect(formatTimestampDate(null)).toBe('')
  })
})
