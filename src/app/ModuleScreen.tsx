import { RequirePermission } from '@/core/auth/RequirePermission'
import { APP_MODULES } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'

/** Écran provisoire d'un module pas encore construit. */
export function ModuleScreen({ moduleKey }: { moduleKey: string }) {
  const module = APP_MODULES.find((m) => m.key === moduleKey)
  if (!module) return null

  return (
    <RequirePermission anyOf={module.anyOf} what={`l'espace « ${module.label} »`}>
      <ModulePage color={module.color} title={module.label} icon={module.icon}>
        <p className="text-slate-700">{module.description}</p>
        <div className="mt-8 flex flex-col items-center gap-3 rounded-md border border-dashed border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] px-6 py-12 text-center">
          <Icon name={module.icon} className="size-12 text-(--mod)" />
          <p className="font-semibold text-(--mod)">Cet écran arrive dans une prochaine étape.</p>
        </div>
      </ModulePage>
    </RequirePermission>
  )
}
