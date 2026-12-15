import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { validatePerformanceAppraisal, formatValidationErrors } from '@/lib/validations/performance-validations';
import { activityProgress, canViewAllPerformance, parsePlanDate } from '@/lib/hr/performance-access';

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Get user and check permissions
    const user = await prisma.users.findUnique({
      where: { id: session.user.id },
      include: {
        employees: {
          select: {
            id: true,
            is_supervisor: true,
            is_reviewer: true
          }
        }
      }
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const canViewAll = canViewAllPerformance(user, session);

    // Get query parameters
    const { searchParams } = new URL(request.url)
    const employeeId = searchParams.get('employeeId')
    const scope = searchParams.get('scope')

    // supervisorId and reviewerId are user IDs. Older rows may store an employee ID.
    const filters: any[] = []
    if (employeeId) filters.push({ employeeId })

    const userEmployee = user.employees
    if (scope === 'mine') {
      filters.push({ employeeId: userEmployee?.id || '00000000-0000-0000-0000-000000000000' })
    } else if (!canViewAll || scope === 'team') {
      const permissionFilter: any[] = [
        { supervisorId: user.id },
        { reviewerId: user.id }
      ]

      if (userEmployee) {
        permissionFilter.push(
          { employeeId: userEmployee.id },
          { supervisorId: userEmployee.id },
          { reviewerId: userEmployee.id }
        )

        const [supervised, reviewed] = await Promise.all([
          prisma.employees.findMany({
            where: { supervisor_id: userEmployee.id },
            select: { id: true }
          }),
          prisma.employees.findMany({
            where: { reviewer_id: userEmployee.id },
            select: { id: true }
          })
        ])

        const supervisedIds = supervised.map((emp) => emp.id)
        const reviewedIds = reviewed.map((emp) => emp.id)
        if (supervisedIds.length > 0) permissionFilter.push({ employeeId: { in: supervisedIds } })
        if (reviewedIds.length > 0) permissionFilter.push({ employeeId: { in: reviewedIds } })
      }

      filters.push({ OR: permissionFilter })
    }

    const whereClause = filters.length > 0 ? { AND: filters } : {}

    console.log('🔍 GET /api/hr/performance/appraisals');
    console.log('   User:', session.user.email);
    console.log('   User ID:', session.user.id);
    console.log('   User Role:', user.role);
    console.log('   Can View All:', canViewAll);
    console.log('   Where Clause:', JSON.stringify(whereClause, null, 2));
    console.log('   EmployeeId filter:', employeeId);

    // Get all performance appraisals with employee and plan details
    const appraisals = await prisma.performance_appraisals.findMany({
      where: Object.keys(whereClause).length > 0 ? whereClause : {},
      include: {
        employees: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            email: true,
            position: true,
            departments: {
              select: {
                name: true
              }
            },
            employees: {
              select: {
                firstName: true,
                lastName: true
              }
            },
            reviewer: {
              select: {
                firstName: true,
                lastName: true
              }
            }
          }
        },
        performance_plans: {
          select: {
            planYear: true,
            planPeriod: true,
            performance_responsibilities: {
              select: {
                performance_activities: {
                  select: { status: true }
                }
              }
            }
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    console.log('   Found appraisals:', appraisals.length);
    if (appraisals.length > 0) {
      console.log('   First appraisal:', {
        id: appraisals[0].id,
        employeeId: appraisals[0].employeeId,
        status: appraisals[0].status,
        supervisorId: appraisals[0].supervisorId,
        reviewerId: appraisals[0].reviewerId
      });
    }

    // Helper function to determine next action based on status
    const getNextAction = (status: string, supervisorApprovedAt: Date | null, reviewerApprovedAt: Date | null) => {
      switch (status) {
        case 'draft':
          return 'Submit for Review';
        case 'submitted':
        case 'supervisor_review':
          return 'Supervisor Review Pending';
        case 'supervisor_approved':
        case 'reviewer_assessment':
          return 'Final Review Pending';
        case 'approved':
          return 'Approved';
        case 'revision_requested':
          return 'Revisions Required';
        default:
          return 'Pending';
      }
    };

    // Transform appraisals for frontend
    const transformedAppraisals = appraisals.map(appraisal => ({
      id: appraisal.id,
      employeeId: appraisal.employeeId,
      employeeName: `${appraisal.employees?.firstName || ''} ${appraisal.employees?.lastName || ''}`.trim(),
      position: appraisal.employees?.position || '',
      department: appraisal.employees?.departments?.name || '',
      supervisor: appraisal.employees?.employees 
        ? `${appraisal.employees.employees.firstName} ${appraisal.employees.employees.lastName}`.trim()
        : 'Not assigned',
      reviewer: appraisal.employees?.reviewer 
        ? `${appraisal.employees.reviewer.firstName} ${appraisal.employees.reviewer.lastName}`.trim()
        : 'Not assigned',
      period: appraisal.performance_plans?.planPeriod || `${appraisal.performance_plans?.planYear || new Date().getFullYear()}`,
      status: appraisal.status,
      overallRating: appraisal.overallRating || 0,
      planProgress: activityProgress(appraisal.performance_plans?.performance_responsibilities),
      isOwn: Boolean(user.employees?.id) && appraisal.employeeId === user.employees?.id,
      nextAction: getNextAction(appraisal.status, appraisal.supervisorApprovedAt, appraisal.reviewerApprovedAt),
      canUserAct: false, // To be determined by frontend based on user role
      lastUpdated: appraisal.updatedAt?.toISOString() || appraisal.createdAt?.toISOString(),
      planYear: appraisal.performance_plans?.planYear,
      planPeriod: appraisal.performance_plans?.planPeriod,
      appraisalType: appraisal.appraisalType,
      submittedAt: appraisal.submittedAt?.toISOString(),
      approvedAt: appraisal.approvedAt?.toISOString(),
      supervisorApprovedAt: appraisal.supervisorApprovedAt?.toISOString(),
      reviewerApprovedAt: appraisal.reviewerApprovedAt?.toISOString(),
      createdAt: appraisal.createdAt?.toISOString(),
      updatedAt: appraisal.updatedAt?.toISOString()
    }));

    // Calculate statistics
    const statistics = {
      total: appraisals.length,
      draft: appraisals.filter(a => a.status === 'draft').length,
      submitted: appraisals.filter(a => a.status === 'submitted').length,
      supervisorReview: appraisals.filter(a => a.status === 'supervisor_review').length,
      reviewerAssessment: appraisals.filter(a => a.status === 'reviewer_assessment').length,
      approved: appraisals.filter(a => a.status === 'approved').length,
      rejected: appraisals.filter(a => a.status === 'rejected').length,
      pending: appraisals.filter(a => ['submitted', 'supervisor_review', 'reviewer_assessment'].includes(a.status)).length
    };

    return NextResponse.json({
      success: true,
      appraisals: transformedAppraisals,
      statistics,
      viewerEmployeeId: user.employees?.id || null
    });

  } catch (error) {
    console.error('Error fetching performance appraisals:', error);
    return NextResponse.json(
      { error: 'Failed to fetch performance appraisals' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const { id, employee, achievements, development, performance, ratings, comments, recommendations, status, workflowStatus } = body;

    const actor = await prisma.users.findUnique({
      where: { id: session.user.id },
      select: { id: true }
    })
    const keepOfficialComments = (incoming: any, existingRaw: any, supervisorUserId?: string | null, reviewerUserId?: string | null) => {
      const next = incoming && typeof incoming === 'object' && !Array.isArray(incoming) ? { ...incoming } : {}
      let existing: any = {}
      if (typeof existingRaw === 'string') {
        try {
          const parsed = JSON.parse(existingRaw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed
        } catch {
          existing = {}
        }
      } else if (existingRaw && typeof existingRaw === 'object' && !Array.isArray(existingRaw)) {
        existing = existingRaw
      }
      if (actor?.id !== supervisorUserId) {
        next.supervisor = Array.isArray(existing.supervisor) ? existing.supervisor : (Array.isArray(next.supervisor) ? next.supervisor : [])
        const latestSupervisor = [...next.supervisor].reverse().find((item) => item?.comment)?.comment || ''
        next.managerComments = latestSupervisor || existing.managerComments || existing.supervisorComments || ''
        next.supervisorComments = next.managerComments
      }
      if (actor?.id !== reviewerUserId) {
        next.reviewer = Array.isArray(existing.reviewer) ? existing.reviewer : (Array.isArray(next.reviewer) ? next.reviewer : [])
        const latestReviewer = [...next.reviewer].reverse().find((item) => item?.comment)?.comment || ''
        next.hrComments = latestReviewer || existing.hrComments || existing.reviewerComments || ''
        next.reviewerComments = next.hrComments
      }
      return next
    }
    
    // Helper function to calculate overall rating from categories
    const calculateOverallRatingFromCategories = (categories: any[]): number => {
      if (!Array.isArray(categories) || categories.length === 0) return 0;
      const totalWeight = categories.reduce((sum, cat) => sum + (cat.weight || 0), 0);
      const weightedScore = categories.reduce((sum, cat) => sum + ((cat.rating || 0) * (cat.weight || 0)), 0);
      return totalWeight > 0 ? parseFloat((weightedScore / totalWeight).toFixed(2)) : 0;
    };
    
    // Merge performance.categories into ratings if provided
    let finalRatings = ratings || {};
    let finalOverallRating = ratings?.overall;
    
    if (performance?.categories) {
      // Use performance.categories as the source of truth
      finalRatings = {
        ...finalRatings,
        categories: performance.categories
      };
      
      // Calculate overall rating from categories if not explicitly provided
      if (finalOverallRating === undefined || finalOverallRating === null) {
        finalOverallRating = performance.overallRating || calculateOverallRatingFromCategories(performance.categories);
      }
    } else if (ratings?.categories) {
      // Fallback to ratings.categories if performance.categories not provided
      if (finalOverallRating === undefined || finalOverallRating === null) {
        finalOverallRating = calculateOverallRatingFromCategories(ratings.categories);
      }
    }
    
    // Ensure overallRating is set
    if (finalOverallRating === undefined || finalOverallRating === null) {
      finalOverallRating = performance?.overallRating || 0;
    }
    
    // Update ratings object with calculated overall
    finalRatings = {
      ...finalRatings,
      overall: finalOverallRating
    };

    // If ID is provided, update existing appraisal
    if (id) {
      try {
        const existingAppraisal = await prisma.performance_appraisals.findUnique({
          where: { id: id },
          include: {
            employees: true
          }
        });

        if (!existingAppraisal) {
          return NextResponse.json({ error: 'Appraisal not found' }, { status: 404 });
        }

        const isHR = canViewAllPerformance(
          { roles: session.user.roles },
          { user: { roles: session.user.roles, permissions: session.user.permissions } }
        )
        const actorEmployee = await prisma.employees.findFirst({
          where: { email: session.user.email || '' },
          select: { id: true }
        })
        const isOwner = Boolean(actorEmployee) && actorEmployee?.id === existingAppraisal.employeeId
        if (existingAppraisal.status !== 'draft' && (!isHR || isOwner)) {
          return NextResponse.json(
            { error: 'This appraisal has been submitted and is locked. An administrator can open it for editing.' },
            { status: 403 }
          )
        }
        const preserveStatus = Boolean(body.preserveStatus) && isHR && !isOwner && existingAppraisal.status !== 'draft'

        // Get employee database ID
        const employeeRecord = await prisma.employees.findUnique({
          where: { email: employee?.email || existingAppraisal.employees?.email },
          include: {
            employees: true,
            reviewer: true
          }
        });

        if (!employeeRecord) {
          return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
        }

        // Combine comments, ratings, and recommendations first (needed for validation)
        const combinedComments = keepOfficialComments(comments || {}, existingAppraisal.comments, existingAppraisal.supervisorId, existingAppraisal.reviewerId);
        // Store ratings with categories and overall rating
        if (finalRatings) {
          combinedComments.ratings = finalRatings;
        }
        // Also store performance data if provided
        if (performance) {
          combinedComments.performance = {
            categories: performance.categories || finalRatings.categories || [],
            overallRating: finalOverallRating,
            strengths: performance.strengths || [],
            areasForImprovement: performance.areasForImprovement || []
          };
        }
        if (recommendations) {
          combinedComments.recommendations = recommendations;
        }

        // Validate appraisal data if submitting (not draft)
        if (status === 'submitted' && existingAppraisal.status !== 'submitted') {
          // Parse existing data for validation
          let existingAchievements: any = {};
          if (existingAppraisal.selfAssessments) {
            if (typeof existingAppraisal.selfAssessments === 'string') {
              try {
                existingAchievements = JSON.parse(existingAppraisal.selfAssessments);
              } catch {
                existingAchievements = {};
              }
            } else {
              existingAchievements = existingAppraisal.selfAssessments;
            }
          }

          let existingDevelopment: any = {};
          if (existingAppraisal.valueGoalsAssessments) {
            if (typeof existingAppraisal.valueGoalsAssessments === 'string') {
              try {
                existingDevelopment = JSON.parse(existingAppraisal.valueGoalsAssessments);
              } catch {
                existingDevelopment = {};
              }
            } else {
              existingDevelopment = existingAppraisal.valueGoalsAssessments;
            }
          }

          // Get plan data for review period
          const plan = await prisma.performance_plans.findUnique({
            where: { id: existingAppraisal.planId },
            select: { startDate: true, endDate: true, reviewStartDate: true, reviewEndDate: true }
          });

          // Build full appraisal data object for validation
          const fullAppraisalData = {
            id: existingAppraisal.id,
            employee: {
              id: employeeRecord.employeeId || employeeRecord.id,
              email: employeeRecord.email || employee?.email || '',
              reviewPeriod: {
                startDate: employee?.reviewPeriod?.startDate || plan?.reviewStartDate?.toISOString().split('T')[0] || plan?.startDate?.toISOString().split('T')[0] || '',
                endDate: employee?.reviewPeriod?.endDate || plan?.reviewEndDate?.toISOString().split('T')[0] || plan?.endDate?.toISOString().split('T')[0] || ''
              }
            },
            achievements: achievements || existingAchievements,
            performance: {
              categories: performance?.categories || finalRatings?.categories || ratings?.categories || [],
              overallRating: finalOverallRating || existingAppraisal.overallRating || 0
            },
            development: development || existingDevelopment,
            comments: combinedComments,
            ratings: finalRatings || ratings || {}
          };
          
          const validation = validatePerformanceAppraisal(fullAppraisalData);
          if (!validation.isValid) {
            return NextResponse.json({
              success: false,
              error: 'Validation failed',
              errors: validation.errors,
              message: formatValidationErrors(validation.errors)
            }, { status: 400 });
          }
        }

        // Prepare update data - ensure all fields are properly saved
        const updateData: any = {
          status: preserveStatus ? existingAppraisal.status : (status || existingAppraisal.status),
          updatedAt: new Date()
        };

        if (employeeRecord.reviewer_id) {
          const reviewerEmployee = await prisma.employees.findUnique({
            where: { id: employeeRecord.reviewer_id },
            select: { userId: true }
          })
          if (reviewerEmployee?.userId) updateData.reviewerId = reviewerEmployee.userId
        }

        // Update overall rating - use calculated value
        if (finalOverallRating !== undefined && finalOverallRating !== null) {
          updateData.overallRating = finalOverallRating;
        } else if (ratings?.overall !== undefined) {
          updateData.overallRating = ratings.overall;
        } else if (performance?.overallRating !== undefined) {
          updateData.overallRating = performance.overallRating;
        }

        // Update assessments if provided
        if (achievements !== undefined) {
          updateData.selfAssessments = typeof achievements === 'string' 
            ? achievements 
            : (achievements !== null ? JSON.stringify(achievements) : existingAppraisal.selfAssessments || {});
        }

        // Preserve supervisor assessments if they exist
        if (existingAppraisal.supervisorAssessments) {
          updateData.supervisorAssessments = existingAppraisal.supervisorAssessments;
        }

        if (development !== undefined) {
          updateData.valueGoalsAssessments = typeof development === 'string'
            ? development
            : (development !== null ? JSON.stringify(development) : existingAppraisal.valueGoalsAssessments || {});
        }

        updateData.comments = typeof combinedComments === 'string'
          ? combinedComments
          : (Object.keys(combinedComments).length > 0 ? JSON.stringify(combinedComments) : (existingAppraisal.comments || {}));

        // Set submittedAt if status is submitted
        if (status === 'submitted' && !existingAppraisal.submittedAt) {
          updateData.submittedAt = new Date();
        }

        console.log('Updating existing appraisal with ID:', id);
        console.log('Update data keys:', Object.keys(updateData));

        const updatedAppraisal = await prisma.performance_appraisals.update({
          where: { id: id },
          data: updateData
        });

        // Update performance plan with review period dates if provided
        if (employee?.reviewPeriod?.startDate || employee?.reviewPeriod?.endDate) {
          try {
            const plan = await prisma.performance_plans.findUnique({
              where: { id: existingAppraisal.planId }
            });
            
            if (plan) {
              await prisma.performance_plans.update({
                where: { id: plan.id },
                data: {
                  reviewStartDate: employee.reviewPeriod.startDate ? (parsePlanDate(employee.reviewPeriod.startDate) || plan.reviewStartDate) : plan.reviewStartDate,
                  reviewEndDate: employee.reviewPeriod.endDate ? (parsePlanDate(employee.reviewPeriod.endDate) || plan.reviewEndDate) : plan.reviewEndDate,
                  updatedAt: new Date()
                }
              });
              console.log('✅ Updated performance plan review period dates');
            }
          } catch (planError) {
            console.error('⚠️ Failed to update performance plan review period:', planError);
            // Don't fail the appraisal update if plan update fails
          }
        }

        return NextResponse.json({
          success: true,
          appraisal: {
            id: updatedAppraisal.id,
            employeeId: employeeRecord.employeeId || employeeRecord.id,
            status: updatedAppraisal.status
          }
        });
      } catch (error) {
        console.error('Error updating appraisal:', error);
        return NextResponse.json(
          { 
            error: 'Failed to update appraisal', 
            details: error instanceof Error ? error.message : 'Unknown error'
          },
          { status: 500 }
        );
      }
    }

    // Get employee database ID from email with supervisor and reviewer relations
    const employeeRecord = await prisma.employees.findUnique({
      where: { email: employee.email },
      include: {
        employees: true, // supervisor relation
        reviewer: true   // reviewer relation
      }
    });

    if (!employeeRecord) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
    }

    // Get supervisor user account - required for appraisals
    // supervisor_id is an employee ID, so we need to get the employee first, then their userId
    let supervisorUser = null;
    if (employeeRecord.supervisor_id) {
      const supervisorEmployee = await prisma.employees.findUnique({
        where: { id: employeeRecord.supervisor_id },
        select: { userId: true }
      });
      if (supervisorEmployee?.userId) {
        supervisorUser = await prisma.users.findUnique({
          where: { id: supervisorEmployee.userId }
        });
      }
    }

    if (!supervisorUser) {
      return NextResponse.json(
        { error: 'Employee must have a supervisor with a user account to create an appraisal' },
        { status: 400 }
      );
    }

    // Get reviewer user account if assigned
    // reviewer_id is an employee ID, so we need to get the employee first, then their userId
    let reviewerUser = null;
    if (employeeRecord.reviewer_id) {
      const reviewerEmployee = await prisma.employees.findUnique({
        where: { id: employeeRecord.reviewer_id },
        select: { userId: true }
      });
      if (reviewerEmployee?.userId) {
        reviewerUser = await prisma.users.findUnique({
          where: { id: reviewerEmployee.userId }
        });
      }
    }

    // Find or create performance plan for this employee
    let performancePlan = await prisma.performance_plans.findFirst({
      where: {
        employeeId: employeeRecord.id,
        planYear: new Date().getFullYear()
      }
    });

    if (!performancePlan) {
      // Create a default performance plan if none exists
      const crypto = require('crypto');
      
      // For performance plan, supervisor is required as String (not nullable)
      if (!supervisorUser) {
        return NextResponse.json(
          { error: 'Cannot create performance plan without a supervisor' },
          { status: 400 }
        );
      }

      performancePlan = await prisma.performance_plans.create({
        data: {
          id: crypto.randomUUID(),
          employeeId: employeeRecord.id,
          supervisorId: supervisorUser.id,
          reviewerId: reviewerUser?.id || null,
          planYear: new Date().getFullYear(),
          planPeriod: `${new Date().getFullYear()} Annual`,
          planTitle: `Annual Plan ${new Date().getFullYear()}`,
          status: 'active',
          workflowStatus: 'draft',
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    }

    // Check for existing draft appraisal for this employee, plan, and type
    const appraisalType = body.appraisalType || 'annual';
    const existingDraft = await prisma.performance_appraisals.findFirst({
      where: {
        employeeId: employeeRecord.id,
        planId: performancePlan.id,
        appraisalType: appraisalType,
        status: 'draft'
      },
      orderBy: {
        updatedAt: 'desc'
      }
    });

    // If draft exists, update it instead of creating a new one
    let appraisal;
    const crypto = require('crypto');
    
    if (existingDraft) {
      console.log('Found existing draft appraisal, updating:', existingDraft.id);
      console.log('Update data:', { status, hasAchievements: !!achievements, hasDevelopment: !!development, hasComments: !!comments, hasRatings: !!ratings });

      if (status === 'submitted') {
        const validation = validatePerformanceAppraisal({
          employee: {
            id: employeeRecord.employeeId || employeeRecord.id,
            email: employeeRecord.email || employee?.email || '',
            reviewPeriod: employee?.reviewPeriod || {
              startDate: performancePlan.reviewStartDate?.toISOString().split('T')[0] || performancePlan.startDate?.toISOString().split('T')[0] || '',
              endDate: performancePlan.reviewEndDate?.toISOString().split('T')[0] || performancePlan.endDate?.toISOString().split('T')[0] || ''
            }
          },
          achievements: achievements || {},
          performance: {
            categories: performance?.categories || finalRatings?.categories || [],
            overallRating: finalOverallRating || 0
          },
          development: development || {},
          comments: comments || {},
          ratings: finalRatings || ratings || {}
        });
        if (!validation.isValid) {
          return NextResponse.json({
            success: false,
            error: 'Validation failed',
            errors: validation.errors,
            message: formatValidationErrors(validation.errors)
          }, { status: 400 });
        }
      }
      
      // Prepare update data - ensure all fields are properly saved
      const updateData: any = {
        status: status || 'draft',
        updatedAt: new Date()
      };
      if (reviewerUser?.id) updateData.reviewerId = reviewerUser.id
      
      // Always update overall rating - use calculated value
      if (finalOverallRating !== undefined && finalOverallRating !== null) {
        updateData.overallRating = finalOverallRating;
      } else if (ratings?.overall !== undefined) {
        updateData.overallRating = ratings.overall;
      } else if (performance?.overallRating !== undefined) {
        updateData.overallRating = performance.overallRating;
      } else if (existingDraft.overallRating !== null) {
        updateData.overallRating = existingDraft.overallRating;
      }
      
      // Save assessments - handle both object and already-stringified JSON
      if (achievements !== undefined) {
        updateData.selfAssessments = typeof achievements === 'string' 
          ? achievements 
          : (achievements !== null ? JSON.stringify(achievements) : {});
      } else {
        updateData.selfAssessments = existingDraft.selfAssessments || {};
      }
      
      // Preserve supervisor assessments if they exist
      if (existingDraft.supervisorAssessments) {
        updateData.supervisorAssessments = existingDraft.supervisorAssessments;
      }
      
      if (development !== undefined) {
        updateData.valueGoalsAssessments = typeof development === 'string'
          ? development
          : (development !== null ? JSON.stringify(development) : {});
      } else {
        updateData.valueGoalsAssessments = existingDraft.valueGoalsAssessments || {};
      }
      
      // Combine comments, ratings, and recommendations
      const combinedComments = keepOfficialComments(comments || {}, existingDraft.comments, existingDraft.supervisorId, existingDraft.reviewerId);
      // Store ratings with categories and overall rating
      if (finalRatings) {
        combinedComments.ratings = finalRatings;
      }
      // Also store performance data if provided
      if (performance) {
        combinedComments.performance = {
          categories: performance.categories || finalRatings.categories || [],
          overallRating: finalOverallRating,
          strengths: performance.strengths || [],
          areasForImprovement: performance.areasForImprovement || []
        };
      }
      if (recommendations) {
        combinedComments.recommendations = recommendations;
      }
      updateData.comments = typeof combinedComments === 'string'
        ? combinedComments
        : (Object.keys(combinedComments).length > 0 ? JSON.stringify(combinedComments) : (existingDraft.comments || {}));
      
      // Set submittedAt if status is submitted
      if (status === 'submitted') {
        updateData.submittedAt = new Date();
      } else {
        updateData.submittedAt = existingDraft.submittedAt;
      }
      
      console.log('Updating appraisal with data:', { ...updateData, selfAssessments: '[data]', valueGoalsAssessments: '[data]', comments: '[data]' });
      
      appraisal = await prisma.performance_appraisals.update({
        where: { id: existingDraft.id },
        data: updateData
      });

      // Update performance plan with review period dates if provided
      if (employee?.reviewPeriod?.startDate || employee?.reviewPeriod?.endDate) {
        try {
          const plan = await prisma.performance_plans.findUnique({
            where: { id: existingDraft.planId }
          });
          
          if (plan) {
            await prisma.performance_plans.update({
              where: { id: plan.id },
              data: {
                reviewStartDate: employee.reviewPeriod.startDate ? (parsePlanDate(employee.reviewPeriod.startDate) || plan.reviewStartDate) : plan.reviewStartDate,
                reviewEndDate: employee.reviewPeriod.endDate ? (parsePlanDate(employee.reviewPeriod.endDate) || plan.reviewEndDate) : plan.reviewEndDate,
                updatedAt: new Date()
              }
            });
            console.log('✅ Updated performance plan review period dates');
          }
        } catch (planError) {
          console.error('⚠️ Failed to update performance plan review period:', planError);
          // Don't fail the appraisal update if plan update fails
        }
      }
    } else {
      // Validate appraisal data if submitting (not draft)
      if (status === 'submitted') {
        const fullAppraisalData = {
          employee: {
            id: employeeRecord.employeeId || employeeRecord.id,
            email: employeeRecord.email || employee?.email || '',
            reviewPeriod: employee?.reviewPeriod || {
              startDate: performancePlan.reviewStartDate?.toISOString().split('T')[0] || performancePlan.startDate?.toISOString().split('T')[0] || '',
              endDate: performancePlan.reviewEndDate?.toISOString().split('T')[0] || performancePlan.endDate?.toISOString().split('T')[0] || ''
            }
          },
          achievements: achievements || {},
          performance: {
            categories: performance?.categories || finalRatings?.categories || ratings?.categories || [],
            overallRating: finalOverallRating || 0
          },
          development: development || {},
          comments: comments || {},
          ratings: finalRatings || ratings || {}
        };
        
        const validation = validatePerformanceAppraisal(fullAppraisalData);
        if (!validation.isValid) {
          return NextResponse.json({
            success: false,
            error: 'Validation failed',
            errors: validation.errors,
            message: formatValidationErrors(validation.errors)
          }, { status: 400 });
        }
      }

      // Check if there's a submitted appraisal for the same period
      const existingSubmitted = await prisma.performance_appraisals.findFirst({
        where: {
          employeeId: employeeRecord.id,
          planId: performancePlan.id,
          appraisalType: appraisalType,
          status: { in: ['submitted', 'approved', 'supervisor_approved', 'reviewer_approved'] }
        }
      });

      if (existingSubmitted) {
        return NextResponse.json({
          success: false,
          error: 'An appraisal for this period already exists and has been submitted. Please edit the existing appraisal instead.',
          existingAppraisalId: existingSubmitted.id
        }, { status: 400 });
      }

      console.log('Creating new appraisal with data:', {
        employeeId: employeeRecord.id,
        supervisorId: supervisorUser.id,
        reviewerId: reviewerUser?.id,
        planId: performancePlan.id
      });

      // Prepare JSON fields - ensure they are properly stringified
      const selfAssessmentsData = achievements 
        ? (typeof achievements === 'string' ? achievements : JSON.stringify(achievements))
        : '{}';
      const valueGoalsAssessmentsData = development
        ? (typeof development === 'string' ? development : JSON.stringify(development))
        : '{}';
      // Build comments data with ratings and performance
      const commentsObj: any = keepOfficialComments(comments, null, supervisorUser.id, reviewerUser?.id);
      if (finalRatings) {
        commentsObj.ratings = finalRatings;
      }
      if (performance) {
        commentsObj.performance = {
          categories: performance.categories || finalRatings.categories || [],
          overallRating: finalOverallRating,
          strengths: performance.strengths || [],
          areasForImprovement: performance.areasForImprovement || []
        };
      }
      if (recommendations) {
        commentsObj.recommendations = recommendations;
      }
      const commentsData = Object.keys(commentsObj).length > 0 ? JSON.stringify(commentsObj) : '{}';

      appraisal = await prisma.performance_appraisals.create({
        data: {
          id: crypto.randomUUID(),
          planId: performancePlan.id,
          employeeId: employeeRecord.id,
          supervisorId: supervisorUser.id,
          reviewerId: reviewerUser?.id || null,
          appraisalType: appraisalType,
          status: status || 'draft',
          overallRating: finalOverallRating || 0,
          selfAssessments: selfAssessmentsData,
          supervisorAssessments: '{}',
          valueGoalsAssessments: valueGoalsAssessmentsData,
          comments: commentsData,
          submittedAt: status === 'submitted' ? new Date() : null,
          updatedAt: new Date()
        }
      });

      // Update performance plan with review period dates if provided
      if (employee?.reviewPeriod?.startDate || employee?.reviewPeriod?.endDate) {
        try {
          await prisma.performance_plans.update({
            where: { id: performancePlan.id },
            data: {
              reviewStartDate: employee.reviewPeriod.startDate ? (parsePlanDate(employee.reviewPeriod.startDate) || performancePlan.reviewStartDate) : performancePlan.reviewStartDate,
              reviewEndDate: employee.reviewPeriod.endDate ? (parsePlanDate(employee.reviewPeriod.endDate) || performancePlan.reviewEndDate) : performancePlan.reviewEndDate,
              updatedAt: new Date()
            }
          });
          console.log('✅ Updated performance plan review period dates');
        } catch (planError) {
          console.error('⚠️ Failed to update performance plan review period:', planError);
          // Don't fail the appraisal creation if plan update fails
        }
      }
    }

    console.log('Appraisal created successfully:', appraisal.id);

    return NextResponse.json({
      success: true,
      appraisal: {
        id: appraisal.id,
        employeeId: employeeRecord.employeeId,
        status: appraisal.status
      }
    });

  } catch (error) {
    console.error('Error creating performance appraisal:', error);
    console.error('Error details:', error instanceof Error ? error.message : error);
    console.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace');
    return NextResponse.json(
      { 
        error: 'Failed to create performance appraisal', 
        details: error instanceof Error ? error.message : 'Unknown error',
        stack: process.env.NODE_ENV === 'development' && error instanceof Error ? error.stack : undefined
      },
      { status: 500 }
    );
  }
}

