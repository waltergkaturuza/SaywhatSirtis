import { hasHrModuleAccess } from '@/lib/hr-access'
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { randomUUID } from 'crypto'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions)
    
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id: employeeId } = await params

    const userRoles = session.user?.roles || []
    const perms = session.user?.permissions || []
    const hasPermission =
      userRoles.includes('HR') ||
      userRoles.includes('SUPERUSER') ||
      userRoles.includes('SYSTEM_ADMINISTRATOR') ||
      userRoles.includes('admin') ||
      userRoles.includes('hr_manager') ||
      userRoles.includes('hr_staff') ||
      perms.includes('hr.view') ||
      perms.includes('hr.full_access') ||
      perms.includes('hr_full') ||
      perms.includes('hr.edit')

    if (!hasPermission && !hasHrModuleAccess(session)) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    const body = await request.json()

    // Validate employee exists
    const existingEmployee = await prisma.employees.findUnique({
      where: { id: employeeId }
    })

    if (!existingEmployee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    // Update employee status to ARCHIVED and revoke access
    const updatedEmployee = await prisma.employees.update({
      where: { id: employeeId },
      data: {
        status: 'ARCHIVED',
        archived_at: new Date(),
        archive_reason: body.reason || 'Other',
        access_revoked: true,
        updatedAt: new Date()
      },
      include: {
        departments: {
          select: {
            name: true
          }
        }
      }
    })

    if (existingEmployee.userId) {
      await prisma.users.update({
        where: { id: existingEmployee.userId },
        data: { isActive: false, updatedAt: new Date() },
      }).catch((error) => {
        console.error('Failed to disable login for archived employee:', error)
      })
    }

    // Create audit log entry for archiving
    try {
      // Find the user ID from the database using session email
      const sessionUser = await prisma.users.findFirst({
        where: { email: session.user.email },
        select: { id: true }
      })

      await prisma.audit_logs.create({
        data: {
          id: randomUUID(),
          action: 'ARCHIVE_EMPLOYEE',
          resource: 'Employee',
          resourceId: employeeId,
          userId: sessionUser?.id || null, // Use actual user ID from database or null
          details: {
            employeeName: `${existingEmployee.firstName} ${existingEmployee.lastName}`,
            previousStatus: existingEmployee.status,
            newStatus: 'ARCHIVED',
            reason: body.reason || 'Employee archived via HR dashboard',
            archivedBy: session.user.email
          },
          timestamp: new Date()
        }
      })
    } catch (auditError) {
      // Log audit error but don't fail the archive operation
      console.error('Failed to create audit log:', auditError)
    }

    return NextResponse.json({
      success: true,
      message: 'Employee archived successfully',
      employee: updatedEmployee
    })

  } catch (error) {
    console.error('Error archiving employee:', error)
    return NextResponse.json(
      { error: 'Failed to archive employee' },
      { status: 500 }
    )
  }
}
