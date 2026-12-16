import { normalizeRoleName } from '@/lib/role-names'

const HR_PERMISSIONS = [
  'hr.view',
  'hr.full_access',
  'hr_full',
  'hr.read',
  'hr.create',
  'hr.edit',
]

type AccessSession = {
  user?: {
    roles?: string[] | null
    permissions?: string[] | null
  } | null
} | null | undefined

/** True when this person is HR or an administrator, including the HR role itself. */
export function hasHrModuleAccess(session: AccessSession): boolean {
  const roles = session?.user?.roles || []
  if (roles.some((role) => {
    const normalized = normalizeRoleName(String(role))
    return normalized === 'HR' || normalized === 'SYSTEM_ADMINISTRATOR'
  })) {
    return true
  }

  const permissions = session?.user?.permissions || []
  return HR_PERMISSIONS.some((permission) => permissions.includes(permission))
}
