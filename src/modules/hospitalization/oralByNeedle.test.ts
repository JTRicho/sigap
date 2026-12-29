import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useOralByNeedle } from './components/oralByNeedle'

vi.mock('@/core/auth/useAuth', () => ({ useCan: () => false }))
vi.mock('@/modules/pharmacy/hooks/usePharmacy', () => ({ useAvailability: () => ({ data: [] }) }))

it('lit la forme dans le nom du médicament, avec ou sans accents', () => {
  const { result } = renderHook(() => useOralByNeedle('f1'))
  const check = (label: string, route: string) => result.current({ type: 'MEDICATION', productId: '', label, route, dose: '' })
  expect(check('AZIBACT 500mg Comprimé pelliculé B/3', 'Intraveineuse')).toBe('comprimé')
  expect(check('PARA 500mg COMPRIME B/10', 'IV')).toBe('comprime')
  expect(check('OROFER Capsule B/30', 'Sous-cutanée')).toBe('capsule')
  expect(check('MYCOCID Comprimé vaginal', 'Cutanée')).toBeNull()
  expect(check('AZIBACT 500mg Comprimé', 'Par la bouche')).toBeNull()
  expect(check('Ceftriaxone 1g Poudre injectable', 'IV')).toBeNull()
})
