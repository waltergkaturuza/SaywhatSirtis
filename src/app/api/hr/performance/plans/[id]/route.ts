import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canViewAllPerformance, parsePlanDate } from '@/lib/hr/performance-access'

// GET a single performance plan by ID
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id: planId } = await params

    console.log('Fetching plan with ID:', planId)

    // Fetch the plan with all related data
    const plan = await prisma.performance_plans.findUnique({
      where: { id: planId },
      include: {
        employees: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            position: true,
            department: true,
            supervisor_id: true,
            reviewer_id: true,
            job_descriptions: {
              select: {
                id: true,
                jobTitle: true,
                keyResponsibilities: true,
              }
            }
          }
        },
        performance_responsibilities: {
          include: {
            performance_activities: true
          },
          orderBy: {
            createdAt: 'asc'
          }
        }
      }
    })

    if (!plan) {
      console.log('Plan not found:', planId)
      return NextResponse.json({ error: 'Performance plan not found' }, { status: 404 })
    }

    console.log('Found plan:', plan.id, 'for employee:', plan.employeeId)

    // Check permissions: employee can view their own, supervisor/reviewer/HR can view
    // Note: supervisorId and reviewerId are user IDs, not employee IDs
    const employeeRecord = await prisma.employees.findFirst({
      where: { email: session.user.email },
      select: { id: true }
    })

    const isOwnPlan = plan.employeeId === employeeRecord?.id
    const isHR = canViewAllPerformance(
      { roles: (session.user as { roles?: string[] }).roles },
      {
        user: {
          roles: (session.user as { roles?: string[] }).roles,
          permissions: (session.user as { permissions?: string[] }).permissions
        }
      }
    )
    const isSupervisor = plan.supervisorId === session.user.id || plan.supervisorId === employeeRecord?.id
    const isReviewer = plan.reviewerId === session.user.id || plan.reviewerId === employeeRecord?.id

    if (!isOwnPlan && !isHR && !isSupervisor && !isReviewer) {
      console.log('Permission denied for user:', session.user.email, 'user.id:', session.user.id)
      console.log('Plan supervisorId:', plan.supervisorId, 'Plan reviewerId:', plan.reviewerId)
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    // Parse JSON fields
    const parsedPlan = {
      id: plan.id,
      employeeId: plan.employeeId,
      employeeName: `${plan.employees.firstName} ${plan.employees.lastName}`,
      employeeEmail: plan.employees.email,
      position: plan.employees.position,
      department: typeof plan.employees.department === 'object' && plan.employees.department !== null
        ? (plan.employees.department as any)?.name ?? ''
        : (plan.employees.department ?? ''),
      supervisorId: plan.supervisorId,
      reviewerId: plan.reviewerId,
      status: plan.status,
      planType: (() => {
        const raw = String(plan.planPeriod || '').toLowerCase()
        if (raw === 'annual' || raw === 'quarterly' || raw === 'project' || raw === 'probation') return raw
        if (raw.includes('quarter')) return 'quarterly'
        if (raw.includes('project')) return 'project'
        if (raw.includes('probation')) return 'probation'
        return 'annual'
      })(),
      planTitle: plan.planTitle || `Performance Plan - ${plan.employees.firstName} ${plan.employees.lastName}`,
      planYear: plan.planYear?.toString() || new Date().getFullYear().toString(),
      startDate: plan.startDate?.toISOString().split('T')[0] || '',
      endDate: plan.endDate?.toISOString().split('T')[0] || '',
      reviewPeriod: {
        startDate: plan.startDate?.toISOString().split('T')[0] || '',
        endDate: plan.endDate?.toISOString().split('T')[0] || '',
      },
      jobDescription: plan.employees.job_descriptions ? {
        jobTitle: plan.employees.job_descriptions.jobTitle,
        keyResponsibilities: plan.employees.job_descriptions.keyResponsibilities,
      } : null,
      // Parse deliverables JSON - this stores the FULL form structure (successIndicators, etc.)
      deliverables: (() => {
        if (!plan.deliverables) return [];
        if (typeof plan.deliverables === 'string') {
          try {
            const parsed = JSON.parse(plan.deliverables);
            return Array.isArray(parsed) ? parsed : (typeof parsed === 'object' ? Object.values(parsed) : []);
          } catch {
            return [];
          }
        }
        return Array.isArray(plan.deliverables) ? plan.deliverables : (typeof plan.deliverables === 'object' ? Object.values(plan.deliverables) : []);
      })(),
      performance_responsibilities: plan.performance_responsibilities || [],
      // keyResponsibilities: PREFER deliverables JSON (has full structure with successIndicators)
      // Merge with performance_responsibilities when deliverables is empty/incomplete
      keyResponsibilities: (() => {
        const deliverablesArr = (() => {
          if (!plan.deliverables) return [];
          if (typeof plan.deliverables === 'string') {
            try {
              const p = JSON.parse(plan.deliverables);
              return Array.isArray(p) ? p : (typeof p === 'object' ? Object.values(p) : []);
            } catch { return []; }
          }
          return Array.isArray(plan.deliverables) ? plan.deliverables : (typeof plan.deliverables === 'object' ? Object.values(plan.deliverables) : []);
        })();
        
        // Prefer deliverables when it has full structure (successIndicators, etc.)
        if (deliverablesArr.length > 0) {
          return deliverablesArr.map((item: any, idx: number) => ({
            id: item.id || `resp-${idx}`,
            description: item.description || item.title || '',
            tasks: item.tasks ?? item.description ?? '',
            weight: item.weight ?? 0,
            targetDate: item.targetDate || item.dueDate || '',
            status: item.status || 'not-started',
            progress: item.progress ?? 0,
            successIndicators: Array.isArray(item.successIndicators) ? item.successIndicators.map((si: any, i: number) => ({
              id: si.id || `si-${i}`,
              indicator: si.indicator ?? si.title ?? '',
              target: si.target ?? '',
              measurement: si.measurement ?? ''
            })) : [],
            comments: item.comments ?? ''
          }));
        }
        
        // Fallback: build from performance_responsibilities + performance_activities
        if (plan.performance_responsibilities && plan.performance_responsibilities.length > 0) {
          return plan.performance_responsibilities.map((resp: any, idx: number) => {
            const activities = resp.performance_activities || [];
            return {
              id: resp.id,
              description: resp.description || resp.title || '',
              tasks: resp.description || '',
              weight: resp.weight || 0,
              targetDate: '',
              status: 'not-started',
              progress: 0,
              successIndicators: activities.map((a: any, i: number) => ({
                id: a.id || `si-${i}`,
                indicator: a.title || a.description || '',
                target: '',
                measurement: ''
              })),
              comments: ''
            };
          });
        }
        return [];
      })(),
      valueGoals: (() => {
        if (!plan.valueGoals) return [];
        if (typeof plan.valueGoals === 'string') {
          try {
            return JSON.parse(plan.valueGoals);
          } catch {
            return [];
          }
        }
        return Array.isArray(plan.valueGoals) ? plan.valueGoals : (typeof plan.valueGoals === 'object' ? plan.valueGoals : []);
      })(),
      competencies: (() => {
        if (!plan.competencies) return [];
        if (typeof plan.competencies === 'string') {
          try {
            return JSON.parse(plan.competencies);
          } catch {
            return [];
          }
        }
        return Array.isArray(plan.competencies) ? plan.competencies : (typeof plan.competencies === 'object' ? plan.competencies : []);
      })(),
      developmentNeeds: (() => {
        if (!plan.developmentNeeds) return [];
        if (typeof plan.developmentNeeds === 'string') {
          try {
            return JSON.parse(plan.developmentNeeds);
          } catch {
            return [];
          }
        }
        return Array.isArray(plan.developmentNeeds) ? plan.developmentNeeds : (typeof plan.developmentNeeds === 'object' ? plan.developmentNeeds : []);
      })(),
      comments: (() => {
        if (!plan.comments) return { employeeComments: '', supervisorComments: '', reviewerComments: '', supervisor: [], reviewer: [] };
        
        let parsed: any;
        if (typeof plan.comments === 'string') {
          try {
            parsed = JSON.parse(plan.comments);
          } catch {
            return { employeeComments: '', supervisorComments: '', reviewerComments: '', supervisor: [], reviewer: [] };
          }
        } else {
          parsed = plan.comments;
        }
        
        // Handle both structures: workflow comments (arrays) and form comments (strings)
        const comments: any = {
          employeeComments: parsed.employeeComments || '',
          supervisorComments: parsed.supervisorComments || '',
          reviewerComments: parsed.reviewerComments || '',
          supervisor: Array.isArray(parsed.supervisor) ? parsed.supervisor : [],
          reviewer: Array.isArray(parsed.reviewer) ? parsed.reviewer : [],
          coreValuesAcknowledgment: parsed.coreValuesAcknowledgment || {},
          allCoreValuesAcknowledged: Boolean(parsed.allCoreValuesAcknowledged),
          careerAspirationsShortTerm: typeof parsed.careerAspirationsShortTerm === 'string' ? parsed.careerAspirationsShortTerm : '',
          careerAspirationsLongTerm: typeof parsed.careerAspirationsLongTerm === 'string' ? parsed.careerAspirationsLongTerm : '',
          trainingNeeds: typeof parsed.trainingNeeds === 'string' ? parsed.trainingNeeds : '',
          trainingPriority: typeof parsed.trainingPriority === 'string' ? parsed.trainingPriority : 'medium',
          developmentActionPlan: typeof parsed.developmentActionPlan === 'string' ? parsed.developmentActionPlan : '',
          developmentActionPlanTargetDate: typeof parsed.developmentActionPlanTargetDate === 'string' ? parsed.developmentActionPlanTargetDate : '',
          developmentSupportNeeded: typeof parsed.developmentSupportNeeded === 'string' ? parsed.developmentSupportNeeded : ''
        };
        
        // If we have workflow comments (arrays), extract the latest comment text for display
        if (comments.supervisor.length > 0) {
          const latestSupervisorComment = comments.supervisor[comments.supervisor.length - 1];
          if (latestSupervisorComment?.comment && !comments.supervisorComments) {
            comments.supervisorComments = latestSupervisorComment.comment;
          }
        }
        if (comments.reviewer.length > 0) {
          const latestReviewerComment = comments.reviewer[comments.reviewer.length - 1];
          if (latestReviewerComment?.comment && !comments.reviewerComments) {
            comments.reviewerComments = latestReviewerComment.comment;
          }
        }
        
        return comments;
      })(),
      supervisorApproval: plan.supervisorApproval || 'pending',
      reviewerApproval: plan.reviewerApproval || 'pending',
      supervisorApprovedAt: plan.supervisorApprovedAt,
      reviewerApprovedAt: plan.reviewerApprovedAt,
      submittedAt: plan.submittedAt,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    }

    console.log('Returning parsed plan with', parsedPlan.deliverables?.length || 0, 'deliverables')

    let reviewerName = ''
    if (plan.reviewerId) {
      const reviewerUser = await prisma.users.findUnique({
        where: { id: plan.reviewerId },
        select: { firstName: true, lastName: true, email: true }
      }).catch(() => null)
      reviewerName = reviewerUser
        ? `${reviewerUser.firstName || ''} ${reviewerUser.lastName || ''}`.trim() || reviewerUser.email || ''
        : ''
      if (!reviewerName) {
        const reviewerEmployee = await prisma.employees.findFirst({
          where: { OR: [{ id: plan.reviewerId }, { userId: plan.reviewerId }] },
          select: { firstName: true, lastName: true, email: true }
        }).catch(() => null)
        reviewerName = reviewerEmployee
          ? `${reviewerEmployee.firstName || ''} ${reviewerEmployee.lastName || ''}`.trim() || reviewerEmployee.email || ''
          : ''
      }
    }

    return NextResponse.json({ ...parsedPlan, reviewerName })

  } catch (error) {
    console.error('Error fetching performance plan:', error)
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

// PUT - Update an existing performance plan
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id: planId } = await params
    const body = await request.json()

    console.log('Updating plan:', planId)

    // Fetch existing plan
    const existingPlan = await prisma.performance_plans.findUnique({
      where: { id: planId }
    })

    if (!existingPlan) {
      return NextResponse.json({ error: 'Performance plan not found' }, { status: 404 })
    }

    // Check permissions
    const employeeRecord = await prisma.employees.findFirst({
      where: { email: session.user.email },
      select: { id: true }
    })

    const isOwnPlan = existingPlan.employeeId === employeeRecord?.id
    const isHR = canViewAllPerformance(
      { roles: (session.user as { roles?: string[] }).roles },
      {
        user: {
          roles: (session.user as { roles?: string[] }).roles,
          permissions: (session.user as { permissions?: string[] }).permissions
        }
      }
    )
    const isSupervisor = existingPlan.supervisorId === session.user.id || existingPlan.supervisorId === employeeRecord?.id
    const isReviewer = existingPlan.reviewerId === session.user.id || existingPlan.reviewerId === employeeRecord?.id

    if (!isOwnPlan && !isHR && !isSupervisor && !isReviewer) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    if (existingPlan.status !== 'draft' && !isHR) {
      return NextResponse.json(
        { error: 'This plan has been submitted and is locked. An administrator can open it for editing.' },
        { status: 403 }
      )
    }

    // Prepare update data with ALL fields from body (formData)
    const updateData: any = {
      updatedAt: new Date()
    }

    // Update basic fields
    if (body.planTitle !== undefined) {
      updateData.planTitle = body.planTitle
    }
    if (body.planYear !== undefined) {
      updateData.planYear = parseInt(body.planYear.toString())
    }
    if (body.planType !== undefined) {
      updateData.planPeriod = body.planPeriod || `Annual ${body.planYear || existingPlan.planYear}`
    }
    
    // Handle planPeriod - it might come as an object with startDate/endDate or as a string
    let planPeriod: string | undefined;
    if (body.planPeriod) {
      if (typeof body.planPeriod === 'string') {
        planPeriod = body.planPeriod;
      } else if (typeof body.planPeriod === 'object') {
        const startDate = body.planPeriod.startDate || body.startDate || '';
        const endDate = body.planPeriod.endDate || body.endDate || '';
        if (startDate && endDate) {
          planPeriod = `${startDate} - ${endDate}`;
        }
      }
      if (planPeriod) {
        updateData.planPeriod = planPeriod;
      }
    }
    
    // Update date fields
    if (body.startDate || body.reviewPeriod?.startDate || body.planPeriod?.startDate) {
      const startDate = body.startDate || body.reviewPeriod?.startDate || body.planPeriod?.startDate;
      const parsedStart = parsePlanDate(startDate)
      if (parsedStart) updateData.startDate = parsedStart
    }
    if (body.endDate || body.reviewPeriod?.endDate || body.planPeriod?.endDate) {
      const endDate = body.endDate || body.reviewPeriod?.endDate || body.planPeriod?.endDate;
      const parsedEnd = parsePlanDate(endDate)
      if (parsedEnd) updateData.endDate = parsedEnd
    }

    // Update status
    if (body.status !== undefined) {
      updateData.status = body.status
      // Set submittedAt if status is submitted
      if (body.status === 'submitted' && !existingPlan.submittedAt) {
        updateData.submittedAt = new Date()
      }
    }

    // Save JSON fields - PRESERVE existing when incoming would wipe (empty overwriting content)
    const hasContent = (val: any) => {
      const arr = typeof val === 'string' ? (() => { try { return JSON.parse(val); } catch { return []; } })() : val
      return Array.isArray(arr) ? arr.length > 0 : false
    }
    if (body.deliverables !== undefined && (hasContent(body.deliverables) || !existingPlan.deliverables)) {
      updateData.deliverables = typeof body.deliverables === 'string' ? body.deliverables : JSON.stringify(body.deliverables ?? [])
    }
    if (body.valueGoals !== undefined && (hasContent(body.valueGoals) || !existingPlan.valueGoals)) {
      updateData.valueGoals = typeof body.valueGoals === 'string' ? body.valueGoals : JSON.stringify(body.valueGoals ?? [])
    }
    if (body.competencies !== undefined && (hasContent(body.competencies) || !existingPlan.competencies)) {
      updateData.competencies = typeof body.competencies === 'string' ? body.competencies : JSON.stringify(body.competencies ?? [])
    }
    const devData = body.developmentObjectives ?? body.developmentNeeds;
    if (devData !== undefined && (hasContent(devData) || !existingPlan.developmentNeeds)) {
      updateData.developmentNeeds = typeof devData === 'string' ? devData : JSON.stringify(Array.isArray(devData) ? devData : (devData ?? []))
    }
    if (body.comments !== undefined) {
      updateData.comments = typeof body.comments === 'string' ? body.comments : JSON.stringify(body.comments ?? [])
    }

    // Update approval fields
    if (body.supervisorApproval !== undefined) {
      updateData.supervisorApproval = body.supervisorApproval
    }
    if (body.reviewerApproval !== undefined) {
      updateData.reviewerApproval = body.reviewerApproval
    }
    if (body.supervisorApprovedAt) {
      updateData.supervisorApprovedAt = new Date(body.supervisorApprovedAt)
    }
    if (body.reviewerApprovedAt) {
      updateData.reviewerApprovedAt = new Date(body.reviewerApprovedAt)
    }

    console.log('💾 Updating plan with data:', { ...updateData, deliverables: '[data]', valueGoals: '[data]', competencies: '[data]', developmentNeeds: '[data]', comments: '[data]' })

    // Update the plan
    const updatedPlan = await prisma.performance_plans.update({
      where: { id: planId },
      data: updateData,
      include: {
        performance_responsibilities: true
      }
    })

    // Update performance_responsibilities if keyResponsibilities is provided
    if (body.keyResponsibilities && Array.isArray(body.keyResponsibilities) && body.keyResponsibilities.length > 0) {
      // Delete existing responsibilities
      await prisma.performance_responsibilities.deleteMany({
        where: { planId: updatedPlan.id }
      })

      // Create new responsibilities
      const crypto = require('crypto');
      for (const responsibility of body.keyResponsibilities) {
        await prisma.performance_responsibilities.create({
          data: {
            id: crypto.randomUUID(),
            planId: updatedPlan.id,
            title: (responsibility.description || responsibility.title || 'Responsibility')?.substring(0, 100) || 'Responsibility',
            description: responsibility.description || responsibility.title || '',
            weight: responsibility.weight || 0,
            updatedAt: new Date()
          }
        })
      }
    }

    console.log('✅ Plan updated successfully:', updatedPlan.id)

    return NextResponse.json({
      success: true,
      message: 'Performance plan updated successfully',
      plan: {
        id: updatedPlan.id,
        planYear: updatedPlan.planYear,
        status: updatedPlan.status
      }
    })

  } catch (error) {
    console.error('Error updating performance plan:', error)
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

// DELETE - Delete a performance plan (Admin/HR only)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id: planId } = await params

    // Check if user has admin or HR permissions
    const isAdmin = session.user.roles?.some(r => [
      'ADMIN',
      'SYSTEM_ADMINISTRATOR',
      'SUPERUSER',
      'admin'
    ].includes(r))
    
    const isHR = session.user.roles?.some(r => [
      'HR',
      'HR_MANAGER',
      'ADVANCE_USER_1',
      'ADVANCE_USER_2'
    ].includes(r))
    
    const hasHRPermission = session.user.permissions?.some(p => [
      'hr.full_access',
      'hr.view_all_performance',
      'hr.delete_performance'
    ].includes(p))

    if (!isAdmin && !isHR && !hasHRPermission) {
      return NextResponse.json(
        { error: 'Insufficient permissions. Only administrators and HR staff can delete performance plans.' },
        { status: 403 }
      )
    }

    // Check if plan exists
    const plan = await prisma.performance_plans.findUnique({
      where: { id: planId },
      select: {
        id: true,
        status: true,
        employeeId: true,
        planYear: true
      }
    })

    if (!plan) {
      return NextResponse.json(
        { error: 'Performance plan not found' },
        { status: 404 }
      )
    }

    // Delete the plan (cascading deletes will handle related records like appraisals, responsibilities, etc.)
    await prisma.performance_plans.delete({
      where: { id: planId }
    })

    console.log(`✅ Performance plan ${planId} deleted by ${session.user.email}`)

    return NextResponse.json({
      success: true,
      message: 'Performance plan deleted successfully',
      deletedId: planId
    })

  } catch (error) {
    console.error('Error deleting performance plan:', error)
    return NextResponse.json(
      { 
        error: 'Failed to delete performance plan',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    )
  }
}
