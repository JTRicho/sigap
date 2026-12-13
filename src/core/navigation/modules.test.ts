import { describe, expect, it } from 'vitest'
import { moduleForPath, visibleModules } from './modules'

const keys = (perms: string[]) => visibleModules(perms).map((m) => m.key)

describe('visibleModules', () => {
  it("n'affiche rien sans permission", () => {
    expect(keys([])).toEqual([])
  })

  it('montre au caissier patients, file et caisse, mais pas les finances', () => {
    const caissier = [
      'patient.view', 'queue.view', 'queue.call', 'billing.view', 'billing.create',
      'payment.view', 'payment.create', 'cash.open_session', 'cash.close_session',
    ]
    expect(keys(caissier)).toEqual(['patients', 'queue', 'cash'])
  })

  it('montre au directeur financier les finances, sans la caisse', () => {
    const finances = [
      'patient.view', 'billing.view', 'billing.validate', 'billing.cancel',
      'payment.view', 'payment.cancel', 'cash.validate_session', 'report.view',
    ]
    expect(keys(finances)).toEqual(['patients', 'finance', 'report'])
  })

  it("montre à l'administrateur l'administration et les rapports seulement", () => {
    expect(keys(['admin.manage_settings', 'admin.manage_users', 'audit.view', 'report.view'])).toEqual([
      'report',
      'admin',
    ])
  })

  it("garde l'ordre du menu quel que soit l'ordre des permissions", () => {
    expect(keys(['maternity.view', 'patient.view', 'surgery.view'])).toEqual(['patients', 'surgery', 'maternity'])
  })
})

describe('moduleForPath', () => {
  it('trouve le module d’une adresse et de ses sous-pages', () => {
    expect(moduleForPath('/bloc')?.key).toBe('surgery')
    expect(moduleForPath('/bloc/planning')?.key).toBe('surgery')
    expect(moduleForPath('/blocage')).toBeUndefined()
  })
})
