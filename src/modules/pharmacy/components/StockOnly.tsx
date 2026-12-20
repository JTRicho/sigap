import type { ReactNode } from 'react'
import { RequirePermission } from '@/core/auth/RequirePermission'

/** Pages réservées à qui voit le stock. */
export function StockOnly({ children }: { children: ReactNode }) {
  return <RequirePermission anyOf={['pharmacy.view']} what="le stock de la pharmacie">{children}</RequirePermission>
}
