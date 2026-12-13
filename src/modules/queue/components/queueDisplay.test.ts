import { describe, expect, it } from 'vitest'
import { formatWait } from './queueDisplay'

describe('formatWait', () => {
  const now = new Date('2026-12-13T10:00:00Z').getTime()
  it('affiche les minutes puis les heures', () => {
    expect(formatWait('2026-12-13T09:59:40Z', now)).toBe('à l’instant')
    expect(formatWait('2026-12-13T09:48:00Z', now)).toBe('12 min')
    expect(formatWait('2026-12-13T08:55:00Z', now)).toBe('1 h 05')
    expect(formatWait(null, now)).toBe('')
  })
})
