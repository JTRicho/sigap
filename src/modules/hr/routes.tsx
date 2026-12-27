import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AdvancesPage } from './pages/AdvancesPage'
import { AlertsPage } from './pages/AlertsPage'
import { AttendancePage } from './pages/AttendancePage'
import { ClockPage } from './pages/ClockPage'
import { DirectoryPage } from './pages/DirectoryPage'
import { EmployeePage } from './pages/EmployeePage'
import { HirePage } from './pages/HirePage'
import { HrIndexPage } from './pages/HrIndexPage'
import { LeavePage } from './pages/LeavePage'
import { OvertimePage } from './pages/OvertimePage'
import { OwnPage } from './pages/OwnPage'
import { PayrollPage } from './pages/PayrollPage'
import { PayrollRatesPage } from './pages/PayrollRatesPage'
import { PayrollRunPage } from './pages/PayrollRunPage'
import { PayslipPage } from './pages/PayslipPage'
import { PlanningPage } from './pages/PlanningPage'
import { ProposalsPage } from './pages/ProposalsPage'
import { ProviderSessionsPage } from './pages/ProviderSessionsPage'
import { ProvidersPage } from './pages/ProvidersPage'
import { SettingsPage } from './pages/SettingsPage'
import { StaffPage } from './pages/StaffPage'
import { StaffPaymentsPage } from './pages/StaffPaymentsPage'
import { StatementsPage } from './pages/StatementsPage'

const RECORDS = 'les dossiers du personnel'

/** Routes du module Personnel (sous /personnel). */
export const hrRoutes: RouteObject = {
  path: 'personnel',
  element: <RequirePermission anyOf={['hr.self']} what="le personnel"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <HrIndexPage /> },
    { path: 'annuaire', element: <DirectoryPage /> },
    { path: 'mon-dossier', element: <OwnPage /> },
    { path: 'planning', element: <PlanningPage /> },
    { path: 'pointage', element: <ClockPage /> },
    // Ouvert à tout le personnel : la base refuse à qui ne dirige personne.
    { path: 'presences', element: <AttendancePage /> },
    { path: 'heures-sup', element: <OvertimePage /> },
    { path: 'conges', element: <LeavePage /> },
    { path: 'dossiers', element: <RequirePermission anyOf={['hr.view', 'hr.view_salary']} what={RECORDS}><StaffPage /></RequirePermission> },
    { path: 'dossiers/nouveau', element: <RequirePermission anyOf={['hr.manage']} what="la création des dossiers"><HirePage /></RequirePermission> },
    { path: 'dossiers/:employeeId', element: <RequirePermission anyOf={['hr.view', 'hr.view_salary']} what={RECORDS}><EmployeePage /></RequirePermission> },
    { path: 'contrats', element: <RequirePermission anyOf={['hr.view_salary']} what="les contrats"><ProposalsPage /></RequirePermission> },
    // Son propre bulletin s'ouvre sans autre droit : la base ne donne que celui-là.
    { path: 'bulletins/:payslipId', element: <PayslipPage /> },
    { path: 'paie', element: <RequirePermission anyOf={['hr.view_salary']} what="la paie"><PayrollPage /></RequirePermission> },
    { path: 'paie/taux', element: <RequirePermission anyOf={['hr.view_salary']} what="la paie"><PayrollRatesPage /></RequirePermission> },
    { path: 'paie/:runId', element: <RequirePermission anyOf={['hr.view_salary']} what="la paie"><PayrollRunPage /></RequirePermission> },
    { path: 'avances', element: <AdvancesPage /> },
    { path: 'paiements', element: <RequirePermission anyOf={['hr.view_salary', 'hr.pay_salaries']} what="les paiements du personnel"><StaffPaymentsPage /></RequirePermission> },
    { path: 'prestataires', element: <RequirePermission anyOf={['hr.view_salary', 'hr.pay_salaries']} what="les vacations des prestataires"><ProvidersPage /></RequirePermission> },
    { path: 'prestataires/:employeeId/:month', element: <RequirePermission anyOf={['hr.view_salary', 'hr.pay_salaries']} what="les vacations des prestataires"><ProviderSessionsPage /></RequirePermission> },
    { path: 'etats', element: <RequirePermission anyOf={['hr.view_salary', 'hr.pay_salaries']} what="les états de la CNSS et des impôts"><StatementsPage /></RequirePermission> },
    { path: 'alertes', element: <RequirePermission anyOf={['hr.view']} what={RECORDS}><AlertsPage /></RequirePermission> },
    { path: 'reglages', element: <RequirePermission anyOf={['hr.view']} what="les réglages du personnel"><SettingsPage /></RequirePermission> },
  ],
}
