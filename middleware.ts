import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'

// Define protected routes and their required roles
const PROTECTED_ROUTES: Record<string, string[]> = {
  '/admin': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/admin/users': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/admin/roles': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/admin/database': ['SUPER_ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/admin/settings': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/admin/audit': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/hr/employees/manage': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/hr/performance': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/hr/training': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/hr/analytics': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/programs/new': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'PROJECT_MANAGER', 'ADVANCE_USER_1', 'ADVANCE_USER_2'],
  '/inventory': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'PROJECT_MANAGER', 'BASIC_USER_2', 'ADVANCE_USER_1', 'ADVANCE_USER_2', 'HR'],
  '/call-centre/analytics': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'CALL_CENTRE_AGENT', 'BASIC_USER_1', 'ADVANCE_USER_1', 'ADVANCE_USER_2', 'HR'],
  '/settings': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'PROJECT_MANAGER']
}

// API routes that require specific roles
const PROTECTED_API_ROUTES: Record<string, string[]> = {
  '/api/admin': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR'],
  '/api/hr/employees/manage': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/api/hr/performance': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'HR_MANAGER', 'HR'],
  '/api/programs/projects': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'PROJECT_MANAGER', 'BASIC_USER_2', 'ADVANCE_USER_1', 'ADVANCE_USER_2', 'HR'],
  '/api/inventory': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'PROJECT_MANAGER', 'BASIC_USER_2', 'ADVANCE_USER_1', 'ADVANCE_USER_2', 'HR'],
  '/api/call-centre/analytics': ['SUPER_ADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'SUPERUSER', 'CALL_CENTRE_AGENT', 'BASIC_USER_1', 'ADVANCE_USER_1', 'ADVANCE_USER_2', 'HR']
}

// Role hierarchy for access control
const ROLE_HIERARCHY: Record<string, number> = {
  SUPER_ADMIN: 7,
  SUPERUSER: 7,
  SYSTEM_ADMINISTRATOR: 7, // Same level as SUPER_ADMIN
  ADMIN: 6,
  HR_MANAGER: 5,
  HR: 5,
  PROJECT_MANAGER: 4,
  CALL_CENTRE_AGENT: 3,
  EMPLOYEE: 2,
  USER: 1
}

export async function middleware(request: NextRequest) {
  const token = await getToken({ 
    req: request, 
    secret: process.env.NEXTAUTH_SECRET 
  })

  const { pathname } = request.nextUrl

  if (pathname.startsWith('/api/cron')) {
    const secret = process.env.CRON_SECRET
    const authorization = request.headers.get('authorization')
    const bearerOk = Boolean(secret) && authorization === `Bearer ${secret}`
    const vercelCron = request.headers.get('x-vercel-cron') === '1'
    if (bearerOk || vercelCron) return NextResponse.next()
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Allow public routes
  if (
    pathname.startsWith('/auth') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/' ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/public')
  ) {
    return NextResponse.next()
  }

  // Redirect unauthenticated users
  if (!token) {
    const url = new URL('/auth/signin', request.url)
    url.searchParams.set('callbackUrl', request.url)
    return NextResponse.redirect(url)
  }

  const userRoles = (token.roles as string[]) || []
  const primaryRole = userRoles[0] || 'USER'
  const userHierarchy = ROLE_HIERARCHY[primaryRole] || 0

  // Normalize roles to uppercase for comparison
  const normalizedRoles = userRoles.map(r => r.toUpperCase())
  
  // Check if user has admin role for admin access
  const isAdmin = normalizedRoles.includes('ADMIN') ||
                  normalizedRoles.includes('SUPERUSER') ||
                  normalizedRoles.includes('SYSTEM_ADMINISTRATOR') ||
                  primaryRole === 'SUPER_ADMIN' ||
                  primaryRole === 'SUPERUSER' ||
                  primaryRole === 'ADMIN' ||
                  primaryRole === 'SYSTEM_ADMINISTRATOR'

  // Check API route protection
  for (const [route, requiredRoles] of Object.entries(PROTECTED_API_ROUTES)) {
    if (pathname.startsWith(route)) {
      const hasAccess = requiredRoles.some(role => {
        const roleUpper = role.toUpperCase()
        const requiredHierarchy = ROLE_HIERARCHY[roleUpper]
        return normalizedRoles.includes(roleUpper) ||
               (requiredHierarchy !== undefined && userHierarchy >= requiredHierarchy) ||
               (isAdmin && ['ADMIN', 'SUPER_ADMIN', 'SUPERUSER', 'SYSTEM_ADMINISTRATOR'].includes(roleUpper))
      })

      if (!hasAccess) {
        return NextResponse.json(
          { error: 'Insufficient permissions', requiredRoles },
          { status: 403 }
        )
      }
      break
    }
  }

  // Check page route protection
  for (const [route, requiredRoles] of Object.entries(PROTECTED_ROUTES)) {
    if (pathname === route || pathname.startsWith(route + '/')) {
      const hasAccess = requiredRoles.some(role => {
        const roleUpper = role.toUpperCase()
        const requiredHierarchy = ROLE_HIERARCHY[roleUpper]
        return normalizedRoles.includes(roleUpper) ||
               (requiredHierarchy !== undefined && userHierarchy >= requiredHierarchy) ||
               (isAdmin && ['ADMIN', 'SUPER_ADMIN', 'SUPERUSER', 'SYSTEM_ADMINISTRATOR'].includes(roleUpper))
      })

      if (!hasAccess) {
        const url = new URL('/unauthorized', request.url)
        url.searchParams.set('required', requiredRoles.join(','))
        url.searchParams.set('current', primaryRole)
        return NextResponse.redirect(url)
      }
      break
    }
  }

  // Add role information to response headers for debugging
  const response = NextResponse.next()
  response.headers.set('X-User-Role', primaryRole)
  response.headers.set('X-User-Roles', userRoles.join(','))
  response.headers.set('X-User-Hierarchy', userHierarchy.toString())

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/auth (NextAuth API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public (public files)
     */
    '/((?!api/auth|_next/static|_next/image|favicon.ico|public).*)',
  ],
}
