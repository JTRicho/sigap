import { Outlet, type RouteObject } from 'react-router'
import { AuthProvider } from '@/core/auth/AuthProvider'
import { RequireAuth } from '@/core/auth/RequireAuth'
import { AppShell } from '@/core/layout/AppShell'
import { APP_MODULES } from '@/core/navigation/modules'
import { adminRoutes } from '@/modules/admin/routes'
import { accountingRoutes } from '@/modules/accounting/routes'
import { assetRoutes } from '@/modules/assets/routes'
import { treasuryRoutes } from '@/modules/treasury/routes'
import { appointmentRoutes } from '@/modules/appointments/routes'
import { cashRoutes } from '@/modules/cash/routes'
import { careSheetRoutes, consultationRoutes } from '@/modules/consultations/routes'
import { documentRoutes } from '@/modules/documents/routes'
import { examRoutes } from '@/modules/exams/routes'
import { financeRoutes } from '@/modules/finance/routes'
import { emergencyRoutes } from '@/modules/emergency/routes'
import { hospitalizationRoutes } from '@/modules/hospitalization/routes'
import { ServiceNotice } from '@/modules/hr/components/ServiceNotice'
import { SignOutCheck } from '@/modules/hr/components/SignOutCheck'
import { hrRoutes } from '@/modules/hr/routes'
import { imagingRoutes } from '@/modules/imaging/routes'
import { labRoutes } from '@/modules/laboratory/routes'
import { maternityRoutes } from '@/modules/maternity/routes'
import { patientRoutes } from '@/modules/patients/routes'
import { pharmacyRoutes } from '@/modules/pharmacy/routes'
import { purchasingRoutes } from '@/modules/purchasing/routes'
import { requestRoutes } from '@/modules/requests/routes'
import { storeRoutes } from '@/modules/store/routes'
import { surgeryRoutes } from '@/modules/surgery/routes'
import { queueRoutes } from '@/modules/queue/routes'
import { vitalsRoutes } from '@/modules/vitals/routes'
import { waiverRoutes } from '@/modules/waivers/routes'
import { DashboardPage } from './DashboardPage'
import { LoginPage } from './LoginPage'
import { ModuleScreen } from './ModuleScreen'
import { NotFoundPage } from './NotFoundPage'

/** Modules qui ont déjà leurs propres routes. */
const BUILT_MODULES = new Set(['patients', 'queue', 'vitals', 'cash', 'finance', 'consultation', 'careSheet', 'documents', 'waivers', 'surgery', 'maternity', 'exams', 'lab', 'imaging', 'requests', 'pharmacy', 'store', 'storeSettings', 'purchasing', 'accounting', 'treasury', 'assets', 'hr', 'hospitalization', 'emergency', 'admin'])

/** Table des routes. Chaque module remplacera son écran provisoire par ses propres routes. */
export const routes: RouteObject[] = [
  {
    element: (
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    ),
    children: [
      { path: 'connexion', element: <LoginPage /> },
      {
        element: (
          <RequireAuth>
            <AppShell notice={<ServiceNotice />} beforeSignOut={SignOutCheck} />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          patientRoutes,
          appointmentRoutes,
          queueRoutes,
          vitalsRoutes,
          cashRoutes,
          financeRoutes,
          consultationRoutes,
          careSheetRoutes,
          waiverRoutes,
          surgeryRoutes,
          maternityRoutes,
          ...documentRoutes,
          examRoutes,
          labRoutes,
          imagingRoutes,
          pharmacyRoutes,
          storeRoutes,
          purchasingRoutes,
          requestRoutes,
          accountingRoutes,
          treasuryRoutes,
          assetRoutes,
          hrRoutes,
          hospitalizationRoutes,
          emergencyRoutes,
          adminRoutes,
          // Modules pas encore construits : écran provisoire.
          ...APP_MODULES.filter((m) => !BUILT_MODULES.has(m.key)).map((m) => ({
            path: `${m.path.slice(1)}/*`,
            element: <ModuleScreen moduleKey={m.key} />,
          })),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]
