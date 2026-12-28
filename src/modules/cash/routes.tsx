import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { CareSuppliesBillPage } from './pages/CareSuppliesBillPage'
import { AdvanceReceiptPage } from './pages/AdvanceReceiptPage'
import { CashHomePage } from './pages/CashHomePage'
import { InvoiceDuePage } from './pages/InvoiceDuePage'
import { InvoiceNewPage } from './pages/InvoiceNewPage'
import { InvoiceTogetherPage } from './pages/InvoiceTogetherPage'
import { PayoutReceiptPage } from './pages/PayoutReceiptPage'
import { ReceiptPage } from './pages/ReceiptPage'

/** Routes du module Caisse (sous /caisse). */
export const cashRoutes: RouteObject = {
  path: 'caisse',
  children: [
    {
      element: (
        <RequirePermission anyOf={['payment.create', 'cash.open_session']} what="la caisse">
          <Outlet />
        </RequirePermission>
      ),
      children: [
        { index: true, element: <CashHomePage /> },
        {
          path: 'facturer',
          element: (
            <RequirePermission anyOf={['billing.create']} what="la facturation">
              <InvoiceNewPage />
            </RequirePermission>
          ),
        },
        // Plusieurs prestations cochées, sur une seule facture.
        {
          path: 'facturer-ensemble',
          element: (
            <RequirePermission anyOf={['billing.create']} what="la facturation">
              <InvoiceTogetherPage />
            </RequirePermission>
          ),
        },
        // Articles de soins d'une demande à la pharmacie (registre n°102).
        {
          path: 'articles/:requestId',
          element: (
            <RequirePermission anyOf={['billing.create']} what="la facturation">
              <CareSuppliesBillPage />
            </RequirePermission>
          ),
        },
        // Bon signé par un fournisseur payé en espèces.
        { path: 'sorties/:sessionId/:paymentId', element: <PayoutReceiptPage /> },
        // Facture à payer : dispense en attente, reste à payer.
        {
          path: 'factures/:invoiceId',
          element: (
            <RequirePermission anyOf={['billing.view']} what="les factures">
              <InvoiceDuePage />
            </RequirePermission>
          ),
        },
      ],
    },
    {
      path: 'avances/:paymentId',
      element: (
        <RequirePermission anyOf={['payment.view']} what="les reçus d’avance">
          <AdvanceReceiptPage />
        </RequirePermission>
      ),
    },
    // La facture se consulte (et se réimprime) avec le droit de voir les factures.
    {
      path: 'recu/:invoiceId',
      element: (
        <RequirePermission anyOf={['billing.view']} what="les factures">
          <ReceiptPage />
        </RequirePermission>
      ),
    },
  ],
}
