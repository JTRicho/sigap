import type { ReactNode } from 'react'
import { RequirePermission } from '@/core/auth/RequirePermission'

/** Pages réservées à qui voit le stock. */
export function StockOnly({ children }: { children: ReactNode }) {
  return <RequirePermission anyOf={['pharmacy.view']} what="le stock de la pharmacie">{children}</RequirePermission>
}

/** Pages des demandes des services : qui demande, qui sert, qui suit la pharmacie. */
export function RequestsOnly({ children }: { children: ReactNode }) {
  return (
    <RequirePermission anyOf={['pharmacy.view', 'pharmacy.request', 'pharmacy.dispense']} what="les demandes à la pharmacie">
      {children}
    </RequirePermission>
  )
}

/** Inventaires : qui les fait et qui les valide. */
export function InventoriesOnly({ children }: { children: ReactNode }) {
  return (
    <RequirePermission anyOf={['pharmacy.inventory', 'pharmacy.inventory_approve']} what="les inventaires de la pharmacie">
      {children}
    </RequirePermission>
  )
}
