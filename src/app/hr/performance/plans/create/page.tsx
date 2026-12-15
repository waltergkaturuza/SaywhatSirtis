"use client"

import { ModulePage } from "@/components/layout/enhanced-layout"
import { useState, useEffect, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { CheckCircleIcon, PlusIcon, TrashIcon } from "@heroicons/react/24/outline"

import { 
  PerformancePlanFormData, 
  defaultPlanFormData, 
  performancePlanSteps,
  getPriorityColor,
  getStatusColor,
  WorkflowComment
} from "@/components/hr/performance/performance-plan-types"

function dateInputValue(value?: string) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || ''))
  return match ? match[1] : ''
}

function CreatePerformancePlanPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: session } = useSession()
  const [currentStep, setCurrentStep] = useState(1)
  const [activeTab, setActiveTab] = useState('my-plan') // 'my-plan', 'supervisor', 'reviewer'
  const [formData, setFormData] = useState<PerformancePlanFormData>(defaultPlanFormData)
  
  // Check if this is for the current user (accessed from profile)
  const isForCurrentUser = searchParams.get('self') === 'true' || !searchParams.get('employee')
  const planId = searchParams.get('planId')
  const isEditMode = searchParams.get('edit') === 'true'
  const isPlanAdmin = Boolean(
    session?.user?.roles?.some((role: string) => ['HR', 'ADMIN', 'HR_MANAGER', 'SUPERUSER', 'SYSTEM_ADMINISTRATOR', 'SUPER_ADMIN', 'admin'].includes(role))
    || session?.user?.permissions?.some((permission: string) => ['hr.full_access', 'hr.view_all_performance'].includes(permission))
  )
  const editingLockedPlan = isPlanAdmin && Boolean(formData.status && formData.status !== 'draft')
  const isViewMode = planId && !isEditMode
  
  // New state for dynamic data
  const [employees, setEmployees] = useState<any[]>([])
  const [departments, setDepartments] = useState<any[]>([])
  const [supervisors, setSupervisors] = useState<any[]>([])
  const [reviewers, setReviewers] = useState<any[]>([])
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null)
  const [loading, setLoading] = useState({
    employees: false,
    departments: false,
    supervisors: false,
    reviewers: false,
    plan: false
  })
  const [error, setError] = useState<string | null>(null)
  const [fieldIssues, setFieldIssues] = useState<{ field: string; message: string; step: number; elementId: string }[]>([])
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null)
  const [loadedPlanData, setLoadedPlanData] = useState<any>(null) // Store loaded plan data for title checks

  // Workflow state
  const [workflowStatus, setWorkflowStatus] = useState('draft') // 'draft', 'supervisor_review', 'reviewer_assessment', 'completed'
  const [supervisorComments, setSupervisorComments] = useState('')
  const [supervisorApproval, setSupervisorApproval] = useState('pending') // 'pending', 'approved', 'rejected'
  const [reviewerComments, setReviewerComments] = useState('')
  const [reviewerApproval, setReviewerApproval] = useState('pending') // 'pending', 'approved', 'rejected'
  
  // Comments history
  const [supervisorCommentsHistory, setSupervisorCommentsHistory] = useState<WorkflowComment[]>([])
  const [reviewerCommentsHistory, setReviewerCommentsHistory] = useState<WorkflowComment[]>([])
  
  // Current comment being typed
  const [currentSupervisorComment, setCurrentSupervisorComment] = useState('')
  const [currentReviewerComment, setCurrentReviewerComment] = useState('')
  const [submittingWorkflow, setSubmittingWorkflow] = useState(false)

  // Tab navigation
  const tabs = [
    {
      id: 'my-plan',
      name: 'My Performance Plan', 
      description: 'Create and manage your performance objectives',
      enabled: true
    },
    {
      id: 'supervisor',
      name: 'Supervisor Review',
      description: 'Supervisor comments and approval',
      enabled: true // Always enabled so employees can view
    },
    {
      id: 'reviewer',
      name: 'Final Review',
      description: 'Final reviewer assessment',
      enabled: true // Always enabled so employees can view
    }
  ]

  const metadata = {
    title: "Create Performance Plan",
    description: "Develop comprehensive performance plan with goals and expectations",
    breadcrumbs: [
      { name: "SIRTIS" },
      { name: "HR Management", href: "/hr/dashboard" },
      { name: "Performance", href: "/hr/performance" },
      { name: "Plans", href: "/hr/performance/plans" },
      { name: "Create Plan" }
    ]
  }

  const fieldTarget = (field: string) => {
    const responsibility = field.match(/^keyResponsibilities\[(\d+)\]/)
    if (responsibility) return { step: 2, elementId: `plan-responsibility-${responsibility[1]}` }
    const targets: Record<string, { step: number; elementId: string }> = {
      employee: { step: 1, elementId: 'plan-employee' },
      reviewerId: { step: 1, elementId: 'plan-reviewer' },
      planYear: { step: 1, elementId: 'plan-year' },
      planTitle: { step: 1, elementId: 'plan-title' },
      startDate: { step: 1, elementId: 'plan-start-date' },
      endDate: { step: 1, elementId: 'plan-end-date' },
      'planPeriod.startDate': { step: 1, elementId: 'plan-start-date' },
      'planPeriod.endDate': { step: 1, elementId: 'plan-end-date' },
      keyResponsibilities: { step: 2, elementId: 'plan-responsibility-0' }
    }
    return targets[field] || { step: 1, elementId: 'plan-title' }
  }

  const collectPlanIssues = (data: PerformancePlanFormData) => {
    const issues: { field: string; message: string; step: number; elementId: string }[] = []
    const add = (field: string, message: string) => {
      const target = fieldTarget(field)
      issues.push({ field, message, step: target.step, elementId: target.elementId })
    }
    if (!data.employee?.id) add('employee', 'Select an employee')
    if (!data.reviewerId) add('reviewerId', 'Select a performance reviewer')
    if (!data.planYear) add('planYear', 'Plan year is required')
    if (!data.planTitle?.trim()) add('planTitle', 'Plan title is required')
    const start = data.startDate || data.planPeriod?.startDate || ''
    const end = data.endDate || data.planPeriod?.endDate || ''
    if (!start) add('startDate', 'Start date is required')
    if (!end) add('endDate', 'End date is required')
    if (start && end && new Date(start) >= new Date(end)) add('endDate', 'End date must be after the start date')
    const responsibilities = data.keyResponsibilities || []
    const described = responsibilities.filter((item) => item.description?.trim())
    if (described.length === 0) {
      add('keyResponsibilities[0].description', 'Add at least one key responsibility')
    } else {
      responsibilities.forEach((item, index) => {
        if (!item.description?.trim()) add(`keyResponsibilities[${index}].description`, `Responsibility ${index + 1} needs a description`)
      })
    }
    return issues
  }

  const fieldIsMissing = (elementId: string) => fieldIssues.some((issue) => issue.elementId === elementId)

  const requiredInputClass = (elementId: string) =>
    fieldIsMissing(elementId)
      ? 'w-full px-4 py-3 border-2 border-red-500 rounded-xl bg-red-50 ring-2 ring-red-200 focus:outline-none focus:ring-2 focus:ring-red-400 shadow-sm'
      : 'w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm'

  const goToIssue = (issue: { step: number; elementId: string }) => {
    setActiveTab('my-plan')
    setCurrentStep(issue.step)
    setFocusFieldId(issue.elementId)
  }

  const clearIssue = (field: string) => {
    setFieldIssues((current) => current.filter((issue) => issue.field !== field && !issue.field.startsWith(`${field}.`) && !issue.field.startsWith(`${field}[`)))
  }

  useEffect(() => {
    if (!focusFieldId) return
    const fieldId = focusFieldId
    const timer = window.setTimeout(() => {
      const element = document.getElementById(fieldId)
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' })
        element.focus()
      }
      setFocusFieldId((current) => current === fieldId ? null : current)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [focusFieldId, currentStep])

  const handleInputChange = (field: string, value: any) => {
    clearIssue(field)
    setFormData(prev => ({
      ...prev,
      [field]: value
    }))
  }

  const handleNestedInputChange = (parentField: keyof PerformancePlanFormData, childField: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [parentField]: {
        ...(prev[parentField] as any),
        [childField]: value
      }
    }))
  }

  // Fetch employees from API
  const fetchEmployees = async () => {
    try {
      setLoading(prev => ({ ...prev, employees: true }))
      const response = await fetch('/api/hr/employees')
      if (response.ok) {
        const data = await response.json()
        setEmployees(data.data || [])
      } else {
        setError('Failed to load employees')
      }
    } catch (error) {
      console.error('Error fetching employees:', error)
      setError('Failed to load employees')
    } finally {
      setLoading(prev => ({ ...prev, employees: false }))
    }
  }

  // Fetch departments from API
  const fetchDepartments = async () => {
    try {
      setLoading(prev => ({ ...prev, departments: true }))
      const response = await fetch('/api/hr/departments')
      if (response.ok) {
        const data = await response.json()
        setDepartments(data.departments || [])
      } else {
        setError('Failed to load departments')
      }
    } catch (error) {
      console.error('Error fetching departments:', error)
      setError('Failed to load departments')
    } finally {
      setLoading(prev => ({ ...prev, departments: false }))
    }
  }

  // Fetch supervisors from API
  const fetchSupervisors = async () => {
    try {
      setLoading(prev => ({ ...prev, supervisors: true }))
      const response = await fetch('/api/hr/supervisors')
      if (response.ok) {
        const data = await response.json()
        setSupervisors(data.supervisors || [])
      } else {
        setError('Failed to load supervisors')
      }
    } catch (error) {
      console.error('Error fetching supervisors:', error)
      setError('Failed to load supervisors')
    } finally {
      setLoading(prev => ({ ...prev, supervisors: false }))
    }
  }

  // Handle employee selection
  const handleEmployeeSelect = async (employeeId: string) => {
    const employee = employees.find(emp => emp.id === employeeId)
    if (employee) {
      setSelectedEmployee(employee)
      
      // Fetch full employee details including job description
      try {
        const response = await fetch(`/api/hr/employees/${employeeId}`)
        if (response.ok) {
          const result = await response.json()
          const fullEmployeeData = result.data || result
          
          // Extract key responsibilities from job description
          let keyResponsibilities: any[] = []
          if (fullEmployeeData.jobDescription?.keyResponsibilities) {
            // Handle both array and object formats from Prisma JSON field
            let responsibilitiesData = fullEmployeeData.jobDescription.keyResponsibilities
            
            // If it's a string, parse it
            if (typeof responsibilitiesData === 'string') {
              try {
                responsibilitiesData = JSON.parse(responsibilitiesData)
              } catch (e) {
                console.error('Failed to parse keyResponsibilities string:', e)
                responsibilitiesData = []
              }
            }
            
            // Convert object to array if needed (sometimes Prisma returns {0: {...}, 1: {...}})
            if (responsibilitiesData && typeof responsibilitiesData === 'object' && !Array.isArray(responsibilitiesData)) {
              responsibilitiesData = Object.values(responsibilitiesData)
            }
            
            // Now map the array
            if (Array.isArray(responsibilitiesData) && responsibilitiesData.length > 0) {
              keyResponsibilities = responsibilitiesData.map((resp: any, index: number) => ({
                id: `${Date.now()}-${index}`,
                description: typeof resp === 'string' ? resp : (resp.description || resp.title || resp.responsibility || ''),
                tasks: typeof resp === 'string' ? resp : (resp.tasks || resp.description || resp.title || ''),
                weight: resp.weight || 0,
                targetDate: '',
                status: 'not-started' as const,
                progress: 0,
                successIndicators: [
                  {
                    id: '1',
                    indicator: '',
                    target: '',
                    measurement: ''
                  }
                ],
                comments: ''
              }))
            }
          }
          
          // Get supervisor and reviewer user IDs from their employee records
          let supervisorUserId = null
          let reviewerUserId = null
          
          const supervisorRecordId = fullEmployeeData.supervisor_id || fullEmployeeData.supervisorId || fullEmployeeData.supervisor?.id
          const reviewerRecordId = fullEmployeeData.reviewer_id || fullEmployeeData.reviewerId || fullEmployeeData.reviewer?.id

          // Fetch supervisor user ID if supervisor_id exists
          if (supervisorRecordId) {
            try {
              if (fullEmployeeData.supervisor?.userId || fullEmployeeData.supervisor?.user?.id) {
                supervisorUserId = fullEmployeeData.supervisor.userId || fullEmployeeData.supervisor.user.id
              }
              const supervisorResponse = supervisorUserId ? null : await fetch(`/api/hr/employees/${supervisorRecordId}`)
              if (supervisorResponse?.ok) {
                const supervisorData = await supervisorResponse.json()
                const supervisorEmployee = supervisorData.data || supervisorData
                // Get the user ID from the supervisor employee
                if (supervisorEmployee.userId) {
                  supervisorUserId = supervisorEmployee.userId
                } else if (supervisorEmployee.user?.id) {
                  supervisorUserId = supervisorEmployee.user.id
                }
              }
            } catch (error) {
              console.error('Error fetching supervisor user ID:', error)
            }
          }
          
          // Fetch reviewer user ID if reviewer_id exists
          if (reviewerRecordId) {
            try {
              if (fullEmployeeData.reviewer) {
                reviewerUserId = fullEmployeeData.reviewer.userId || fullEmployeeData.reviewer.user?.id || fullEmployeeData.reviewer.id
                ensureReviewerOption({
                  id: fullEmployeeData.reviewer.id,
                  userId: reviewerUserId,
                  name: `${fullEmployeeData.reviewer.firstName || ''} ${fullEmployeeData.reviewer.lastName || ''}`.trim() || fullEmployeeData.reviewer.email,
                  position: fullEmployeeData.reviewer.position
                })
              }
              const reviewerResponse = reviewerUserId ? null : await fetch(`/api/hr/employees/${reviewerRecordId}`)
              if (reviewerResponse?.ok) {
                const reviewerData = await reviewerResponse.json()
                const reviewerEmployee = reviewerData.data || reviewerData
                // Get the user ID from the reviewer employee
                if (reviewerEmployee.userId) {
                  reviewerUserId = reviewerEmployee.userId
                } else if (reviewerEmployee.user?.id) {
                  reviewerUserId = reviewerEmployee.user.id
                } else if (reviewerEmployee.id) {
                  reviewerUserId = reviewerEmployee.id
                }
                ensureReviewerOption({
                  id: reviewerEmployee.id,
                  userId: reviewerUserId,
                  name: `${reviewerEmployee.firstName || ''} ${reviewerEmployee.lastName || ''}`.trim() || reviewerEmployee.email,
                  position: reviewerEmployee.position
                })
              }
            } catch (error) {
              console.error('Error fetching reviewer user ID:', error)
            }
          }
          
          // Auto-populate employee details and key responsibilities
          setFormData(prev => ({
            ...prev,
            employee: {
              id: fullEmployeeData.employeeId || fullEmployeeData.id,
              name: fullEmployeeData.name || `${fullEmployeeData.firstName || ''} ${fullEmployeeData.lastName || ''}`.trim() || fullEmployeeData.email,
              email: fullEmployeeData.email || '',
              position: fullEmployeeData.position || '',
              department: fullEmployeeData.departments?.name || fullEmployeeData.department || '',
              manager: fullEmployeeData.supervisor ? `${fullEmployeeData.supervisor.firstName || ''} ${fullEmployeeData.supervisor.lastName || ''}`.trim() : 'Not Assigned',
              planPeriod: {
                startDate: new Date().toISOString().split('T')[0],
                endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
              }
            },
            supervisor: supervisorUserId || '',
            reviewerId: reviewerUserId || '',
            planTitle: prev.planTitle?.trim()
              ? prev.planTitle
              : `Annual Plan ${prev.planYear || new Date().getFullYear()} - ${(fullEmployeeData.name || `${fullEmployeeData.firstName || ''} ${fullEmployeeData.lastName || ''}`).trim() || 'Employee'}`,
            startDate: prev.startDate || `${new Date().getFullYear()}-01-01`,
            endDate: prev.endDate || `${new Date().getFullYear()}-12-31`,
            planPeriod: prev.planPeriod?.startDate ? prev.planPeriod : {
              startDate: `${new Date().getFullYear()}-01-01`,
              endDate: `${new Date().getFullYear()}-12-31`
            },
            keyResponsibilities: keyResponsibilities.length > 0 ? keyResponsibilities : [{
              id: '1',
              description: '',
              tasks: '',
              weight: 0,
              targetDate: '',
              status: 'not-started' as const,
              progress: 0,
              successIndicators: [
                {
                  id: '1',
                  indicator: '',
                  target: '',
                  measurement: ''
                }
              ],
              comments: ''
            }]
          }))
        }
      } catch (error) {
        console.error('Error fetching employee details:', error)
        // Fallback to basic employee data
      setFormData(prev => ({
        ...prev,
        employee: {
          id: employee.employeeId || employee.id,
          name: employee.name || `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || employee.email,
          email: employee.email || '',
          position: employee.position || '',
          department: employee.departments?.name || employee.department || '',
          manager: employee.supervisor ? `${employee.supervisor.firstName || ''} ${employee.supervisor.lastName || ''}`.trim() : 'Not Assigned',
          planPeriod: {
            startDate: new Date().toISOString().split('T')[0],
            endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
          }
        },
        supervisor: employee.supervisorId || '',
        reviewerId: employee.reviewerId || ''
      }))
      }
    }
  }

  const ensureReviewerOption = (person: { id?: string; userId?: string | null; name?: string; position?: string }) => {
    const value = person.userId || person.id
    if (!value) return
    setReviewers((current) => current.some((item) => item.id === value || item.userId === value)
      ? current
      : [...current, {
          id: value,
          userId: person.userId || value,
          name: person.name || 'Assigned reviewer',
          position: person.position || 'Reviewer'
        }])
  }

  // Fetch reviewers from API
  const fetchReviewers = async () => {
    try {
      setLoading(prev => ({ ...prev, reviewers: true }))
      const response = await fetch('/api/hr/reviewers')
      if (response.ok) {
        const data = await response.json()
        const loaded = data.data || data.reviewers || []
        setReviewers((current) => {
          const merged = [...loaded]
          current.forEach((person) => {
            const value = person.userId || person.id
            if (!merged.some((item: { id?: string; userId?: string }) => item.id === value || item.userId === value)) {
              merged.push(person)
            }
          })
          return merged
        })
      } else {
        setError('Failed to load reviewers')
      }
    } catch (error) {
      console.error('Error fetching reviewers:', error)
      setError('Failed to load reviewers')
    } finally {
      setLoading(prev => ({ ...prev, reviewers: false }))
    }
  }

  // Load data on component mount
  useEffect(() => {
    fetchEmployees()
    fetchDepartments()
    fetchSupervisors()
    fetchReviewers()
  }, [])

  // Load existing plan if planId is provided
  useEffect(() => {
    const loadExistingPlan = async () => {
      if (!planId) return
      
      console.log('Loading existing plan:', planId)
      setLoading(prev => ({ ...prev, plan: true }))
      try {
        const response = await fetch(`/api/hr/performance/plans/${planId}`)
        if (!response.ok) {
          throw new Error(`Failed to load plan: ${response.status}`)
        }
        
        const planData = await response.json()
        console.log('Loaded plan data:', planData)
        setLoadedPlanData(planData) // Store for title checks
        
        // If plan is submitted (not draft) and user is supervisor/reviewer, redirect to view page IMMEDIATELY
        // This ensures supervisors/reviewers never see the create form for submitted plans
        if (planData.status && planData.status !== 'draft' && session?.user?.id) {
          const isHR = session.user.roles?.some((r: string) => ['HR', 'ADMIN', 'HR_MANAGER', 'SUPERUSER', 'SYSTEM_ADMINISTRATOR', 'SUPER_ADMIN', 'admin'].includes(r))
            || session.user.permissions?.some((permission: string) => ['hr.full_access', 'hr.view_all_performance'].includes(permission))

          // Submitted plans stay locked until an administrator opens them again.
          if (!isHR) {
            router.push(`/hr/performance/plans/${planId}`)
            return
          }
        }
        
        // Fetch supervisor information if supervisorId exists
        let supervisorName = 'Not Assigned'
        if (planData.supervisorId) {
          try {
            const supervisorResponse = await fetch(`/api/hr/employees/${planData.supervisorId}`)
            if (supervisorResponse.ok) {
              const supervisorData = await supervisorResponse.json()
              supervisorName = `${supervisorData.firstName || ''} ${supervisorData.lastName || ''}`.trim() || 'Not Assigned'
            }
          } catch (error) {
            console.error('Error fetching supervisor:', error)
          }
        }
        
        // Map API response to form data structure
        setFormData(prev => ({
          ...prev,
          id: planData.id,
          employee: {
            ...prev.employee,
            id: planData.employeeId || '',
            name: planData.employeeName || '',
            email: planData.employeeEmail || '',
            position: planData.position || '',
            department: (typeof planData.department === 'object' && planData.department !== null ? (planData.department as any)?.name : planData.department) || '',
            manager: supervisorName,
            planPeriod: {
              startDate: planData.reviewPeriod?.startDate || planData.startDate || '',
              endDate: planData.reviewPeriod?.endDate || planData.endDate || ''
            }
          },
          planType: ['annual', 'quarterly', 'project', 'probation'].includes(String(planData.planType || '').toLowerCase())
            ? String(planData.planType).toLowerCase()
            : 'annual',
          planTitle: planData.planTitle || `Performance Plan - ${planData.employeeName}`,
          status: planData.status || 'draft',
          supervisor: planData.supervisorId || '',
          reviewerId: planData.reviewerId || '',
          planYear: planData.planYear || new Date(planData.reviewPeriod?.startDate || Date.now()).getFullYear().toString(),
          startDate: planData.startDate || planData.reviewPeriod?.startDate || '',
          endDate: planData.endDate || planData.reviewPeriod?.endDate || '',
          planPeriod: {
            startDate: planData.startDate || planData.reviewPeriod?.startDate || (planData.planPeriod && typeof planData.planPeriod === 'string' ? planData.planPeriod.split(' - ')[0]?.trim() : '') || '',
            endDate: planData.endDate || planData.reviewPeriod?.endDate || (planData.planPeriod && typeof planData.planPeriod === 'string' ? planData.planPeriod.split(' - ')[1]?.trim() : '') || ''
          },
          // Map keyResponsibilities - API now returns full structure with successIndicators
          keyResponsibilities: (() => {
            const saved = planData.keyResponsibilities || planData.deliverables || planData.performance_responsibilities;
            let src = Array.isArray(saved) ? saved.filter((item: any) => typeof item === 'string' ? item.trim().length > 0 : String(item?.description || item?.title || item?.responsibility || '').trim().length > 0) : [];
            if (src.length === 0 && planData.jobDescription?.keyResponsibilities) {
              let fromJob: any = planData.jobDescription.keyResponsibilities
              if (typeof fromJob === 'string') {
                try { fromJob = JSON.parse(fromJob) } catch { fromJob = fromJob.split('\n').map((line: string) => line.trim()).filter(Boolean) }
              }
              if (fromJob && typeof fromJob === 'object' && !Array.isArray(fromJob)) fromJob = Object.values(fromJob)
              src = Array.isArray(fromJob) ? fromJob : []
            }
            if (!Array.isArray(src) || src.length === 0) return prev.keyResponsibilities;
            return src.map((item: any, index: number) => ({
              id: item.id || `resp-${index}`,
              description: typeof item === 'string' ? item : (item.description || item.title || item.responsibility || ''),
              tasks: typeof item === 'string' ? item : (item.tasks ?? item.description ?? item.title ?? ''),
              weight: item.weight ?? 0,
              targetDate: item.targetDate || item.dueDate || '',
              status: item.status || 'not-started',
              progress: item.progress ?? 0,
              successIndicators: Array.isArray(item.successIndicators) && item.successIndicators.length > 0
                ? item.successIndicators.map((si: any, i: number) => ({
                    id: si.id || `si-${i}`,
                    indicator: si.indicator ?? si.title ?? '',
                    target: si.target ?? '',
                    measurement: si.measurement ?? ''
                  }))
                : [{ id: '1', indicator: '', target: '', measurement: '' }],
              comments: item.comments ?? ''
            }));
          })(),
          deliverables: (() => {
            const d = planData.deliverables;
            if (Array.isArray(d)) return d;
            if (d && typeof d === 'object') return Object.values(d);
            return [];
          })(),
          valueGoals: (() => {
            const v = planData.valueGoals;
            if (Array.isArray(v)) return v;
            if (v && typeof v === 'object') return Object.values(v);
            return [];
          })(),
          competencies: (() => {
            const c = planData.competencies;
            if (Array.isArray(c)) return c;
            if (c && typeof c === 'object') return Object.values(c);
            return prev.competencies || [];
          })(),
          developmentNeeds: (() => {
            const dn = planData.developmentNeeds;
            if (Array.isArray(dn)) return dn;
            if (dn && typeof dn === 'object') return Object.values(dn);
            return [];
          })(),
          comments: (() => {
            const c = planData.comments;
            if (!c) return prev.comments || { employeeComments: '', supervisorComments: '', reviewerComments: '', supervisor: [], reviewer: [] };
            const parsed = typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : c;
            return {
              employeeComments: parsed.employeeComments ?? '',
              supervisorComments: parsed.supervisorComments ?? '',
              reviewerComments: parsed.reviewerComments ?? '',
              supervisor: Array.isArray(parsed.supervisor) ? parsed.supervisor : [],
              reviewer: Array.isArray(parsed.reviewer) ? parsed.reviewer : []
            };
          })(),
          // Preload development fields from developmentNeeds/competencies if structured
          developmentObjectives: (() => {
            const dn = planData.developmentNeeds;
            if (!dn) return prev.developmentObjectives || [];
            const arr = Array.isArray(dn) ? dn : (typeof dn === 'object' ? Object.values(dn) : []);
            return arr.map((need: any) => ({
              objective: need.objective || need.area || need.title || need.need || '',
              description: need.description || '',
              competencyArea: need.competencyArea || '',
              developmentActivities: need.developmentActivities || need.activities || '',
              resources: need.resources || '',
              timeline: need.timeline || '',
              successCriteria: need.successCriteria || '',
              targetDate: need.targetDate || '',
              priority: need.priority || 'medium',
              status: need.status || 'not-started'
            }));
          })(),
          planDescription: planData.planDescription ?? prev.planDescription ?? '',
          employeeComments: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return parsed.employeeComments ?? prev.employeeComments ?? '';
          })(),
          supervisorComments: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return parsed.supervisorComments ?? prev.supervisorComments ?? '';
          })(),
          coreValuesAcknowledgment: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return parsed.coreValuesAcknowledgment || prev.coreValuesAcknowledgment || {};
          })(),
          allCoreValuesAcknowledged: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return Boolean(parsed.allCoreValuesAcknowledged);
          })(),
          careerAspirationsShortTerm: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.careerAspirationsShortTerm === 'string' ? parsed.careerAspirationsShortTerm : (prev.careerAspirationsShortTerm || '');
          })(),
          careerAspirationsLongTerm: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.careerAspirationsLongTerm === 'string' ? parsed.careerAspirationsLongTerm : (prev.careerAspirationsLongTerm || '');
          })(),
          trainingNeeds: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.trainingNeeds === 'string' ? parsed.trainingNeeds : (typeof prev.trainingNeeds === 'string' ? prev.trainingNeeds : '');
          })(),
          trainingPriority: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.trainingPriority === 'string' ? parsed.trainingPriority : (prev.trainingPriority || 'medium');
          })(),
          developmentActionPlan: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.developmentActionPlan === 'string' ? parsed.developmentActionPlan : (prev.developmentActionPlan || '');
          })(),
          developmentActionPlanTargetDate: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.developmentActionPlanTargetDate === 'string' ? parsed.developmentActionPlanTargetDate : (prev.developmentActionPlanTargetDate || '');
          })(),
          developmentSupportNeeded: (() => {
            const c = planData.comments;
            const parsed = c && typeof c === 'string' ? (() => { try { return JSON.parse(c); } catch { return {}; } })() : (c || {});
            return typeof parsed.developmentSupportNeeded === 'string' ? parsed.developmentSupportNeeded : (prev.developmentSupportNeeded || '');
          })()
        }))
        
        // Set workflow status
        setWorkflowStatus(planData.status || 'draft')
        if (planData.reviewerId) {
          ensureReviewerOption({
            userId: planData.reviewerId,
            name: planData.reviewerName || 'Assigned reviewer'
          })
        }
        
        // Load comments history
        if (planData.comments) {
          setSupervisorCommentsHistory(planData.comments.supervisor || [])
          setReviewerCommentsHistory(planData.comments.reviewer || [])
        }
        
        // Set approval status
        setSupervisorApproval(planData.supervisorApproval || 'pending')
        setReviewerApproval(planData.reviewerApproval || 'pending')
        
        // Set selectedEmployee for display (fetch full details if needed for supervisor display)
        setSelectedEmployee({
          id: planData.employeeId,
          firstName: planData.employeeName?.split(' ')[0] || '',
          lastName: planData.employeeName?.split(' ').slice(1).join(' ') || '',
          email: planData.employeeEmail,
          position: planData.position,
          department: typeof planData.department === 'object' ? (planData.department as any)?.name : planData.department,
          supervisor: supervisorName !== 'Not Assigned' ? { firstName: supervisorName.split(' ')[0], lastName: supervisorName.split(' ').slice(1).join(' ') } : null
        })
        
        console.log('Form data populated successfully')
      } catch (err) {
        console.error('Error loading plan:', err)
        setError(err instanceof Error ? err.message : 'Error loading performance plan')
      } finally {
        setLoading(prev => ({ ...prev, plan: false }))
      }
    }
    
    if (planId && session?.user?.id) {
      loadExistingPlan()
    } else if (planId && !session?.user?.id) {
      // Wait for session to load before checking redirect
      const checkSession = setInterval(() => {
        if (session?.user?.id) {
          clearInterval(checkSession)
          loadExistingPlan()
        }
      }, 100)
      return () => clearInterval(checkSession)
    }
  }, [planId, session?.user?.id, router])

  // Auto-populate current user's information when accessed from profile
  useEffect(() => {
    const autoFillCurrentUser = async () => {
      // Don't auto-fill if we're loading an existing plan
      if (planId) return
      
      if (isForCurrentUser && session?.user?.email) {
        try {
          // Fetch current user's employee details
          const response = await fetch(`/api/hr/employees/by-email/${encodeURIComponent(session.user.email)}`)
          if (response.ok) {
            const employeeData = await response.json()
            
            // Extract key responsibilities from job description
            let keyResponsibilities: any[] = []
            if (employeeData.jobDescription?.keyResponsibilities) {
              // Handle both array and object formats from Prisma JSON field
              let responsibilitiesData = employeeData.jobDescription.keyResponsibilities
              
              // If it's a string, parse it
              if (typeof responsibilitiesData === 'string') {
                try {
                  responsibilitiesData = JSON.parse(responsibilitiesData)
                } catch (e) {
                  console.error('Failed to parse keyResponsibilities string:', e)
                  responsibilitiesData = []
                }
              }
              
              // Convert object to array if needed (sometimes Prisma returns {0: {...}, 1: {...}})
              if (responsibilitiesData && typeof responsibilitiesData === 'object' && !Array.isArray(responsibilitiesData)) {
                responsibilitiesData = Object.values(responsibilitiesData)
              }
              
              // Now map the array
              if (Array.isArray(responsibilitiesData) && responsibilitiesData.length > 0) {
                keyResponsibilities = responsibilitiesData.map((resp: any, index: number) => ({
                  id: `${Date.now()}-${index}`,
                  description: typeof resp === 'string' ? resp : (resp.description || resp.title || resp.responsibility || ''),
                  tasks: typeof resp === 'string' ? resp : (resp.tasks || resp.description || resp.title || ''),
                  weight: resp.weight || 0,
                  targetDate: '',
                  status: 'not-started' as const,
                  progress: 0,
                  successIndicators: [
                    {
                      id: '1',
                      indicator: '',
                      target: '',
                      measurement: ''
                    }
                  ],
                  comments: ''
                }))
              }
            }
            
            // Get supervisor and reviewer user IDs from their employee records
            let supervisorUserId = null
            let reviewerUserId = null
            
            const supervisorRecordId = employeeData.supervisor_id || employeeData.supervisorId || employeeData.supervisor?.id
            const reviewerRecordId = employeeData.reviewer_id || employeeData.reviewerId || employeeData.reviewer?.id

            // Fetch supervisor user ID if supervisor_id exists
            if (supervisorRecordId) {
              try {
                const supervisorFromRecord = employeeData.supervisor
                if (supervisorFromRecord?.userId || supervisorFromRecord?.user?.id) {
                  supervisorUserId = supervisorFromRecord.userId || supervisorFromRecord.user.id
                }
                const supervisorResponse = supervisorUserId ? null : await fetch(`/api/hr/employees/${supervisorRecordId}`)
                if (supervisorResponse?.ok) {
                  const supervisorData = await supervisorResponse.json()
                  const supervisorEmployee = supervisorData.data || supervisorData
                  if (supervisorEmployee.userId) {
                    supervisorUserId = supervisorEmployee.userId
                  } else if (supervisorEmployee.user?.id) {
                    supervisorUserId = supervisorEmployee.user.id
                  }
                }
              } catch (error) {
                console.error('Error fetching supervisor user ID:', error)
              }
            }
            
            // Fetch reviewer user ID if reviewer_id exists
            if (reviewerRecordId) {
              try {
                const reviewerFromRecord = employeeData.reviewer
                if (reviewerFromRecord) {
                  reviewerUserId = reviewerFromRecord.userId || reviewerFromRecord.user?.id || reviewerFromRecord.id
                  ensureReviewerOption({
                    id: reviewerFromRecord.id,
                    userId: reviewerUserId,
                    name: `${reviewerFromRecord.firstName || ''} ${reviewerFromRecord.lastName || ''}`.trim() || reviewerFromRecord.email,
                    position: reviewerFromRecord.position
                  })
                }
                const reviewerResponse = reviewerUserId ? null : await fetch(`/api/hr/employees/${reviewerRecordId}`)
                if (reviewerResponse?.ok) {
                  const reviewerData = await reviewerResponse.json()
                  const reviewerEmployee = reviewerData.data || reviewerData
                if (reviewerEmployee.userId) {
                  reviewerUserId = reviewerEmployee.userId
                } else if (reviewerEmployee.user?.id) {
                  reviewerUserId = reviewerEmployee.user.id
                } else if (reviewerEmployee.id) {
                  reviewerUserId = reviewerEmployee.id
                }
                ensureReviewerOption({
                  id: reviewerEmployee.id,
                  userId: reviewerUserId,
                  name: `${reviewerEmployee.firstName || ''} ${reviewerEmployee.lastName || ''}`.trim() || reviewerEmployee.email,
                  position: reviewerEmployee.position
                })
              }
            } catch (error) {
              console.error('Error fetching reviewer user ID:', error)
            }
          }
          
          // Auto-populate the form with current user's details
            setFormData(prev => ({
              ...prev,
              employee: {
                id: employeeData.employeeId || employeeData.id || '',
                name: `${employeeData.firstName || ''} ${employeeData.lastName || ''}`.trim() || employeeData.email || '',
                email: employeeData.email || session.user.email || '',
                department: employeeData.department?.name || employeeData.department || '',
                position: employeeData.position || '',
                manager: employeeData.supervisor ? `${employeeData.supervisor.firstName || ''} ${employeeData.supervisor.lastName || ''}`.trim() : 'Not Assigned',
                planPeriod: {
                  startDate: new Date().toISOString().split('T')[0],
                  endDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().split('T')[0]
                }
              },
              supervisor: supervisorUserId || '',
              reviewerId: reviewerUserId || '',
              planTitle: prev.planTitle?.trim()
                ? prev.planTitle
                : `Annual Plan ${prev.planYear || new Date().getFullYear()} - ${(`${employeeData.firstName || ''} ${employeeData.lastName || ''}`).trim() || employeeData.email || 'Employee'}`,
              startDate: prev.startDate || `${new Date().getFullYear()}-01-01`,
              endDate: prev.endDate || `${new Date().getFullYear()}-12-31`,
              planPeriod: prev.planPeriod?.startDate ? prev.planPeriod : {
                startDate: `${new Date().getFullYear()}-01-01`,
                endDate: `${new Date().getFullYear()}-12-31`
              },
              keyResponsibilities: keyResponsibilities.length > 0 ? keyResponsibilities : [{
                id: '1',
                description: '',
                tasks: '',
                weight: 0,
                targetDate: '',
                status: 'not-started' as const,
                progress: 0,
                successIndicators: [
                  {
                    id: '1',
                    indicator: '',
                    target: '',
                    measurement: ''
                  }
                ],
                comments: ''
              }]
            }))

            // Set selected employee
            setSelectedEmployee(employeeData)

            // Disable employee selection dropdown since it's for current user
            setLoading(prev => ({ ...prev, autoFilled: true }))
          }
        } catch (error) {
          console.error('Error auto-filling current user data:', error)
          setError('Failed to load your employee information')
        }
      }
    }

    autoFillCurrentUser()
  }, [isForCurrentUser, session?.user?.email])

  const handleDeepNestedInputChange = (parentField: keyof PerformancePlanFormData, nestedField: string, childField: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [parentField]: {
        ...(prev[parentField] as any),
        [nestedField]: {
          ...(prev[parentField] as any)[nestedField],
          [childField]: value
        }
      }
    }))
  }

  const handleArrayChange = (arrayName: keyof PerformancePlanFormData, index: number, field: string, value: any) => {
    if (arrayName === 'keyResponsibilities' && field === 'description') {
      clearIssue(`keyResponsibilities[${index}].description`)
      clearIssue('keyResponsibilities')
    }
    setFormData(prev => ({
      ...prev,
      [arrayName]: (prev[arrayName] as any[]).map((item, i) => 
        i === index ? { ...item, [field]: value } : item
      )
    }))
  }

  const addArrayItem = (arrayName: keyof PerformancePlanFormData, template: any) => {
    setFormData(prev => ({
      ...prev,
      [arrayName]: [...(prev[arrayName] as any[]), template]
    }))
  }

  const removeArrayItem = (arrayName: keyof PerformancePlanFormData, index: number) => {
    setFormData(prev => ({
      ...prev,
      [arrayName]: (prev[arrayName] as any[]).filter((_, i) => i !== index)
    }))
  }

  const handleNext = () => {
    const skipped = collectPlanIssues(formData).filter((issue) => issue.step === currentStep)
    if (skipped.length > 0) {
      setFieldIssues((current) => {
        const remaining = current.filter((issue) => issue.step !== currentStep)
        return [...skipped, ...remaining]
      })
    }
    if (currentStep < performancePlanSteps.length) {
      setCurrentStep(currentStep + 1)
    }
  }

  const handlePrevious = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1)
    }
  }

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSavingDraft, setIsSavingDraft] = useState(false)

  const handleSubmit = async () => {
    const issues = collectPlanIssues(formData)
    if (issues.length > 0) {
      setFieldIssues(issues)
      setError(null)
      goToIssue(issues[0])
      return
    }
    setIsSubmitting(true)
    try {
      const response = await fetch('/api/hr/plans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          formData: {
            ...formData,
            status: 'submitted',
            startDate: formData.startDate || formData.planPeriod?.startDate || '',
            endDate: formData.endDate || formData.planPeriod?.endDate || ''
          },
          isDraft: false
        })
      })

      const result = await response.json()

      if (response.ok) {
        // API may return redirectToExistingDraft - redirect to edit
        if (result.redirectToExistingDraft && result.existingPlanId) {
          router.replace(`/hr/performance/plans/create?planId=${result.existingPlanId}&edit=true`)
          alert('You have an existing draft. Redirecting to continue editing.')
          return
        }
        
        // Clear localStorage on successful submit
        if (formData.id) {
          localStorage.removeItem(`plan-draft-${formData.id}`)
        }
        localStorage.removeItem('plan-draft-temp')
        
        // Success - redirect to plans page
        router.push("/hr/performance/plans?tab=my-plans")
      } else {
        // Handle different error types
        if (response.status === 401) {
          alert('Authentication required. Please log in to create performance plans. Visit /auth/signin to authenticate.')
        } else if (response.status === 400 && result.errors) {
          const issuesFromServer = (result.errors as { field: string; message: string }[]).map((item) => {
            const target = fieldTarget(item.field)
            return { field: item.field, message: item.message, step: target.step, elementId: target.elementId }
          })
          setFieldIssues(issuesFromServer)
          setError(null)
          if (issuesFromServer[0]) goToIssue(issuesFromServer[0])
        } else {
          const errorMsg = result.message || result.error || 'Failed to submit performance plan'
          alert(errorMsg)
          setError(errorMsg)
        }
      }
    } catch (error) {
      console.error('Error submitting performance plan:', error)
      alert('An error occurred while submitting the performance plan. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSaveDraft = async (showAlert = true) => {
    setIsSavingDraft(true)
    try {
      // Always use POST to /api/hr/plans - it handles both create and update based on formData.id
      const response = await fetch('/api/hr/plans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          formData: {
            ...formData,
            startDate: formData.startDate || formData.planPeriod?.startDate || '',
            endDate: formData.endDate || formData.planPeriod?.endDate || ''
          },
          isDraft: true,
          preserveStatus: isPlanAdmin && Boolean(formData.status && formData.status !== 'draft')
        })
      })

      const result = await response.json()

      if (response.ok) {
        // API may return redirectToExistingDraft when user has existing draft - prevent data loss
        if (result.redirectToExistingDraft && result.existingPlanId) {
          router.replace(`/hr/performance/plans/create?planId=${result.existingPlanId}&edit=true`)
          if (showAlert) {
            alert('You have an existing draft. Redirecting to continue editing.')
          }
          return
        }
        
        // Update formData with the returned plan ID if it's a new plan
        if (result.plan?.id && !formData.id) {
          setFormData(prev => ({ ...prev, id: result.plan.id }))
          // Update URL with plan ID for future saves
          const newUrl = new URL(window.location.href)
          newUrl.searchParams.set('planId', result.plan.id)
          newUrl.searchParams.set('edit', 'true')
          window.history.replaceState({}, '', newUrl.toString())
        }
        
        // Save to localStorage as backup with timestamp
        const draftToSave = { ...formData, id: result.plan?.id || formData.id, lastSaved: Date.now() }
        const storageKey = result.plan?.id || formData.id ? `plan-draft-${result.plan?.id || formData.id}` : 'plan-draft-temp'
        localStorage.setItem(storageKey, JSON.stringify(draftToSave))
        
        if (showAlert) {
          alert(result.message || 'Draft saved successfully!')
        }
      } else {
        // Handle different error types
        if (response.status === 401) {
          alert('Authentication required. Please log in to save drafts. Visit /auth/signin to authenticate.')
        } else {
          alert(result.error || result.message || 'Failed to save draft')
        }
      }
    } catch (error) {
      console.error('Error saving draft:', error)
      // Save to localStorage even on error as backup
      const draftToSave = { ...formData, lastSaved: Date.now() }
      const storageKey = formData.id ? `plan-draft-${formData.id}` : 'plan-draft-temp'
      localStorage.setItem(storageKey, JSON.stringify(draftToSave))
      
      if (showAlert) {
        alert('An error occurred while saving the draft. Data has been saved locally as backup.')
      }
    } finally {
      setIsSavingDraft(false)
    }
  }

  // Auto-save functionality with debouncing (only for drafts, not on initial load)
  useEffect(() => {
    // Don't auto-save on initial mount, when loading existing plan, or during submit/save
    if (!formData.id && !planId) {
      return
    }
    
    if (isSubmitting || isSavingDraft) {
      return
    }
    
    // Debounce auto-save - wait 3 seconds after user stops typing
    const autoSaveTimer = setTimeout(() => {
      // Only auto-save if form has been modified (has meaningful data) and is draft
      const hasData = formData.planTitle || 
                     (formData.keyResponsibilities && Array.isArray(formData.keyResponsibilities) && formData.keyResponsibilities.length > 0) || 
                     (formData.valueGoals && Array.isArray(formData.valueGoals) && formData.valueGoals.length > 0) ||
                     formData.employee?.id ||
                     formData.startDate ||
                     formData.endDate
      
      const isDraftStatus = formData.status === 'draft' || !formData.status
      
      if (hasData && isDraftStatus) {
        console.log('Auto-saving draft...', { planId: formData.id || planId })
        handleSaveDraft(false) // Don't show alert for auto-save
      }
    }, 3000) // 3 second delay
    
    return () => clearTimeout(autoSaveTimer)
  }, [formData.planTitle, formData.keyResponsibilities, formData.valueGoals, formData.employee, formData.startDate, formData.endDate, formData.competencies, formData.developmentNeeds, formData.developmentObjectives, formData.status, formData.id, planId])

  // Restore from localStorage on mount (if not loading existing plan)
  useEffect(() => {
    if (!planId && session?.user?.id) {
      const savedDraft = localStorage.getItem('plan-draft-temp')
      if (savedDraft) {
        try {
          const parsed = JSON.parse(savedDraft)
          // Only restore if draft is less than 7 days old
          if (parsed.lastSaved && (Date.now() - parsed.lastSaved < 7 * 24 * 60 * 60 * 1000)) {
            setFormData(prev => ({ ...prev, ...parsed, lastSaved: undefined }))
            console.log('Restored draft from localStorage')
          } else {
            localStorage.removeItem('plan-draft-temp')
          }
        } catch (e) {
          console.error('Error restoring draft from localStorage:', e)
          localStorage.removeItem('plan-draft-temp')
        }
      }
      
      // Also check for plan-draft-{id} - user may have saved draft with ID but navigated without it in URL
      const draftKeys = Object.keys(localStorage).filter(k => k.startsWith('plan-draft-') && k !== 'plan-draft-temp')
      for (const key of draftKeys) {
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || '{}')
          if (parsed.id && parsed.lastSaved && (Date.now() - parsed.lastSaved < 7 * 24 * 60 * 60 * 1000)) {
            // Redirect to edit this draft - prevents overwriting with empty form
            router.replace(`/hr/performance/plans/create?planId=${parsed.id}&edit=true`)
            return
          }
        } catch { /* ignore */ }
      }
    }
  }, [planId, session?.user?.id])

  // Check for existing draft on server when creating new (no planId) for self - redirect to prevent data loss
  useEffect(() => {
    const checkExistingDraft = async () => {
      if (planId || !session?.user?.email || !isForCurrentUser) return
      try {
        const currentYear = new Date().getFullYear()
        const response = await fetch(`/api/employee/performance/plans?year=${currentYear}`)
        if (!response.ok) return
        const plans = await response.json()
        const planList = Array.isArray(plans) ? plans : (plans?.plans || plans?.data || [])
        const myDraft = planList.find((p: any) => p.status === 'draft')
        if (myDraft?.id) {
          console.log('Found existing draft, redirecting to edit:', myDraft.id)
          router.replace(`/hr/performance/plans/create?planId=${myDraft.id}&edit=true`)
        }
      } catch (e) {
        console.error('Error checking existing draft:', e)
      }
    }
    checkExistingDraft()
  }, [planId, session?.user?.email, isForCurrentUser])

  // Workflow action handlers
  const handleWorkflowAction = async (action: 'comment' | 'request_changes' | 'approve' | 'final_approve', role: 'supervisor' | 'reviewer') => {
    if (!formData.id) {
      alert('Please save the performance plan first before submitting for review.')
      return
    }

    const comment = role === 'supervisor' ? currentSupervisorComment : currentReviewerComment
    
    if (!comment && action !== 'approve' && action !== 'final_approve') {
      alert('Please enter a comment.')
      return
    }

    if (action === 'request_changes' && !comment) {
      alert('Please provide feedback when requesting changes.')
      return
    }

    setSubmittingWorkflow(true)
    try {
      const response = await fetch(`/api/hr/performance/plans/${formData.id}/workflow`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action,
          comment,
          role
        })
      })

      if (!response.ok) {
        throw new Error('Failed to process workflow action')
      }

      const result = await response.json()
      
      // Update local state
      if (result.plan.comments) {
        if (role === 'supervisor' && result.plan.comments.supervisor) {
          setSupervisorCommentsHistory(result.plan.comments.supervisor)
        } else if (role === 'reviewer' && result.plan.comments.reviewer) {
          setReviewerCommentsHistory(result.plan.comments.reviewer)
        }
      }
      
      setWorkflowStatus(result.plan.status)
      
      // Clear current comment
      if (role === 'supervisor') {
        setCurrentSupervisorComment('')
      } else {
        setCurrentReviewerComment('')
      }

      // Show success message
      let message = ''
      switch (action) {
        case 'request_changes':
          message = 'Changes requested. Employee will be notified to revise the plan.'
          break
        case 'approve':
          message = 'Plan approved and forwarded to final reviewer.'
          break
        case 'final_approve':
          message = 'Plan has been given final approval!'
          break
        case 'comment':
          message = 'Comment added successfully.'
          break
      }
      alert(message)

    } catch (error) {
      console.error('Error processing workflow action:', error)
      alert('An error occurred. Please try again.')
    } finally {
      setSubmittingWorkflow(false)
    }
  }

  // Fetch workflow history
  const fetchWorkflowHistory = async (planId: string) => {
    try {
      const response = await fetch(`/api/hr/performance/plans/${planId}/workflow`)
      if (response.ok) {
        const result = await response.json()
        if (result.workflow) {
          setSupervisorCommentsHistory(result.workflow.supervisorComments || [])
          setReviewerCommentsHistory(result.workflow.reviewerComments || [])
          setWorkflowStatus(result.workflow.status || 'draft')
        }
      }
    } catch (error) {
      console.error('Error fetching workflow history:', error)
    }
  }

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <div className="space-y-8">

            <div className="bg-gradient-to-br from-white via-orange-25 to-white p-8 rounded-2xl shadow-lg border border-orange-100">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-orange-400 to-red-500 rounded-full mr-2"></div>
                    Select Employee <span className="text-red-600">*</span>
                  </label>
                  {isForCurrentUser ? (
                    <input
                      id="plan-employee"
                      type="text"
                      value={formData.employee.name || 'Loading your information...'}
                      readOnly
                      className={fieldIsMissing('plan-employee') ? requiredInputClass('plan-employee') : 'w-full px-4 py-3 border-2 border-green-200 rounded-xl bg-green-50 text-gray-700 shadow-sm cursor-not-allowed'}
                    />
                  ) : (
                    <select
                      id="plan-employee"
                      value={selectedEmployee?.id || ''}
                      onChange={(e) => {
                        clearIssue('employee')
                        handleEmployeeSelect(e.target.value)
                      }}
                      className={requiredInputClass('plan-employee')}
                      disabled={loading.employees}
                    >
                      <option value="">
                        {loading.employees ? 'Loading employees...' : 'Choose an employee'}
                      </option>
                      {employees.map((employee) => (
                        <option key={employee.id} value={employee.id}>
                          {employee.name} - {employee.position} ({employee.department?.name || employee.department || 'No Department'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                
                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-blue-400 to-indigo-500 rounded-full mr-2"></div>
                    Employee ID
                  </label>
                  <input
                    type="text"
                    value={formData.employee.id}
                    readOnly
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl bg-gradient-to-r from-gray-50 to-gray-100 focus:outline-none shadow-sm"
                    placeholder="Auto-filled when employee is selected"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-green-400 to-emerald-500 rounded-full mr-2"></div>
                    Employee Name
                  </label>
                  <input
                    type="text"
                    value={formData.employee.name}
                    readOnly
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl bg-gradient-to-r from-gray-50 to-gray-100 focus:outline-none shadow-sm"
                    placeholder="Auto-filled when employee is selected"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-purple-400 to-pink-500 rounded-full mr-2"></div>
                    Position/Job Title
                  </label>
                  <input
                    type="text"
                    value={formData.employee.position}
                    readOnly
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl bg-gradient-to-r from-gray-50 to-gray-100 focus:outline-none shadow-sm"
                    placeholder="Auto-filled when employee is selected"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-teal-400 to-cyan-500 rounded-full mr-2"></div>
                    Department
                  </label>
                  <input
                    type="text"
                    value={formData.employee.department}
                    readOnly
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl bg-gradient-to-r from-gray-50 to-gray-100 focus:outline-none shadow-sm"
                    placeholder="Auto-filled when employee is selected"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-indigo-400 to-purple-500 rounded-full mr-2"></div>
                    Direct Supervisor
                  </label>
                  <input
                    type="text"
                    value={
                      selectedEmployee?.supervisor 
                        ? `${selectedEmployee.supervisor.firstName || ''} ${selectedEmployee.supervisor.lastName || ''}`.trim() 
                        : formData.employee.manager || 'No supervisor assigned'
                    }
                    readOnly
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl bg-gradient-to-r from-gray-50 to-gray-100 focus:outline-none shadow-sm"
                    placeholder="Auto-filled when employee is selected"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-pink-400 to-rose-500 rounded-full mr-2"></div>
                    Performance Reviewer <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="plan-reviewer"
                    value={formData.reviewerId}
                    onChange={(e) => handleInputChange("reviewerId", e.target.value)}
                    className={requiredInputClass('plan-reviewer')}
                    disabled={loading.reviewers}
                  >
                    <option value="">
                      {loading.reviewers ? 'Loading reviewers...' : 'Select a performance reviewer'}
                    </option>
                    {reviewers.map((reviewer) => (
                      <option key={reviewer.userId || reviewer.id} value={reviewer.userId || reviewer.id}>
                        {reviewer.name} - {reviewer.position || 'Reviewer'}
                      </option>
                    ))}
                  </select>
                  {formData.reviewerId && (
                    <p className="mt-2 text-sm text-gray-600">
                      The selected reviewer will conduct the final performance assessment
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-amber-400 to-orange-500 rounded-full mr-2"></div>
                    Plan Year <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="plan-year"
                    value={formData.planYear}
                    onChange={(e) => handleInputChange("planYear", e.target.value)}
                    className={requiredInputClass('plan-year')}
                >
                  {(() => {
                    const currentYear = new Date().getFullYear();
                    const selectedYear = parseInt(String(formData.planYear || currentYear), 10)
                    const firstYear = Math.min(currentYear, Number.isNaN(selectedYear) ? currentYear : selectedYear)
                    const years = [];
                    for (let year = firstYear; year <= currentYear + 20; year++) {
                      years.push(
                        <option key={year} value={year.toString()}>
                          {year} {year === currentYear ? '(Current Year)' : ''}
                        </option>
                      );
                    }
                    return years;
                    })()}
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-br from-white via-blue-25 to-white p-8 rounded-2xl shadow-lg border border-blue-100 mt-8">
              <div className="flex items-center mb-6">
                <div className="w-8 h-8 bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full flex items-center justify-center mr-3">
                  <span className="text-white text-sm font-bold">📅</span>
                </div>
                <h3 className="text-xl font-bold text-gray-900">Plan Period</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="md:col-span-3">
                  <label htmlFor="plan-title" className={`block text-sm font-semibold mb-3 flex items-center ${fieldIsMissing('plan-title') ? 'text-red-700' : 'text-gray-800'}`}>
                    <div className="w-2 h-2 bg-gradient-to-r from-orange-400 to-red-500 rounded-full mr-2"></div>
                    Plan Title <span className="text-red-600 ml-1">*</span>
                  </label>
                  <input
                    id="plan-title"
                    type="text"
                    value={formData.planTitle}
                    onChange={(e) => handleInputChange('planTitle', e.target.value)}
                    className={requiredInputClass('plan-title')}
                    placeholder="Annual Plan 2026 - Employee name"
                  />
                  {fieldIsMissing('plan-title') && (
                    <p className="mt-2 text-sm text-red-600">Plan title is required before this plan can be submitted.</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-emerald-400 to-teal-500 rounded-full mr-2"></div>
                    Plan Type
                  </label>
                  <select
                    value={formData.planType}
                    onChange={(e) => handleInputChange("planType", e.target.value)}
                    className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm"
                  >
                    <option value="annual">Annual Plan</option>
                    <option value="quarterly">Quarterly Plan</option>
                    <option value="project">Project-Based Plan</option>
                    <option value="probation">Probation Plan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-green-400 to-emerald-500 rounded-full mr-2"></div>
                    Start Date <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="plan-start-date"
                    type="date"
                    min={`${formData.planYear || new Date().getFullYear()}-01-01`}
                    max={`${formData.planYear || new Date().getFullYear()}-12-31`}
                    value={dateInputValue(formData.startDate || formData.planPeriod?.startDate)}
                    onChange={(e) => {
                      const startDate = e.target.value
                      clearIssue('startDate')
                      setFormData((prev) => ({
                        ...prev,
                        startDate,
                        planPeriod: { ...(prev.planPeriod || {}), startDate, endDate: prev.planPeriod?.endDate || prev.endDate || '' }
                      }))
                    }}
                    className={requiredInputClass('plan-start-date')}
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                    <div className="w-2 h-2 bg-gradient-to-r from-red-400 to-pink-500 rounded-full mr-2"></div>
                    End Date <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="plan-end-date"
                    type="date"
                    min={`${formData.planYear || new Date().getFullYear()}-01-01`}
                    max={`${formData.planYear || new Date().getFullYear()}-12-31`}
                    value={dateInputValue(formData.endDate || formData.planPeriod?.endDate)}
                    onChange={(e) => {
                      const endDate = e.target.value
                      clearIssue('endDate')
                      setFormData((prev) => ({
                        ...prev,
                        endDate,
                        planPeriod: { ...(prev.planPeriod || {}), startDate: prev.planPeriod?.startDate || prev.startDate || '', endDate }
                      }))
                    }}
                    className={requiredInputClass('plan-end-date')}
                  />
                </div>
              </div>
              <p className="mt-4 text-sm text-gray-600">
                The period can be any dates in the plan year, including dates earlier this year. For a 2026 annual plan, 05/01/2026 to 12/31/2026 is allowed.
              </p>
            </div>
          </div>
        )

      case 2:
        return (
          <div className="space-y-8">
            <div className="bg-gradient-to-r from-orange-50 via-orange-100 to-red-50 p-8 rounded-2xl shadow-lg border border-orange-200">
              <div className="flex items-center mb-4">
                <div className="w-10 h-10 bg-gradient-to-r from-orange-500 to-red-600 rounded-full flex items-center justify-center mr-4">
                  <span className="text-white text-lg font-bold">📋</span>
                </div>
                <h3 className="text-2xl font-bold text-orange-900">Key Responsibilities</h3>
              </div>
              <p className="text-orange-800 text-lg leading-relaxed">Define key responsibilities and performance areas from your job description.</p>
            </div>

            <div className="bg-gradient-to-br from-white via-gray-25 to-white p-8 rounded-2xl shadow-lg border border-gray-100">
              <div className="flex justify-between items-center mb-8">
                <div className="flex items-center">
                  <div className="w-8 h-8 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center mr-3">
                    <span className="text-white text-sm font-bold">📌</span>
                  </div>
                  <h3 className="text-xl font-bold text-gray-900">Responsibilities</h3>
                </div>
                <button
                  onClick={() => addArrayItem("keyResponsibilities", {
                    id: Date.now().toString(),
                    description: "",
                    tasks: "",
                    weight: 0,
                    targetDate: "",
                    status: "not-started",
                  progress: 0,
                    successIndicators: [
                      {
                        id: '1',
                        indicator: '',
                        target: '',
                        measurement: ''
                      }
                    ],
                  comments: ""
                  })}
                  className="inline-flex items-center px-6 py-3 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-xl hover:from-orange-600 hover:to-red-600 transform hover:scale-105 transition-all duration-300 shadow-lg hover:shadow-xl font-semibold"
                >
                  <PlusIcon className="h-5 w-5 mr-2" />
                  Add Responsibility
                </button>
              </div>
            </div>

              {formData.keyResponsibilities.map((responsibility, index) => (
                <div key={index} className="bg-gradient-to-br from-white via-blue-25 to-purple-25 border-2 border-gray-200 rounded-2xl p-8 space-y-6 shadow-lg hover:shadow-xl transition-all duration-300">
                  <div className="flex justify-between items-start">
                    <div className="flex items-center">
                      <div className="w-8 h-8 bg-gradient-to-r from-purple-500 to-pink-500 rounded-full flex items-center justify-center mr-3">
                        <span className="text-white text-sm font-bold">{index + 1}</span>
                      </div>
                      <h4 className="text-xl font-bold text-gray-900">Responsibility {index + 1}</h4>
                    </div>
                    {formData.keyResponsibilities.length > 1 && (
                      <button
                        onClick={() => removeArrayItem("keyResponsibilities", index)}
                        className="text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded-lg transition-all duration-300"
                      >
                        <TrashIcon className="h-5 w-5" />
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                      <div className="w-2 h-2 bg-gradient-to-r from-blue-400 to-indigo-500 rounded-full mr-2"></div>
                      Responsibility Description <span className="text-red-600">*</span>
                    </label>
                    <textarea
                      id={`plan-responsibility-${index}`}
                      value={responsibility.description}
                      onChange={(e) => handleArrayChange("keyResponsibilities", index, "description", e.target.value)}
                      rows={2}
                      className={`${requiredInputClass(`plan-responsibility-${index}`)} resize-none`}
                      placeholder="Enter responsibility description..."
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                      <div className="w-2 h-2 bg-gradient-to-r from-green-400 to-emerald-500 rounded-full mr-2"></div>
                      Tasks / Activities
                    </label>
                    <textarea
                      value={responsibility.tasks}
                      onChange={(e) => handleArrayChange("keyResponsibilities", index, "tasks", e.target.value)}
                      rows={3}
                      className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm resize-none"
                      placeholder="List specific tasks and activities for this responsibility..."
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                      <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                        <div className="w-2 h-2 bg-gradient-to-r from-yellow-400 to-orange-500 rounded-full mr-2"></div>
                        Weight (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={responsibility.weight}
                        onChange={(e) => handleArrayChange("keyResponsibilities", index, "weight", parseInt(e.target.value) || 0)}
                        className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm"
                        placeholder="0-100"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                        <div className="w-2 h-2 bg-gradient-to-r from-purple-400 to-pink-500 rounded-full mr-2"></div>
                        Target Date
                      </label>
                      <input
                        type="date"
                        value={responsibility.targetDate}
                        onChange={(e) => handleArrayChange("keyResponsibilities", index, "targetDate", e.target.value)}
                        className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                        <div className="w-2 h-2 bg-gradient-to-r from-teal-400 to-cyan-500 rounded-full mr-2"></div>
                        Status
                      </label>
                      <select
                        value={responsibility.status}
                        onChange={(e) => handleArrayChange("keyResponsibilities", index, "status", e.target.value)}
                        className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm"
                      >
                        <option value="not-started">Not Started</option>
                        <option value="in-progress">In Progress</option>
                        <option value="on-hold">On Hold</option>
                        <option value="completed">Completed</option>
                      </select>
                    </div>
                  </div>

                  {/* Success Indicators */}
                  <div className="border-t-2 border-gray-200 pt-6">
                    <div className="flex justify-between items-center mb-4">
                      <label className="block text-sm font-semibold text-gray-800 flex items-center">
                        <div className="w-2 h-2 bg-gradient-to-r from-green-400 to-teal-500 rounded-full mr-2"></div>
                        Success Indicators for this Responsibility
                    </label>
              <button
                        onClick={() => {
                          const updatedResponsibilities = [...formData.keyResponsibilities]
                          updatedResponsibilities[index].successIndicators.push({
                            id: Date.now().toString(),
                            indicator: '',
                            target: '',
                            measurement: ''
                          })
                          setFormData(prev => ({ ...prev, keyResponsibilities: updatedResponsibilities }))
                        }}
                        className="inline-flex items-center px-3 py-1 bg-green-500 text-white rounded-lg hover:bg-green-600 text-sm font-semibold"
              >
                <PlusIcon className="h-4 w-4 mr-1" />
                        Add Indicator
              </button>
            </div>

                    {responsibility.successIndicators.map((indicator: any, indicatorIndex: number) => (
                      <div key={indicatorIndex} className="bg-green-50 border border-green-200 rounded-lg p-4 mb-3">
                        <div className="flex justify-between items-start mb-3">
                          <span className="text-sm font-semibold text-green-800">Indicator {indicatorIndex + 1}</span>
                          {responsibility.successIndicators.length > 1 && (
                    <button
                              onClick={() => {
                                const updatedResponsibilities = [...formData.keyResponsibilities]
                                updatedResponsibilities[index].successIndicators.splice(indicatorIndex, 1)
                                setFormData(prev => ({ ...prev, keyResponsibilities: updatedResponsibilities }))
                              }}
                              className="text-red-500 hover:text-red-700"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  )}
                </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Indicator Name</label>
                    <input
                      type="text"
                              value={indicator.indicator}
                              onChange={(e) => {
                                const updatedResponsibilities = [...formData.keyResponsibilities]
                                updatedResponsibilities[index].successIndicators[indicatorIndex].indicator = e.target.value
                                setFormData(prev => ({ ...prev, keyResponsibilities: updatedResponsibilities }))
                              }}
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                              placeholder="e.g., Customer Satisfaction"
                    />
                  </div>
                  <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Target Value</label>
                    <input
                      type="text"
                              value={indicator.target}
                              onChange={(e) => {
                                const updatedResponsibilities = [...formData.keyResponsibilities]
                                updatedResponsibilities[index].successIndicators[indicatorIndex].target = e.target.value
                                setFormData(prev => ({ ...prev, keyResponsibilities: updatedResponsibilities }))
                              }}
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                              placeholder="e.g., 95% or 50 units"
                    />
                  </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Measurement Method</label>
                            <input
                              type="text"
                              value={indicator.measurement}
                              onChange={(e) => {
                                const updatedResponsibilities = [...formData.keyResponsibilities]
                                updatedResponsibilities[index].successIndicators[indicatorIndex].measurement = e.target.value
                                setFormData(prev => ({ ...prev, keyResponsibilities: updatedResponsibilities }))
                              }}
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                              placeholder="e.g., Monthly survey"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                </div>

                <div>
                    <label className="block text-sm font-semibold text-gray-800 mb-3 flex items-center">
                      <div className="w-2 h-2 bg-gradient-to-r from-indigo-400 to-purple-500 rounded-full mr-2"></div>
                      Additional Comments
                  </label>
                  <textarea
                      value={responsibility.comments}
                      onChange={(e) => handleArrayChange("keyResponsibilities", index, "comments", e.target.value)}
                    rows={2}
                      className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent hover:border-orange-300 transition-all duration-300 bg-white/80 backdrop-blur-sm shadow-sm resize-none"
                      placeholder="Any additional comments or notes..."
                  />
                </div>

                  <div className="flex items-center space-x-4 pt-4 border-t border-gray-200">
                    <span className={`px-4 py-2 rounded-xl text-sm font-semibold shadow-sm bg-purple-100 text-purple-800 border-purple-300`}>
                      Weight: {responsibility.weight}%
                    </span>
                    <span className={`px-4 py-2 rounded-xl text-sm font-semibold shadow-sm ${getStatusColor(responsibility.status)}`}>
                      {responsibility.status.replace('-', ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
        );

      case 3:
        return (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-green-50 via-teal-50 to-green-50 p-8 rounded-2xl shadow-lg border border-green-200">
              <div className="flex items-center mb-4">
                <div className="w-10 h-10 bg-gradient-to-r from-green-500 to-teal-600 rounded-full flex items-center justify-center mr-4">
                  <span className="text-white text-lg font-bold">✓</span>
                </div>
                <h3 className="text-2xl font-bold text-green-900">Success Indicators Summary</h3>
              </div>
              <p className="text-green-800 text-lg leading-relaxed">Review all success indicators defined for your key responsibilities.</p>
                  </div>

            <div className="bg-white border-2 border-gray-200 rounded-2xl p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">All Success Indicators by Responsibility</h3>
              <p className="text-sm text-gray-600 mb-6">These indicators were defined in Step 2 for each key responsibility.</p>

              {formData.keyResponsibilities.map((responsibility, respIndex) => (
                <div key={respIndex} className="mb-6 border-2 border-gray-200 rounded-xl p-6 bg-gradient-to-r from-white to-gray-50">
                  <div className="mb-4">
                    <h4 className="text-lg font-bold text-gray-900 mb-2">
                      Responsibility {respIndex + 1}: {responsibility.description || 'Untitled'}
                    </h4>
                    <p className="text-sm text-gray-600 mb-2">
                      <span className="font-semibold">Weight:</span> {responsibility.weight}% | 
                      <span className="font-semibold ml-2">Status:</span> {responsibility.status.replace('-', ' ')}
                    </p>
                    {responsibility.tasks && (
                      <p className="text-sm text-gray-700 italic">
                        <span className="font-semibold">Tasks:</span> {responsibility.tasks}
                      </p>
                    )}
                  </div>

                  {responsibility.successIndicators && responsibility.successIndicators.length > 0 ? (
                    <div className="space-y-3">
                      <h5 className="text-sm font-semibold text-green-800 mb-3">Success Indicators:</h5>
                      {responsibility.successIndicators.map((indicator: any, indIndex: number) => (
                        <div key={indIndex} className="bg-green-50 border border-green-200 rounded-lg p-4">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                              <p className="text-xs font-semibold text-gray-600 mb-1">Indicator</p>
                              <p className="text-sm text-gray-900">{indicator.indicator || 'Not specified'}</p>
                  </div>
                            <div>
                              <p className="text-xs font-semibold text-gray-600 mb-1">Target</p>
                              <p className="text-sm text-gray-900">{indicator.target || 'Not specified'}</p>
                </div>
                            <div>
                              <p className="text-xs font-semibold text-gray-600 mb-1">Measurement Method</p>
                              <p className="text-sm text-gray-900">{indicator.measurement || 'Not specified'}</p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500 italic">No success indicators defined for this responsibility.</p>
                  )}
              </div>
            ))}

              {formData.keyResponsibilities.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  <p>No key responsibilities defined yet. Please go back to Step 2 to add responsibilities.</p>
                </div>
              )}

              <div className="mt-6 bg-blue-50 p-4 rounded-lg border border-blue-200">
                <h4 className="font-semibold text-blue-900 mb-2">Summary</h4>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-blue-700">Total Responsibilities: <span className="font-bold">{formData.keyResponsibilities.length}</span></p>
                  </div>
                  <div>
                    <p className="text-blue-700">Total Indicators: <span className="font-bold">
                      {formData.keyResponsibilities.reduce((sum, resp) => sum + (resp.successIndicators?.length || 0), 0)}
                    </span></p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )

      case 4:
        const coreValues = [
          {
            name: "Teamwork",
            description: "Working collaboratively with others to achieve common goals and support team success.",
            icon: "👥"
          },
          {
            name: "Responsiveness and Effectiveness",
            description: "Acting promptly and efficiently to meet stakeholder needs and deliver quality results.",
            icon: "⚡"
          },
          {
            name: "Accountability",
            description: "Taking ownership of responsibilities and being answerable for actions and outcomes.",
            icon: "✓"
          },
          {
            name: "Professionalism and Integrity",
            description: "Maintaining high ethical standards, honesty, and professional conduct in all interactions.",
            icon: "🎯"
          },
          {
            name: "Innovation",
            description: "Embracing creativity and new ideas to improve processes, services, and outcomes.",
            icon: "💡"
          }
        ]

        return (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-indigo-50 via-purple-50 to-pink-50 p-6 rounded-xl border-l-4 border-indigo-500">
              <h3 className="text-2xl font-bold text-indigo-900 mb-2">SAYWHAT Core Values</h3>
              <p className="text-indigo-700 text-lg">Review and acknowledge your understanding of our organizational core values.</p>
            </div>

            <div className="space-y-4">
              {coreValues.map((value, index) => (
                <div key={index} className="border-2 border-gray-200 rounded-xl p-6 hover:border-indigo-300 transition-all duration-200 bg-gradient-to-r from-white to-gray-50">
                  <div className="flex items-start space-x-4">
                    <div className="flex-shrink-0">
                      <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center shadow-lg">
                        <span className="text-2xl">{value.icon}</span>
                      </div>
                    </div>
                    
                    <div className="flex-grow">
                      <h4 className="text-xl font-bold text-gray-900 mb-2">{value.name}</h4>
                      <p className="text-gray-700 mb-4 leading-relaxed">{value.description}</p>
                      
                      <label className="flex items-center space-x-3 cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={formData.coreValuesAcknowledgment?.[index] || false}
                          onChange={(e) => {
                            const newAcknowledgments = {...(formData.coreValuesAcknowledgment || {})}
                            newAcknowledgments[index] = e.target.checked
                            handleInputChange('coreValuesAcknowledgment', newAcknowledgments)
                          }}
                          className="w-5 h-5 text-indigo-600 border-2 border-gray-300 rounded focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 cursor-pointer"
                        />
                        <span className="text-sm font-medium text-gray-700 group-hover:text-indigo-600 transition-colors">
                          I understand and commit to upholding this core value
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Overall Acknowledgment */}
            <div className="bg-gradient-to-r from-orange-50 to-red-50 border-2 border-orange-200 rounded-xl p-6 mt-6">
              <div className="flex items-start space-x-4">
                <div className="flex-shrink-0">
                  <div className="w-10 h-10 bg-gradient-to-br from-orange-500 to-red-600 rounded-lg flex items-center justify-center">
                    <span className="text-white font-bold text-xl">✓</span>
                  </div>
                </div>
                <div className="flex-grow">
                  <label className="flex items-start space-x-3 cursor-pointer group">
                    <input
                      type="checkbox"
                      checked={formData.allCoreValuesAcknowledged || false}
                      onChange={(e) => handleInputChange('allCoreValuesAcknowledged', e.target.checked)}
                      className="mt-1 w-5 h-5 text-orange-600 border-2 border-gray-300 rounded focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 cursor-pointer"
                    />
                    <span className="text-sm font-semibold text-gray-800 group-hover:text-orange-600 transition-colors">
                      I acknowledge that I have read, understood, and commit to demonstrating all five SAYWHAT Core Values in my daily work and interactions. I understand that these values are fundamental to our organizational culture and success.
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )

      case 5:
        return (
          <div className="space-y-6">
            <div className="bg-purple-50 p-4 rounded-lg">
              <h3 className="text-lg font-semibold text-purple-900 mb-2">Development Objectives</h3>
              <p className="text-purple-700">Plan professional growth opportunities and skill development initiatives.</p>
            </div>

            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-900">Development Areas</h3>
              <button
                onClick={() => addArrayItem("developmentObjectives", {
                  objective: "",
                  description: "",
                  competencyArea: "",
                  developmentActivities: "",
                  resources: "",
                  timeline: "",
                  successCriteria: ""
                })}
                className="inline-flex items-center px-3 py-1 bg-purple-600 text-white rounded-md hover:bg-purple-700"
              >
                <PlusIcon className="h-4 w-4 mr-1" />
                Add Objective
              </button>
            </div>

            {formData.developmentObjectives.map((objective, index) => (
              <div key={index} className="border rounded-lg p-6 space-y-4">
                <div className="flex justify-between items-start">
                  <h4 className="text-lg font-semibold text-gray-900">Development Objective {index + 1}</h4>
                  {formData.developmentObjectives.length > 1 && (
                    <button
                      onClick={() => removeArrayItem("developmentObjectives", index)}
                      className="text-red-600 hover:text-red-800"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Development Objective
                  </label>
                  <input
                    type="text"
                    value={objective.objective}
                    onChange={(e) => handleArrayChange("developmentObjectives", index, "objective", e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="e.g., Improve project management skills"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Description
                  </label>
                  <textarea
                    value={objective.description}
                    onChange={(e) => handleArrayChange("developmentObjectives", index, "description", e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="Detailed description of the development need..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Competency Area
                    </label>
                    <select
                      value={objective.competencyArea}
                      onChange={(e) => handleArrayChange("developmentObjectives", index, "competencyArea", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    >
                      <option value="">Select Area</option>
                      <option value="technical">Technical Skills</option>
                      <option value="leadership">Leadership</option>
                      <option value="communication">Communication</option>
                      <option value="management">Management</option>
                      <option value="analytical">Analytical</option>
                      <option value="interpersonal">Interpersonal</option>
                      <option value="digital">Digital Literacy</option>
                      <option value="strategic">Strategic Thinking</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Timeline
                    </label>
                    <input
                      type="text"
                      value={objective.timeline}
                      onChange={(e) => handleArrayChange("developmentObjectives", index, "timeline", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                      placeholder="e.g., 6 months, Q2 2025"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Development Activities
                  </label>
                  <textarea
                    value={objective.developmentActivities}
                    onChange={(e) => handleArrayChange("developmentObjectives", index, "developmentActivities", e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="Specific activities, training, courses, mentoring, job rotation, etc..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Resources Required
                  </label>
                  <textarea
                    value={objective.resources}
                    onChange={(e) => handleArrayChange("developmentObjectives", index, "resources", e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="Training budget, time allocation, materials, mentors, etc..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Success Criteria
                  </label>
                  <textarea
                    value={objective.successCriteria}
                    onChange={(e) => handleArrayChange("developmentObjectives", index, "successCriteria", e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="How will success be measured and demonstrated..."
                  />
                </div>
              </div>
            ))}
            {/* Career Aspirations */}
            <div className="border rounded-lg p-6 bg-gradient-to-r from-blue-50 to-indigo-50">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Career Aspirations</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Short-term Career Goals (1-2 years)
                  </label>
                  <textarea
                    value={formData.careerAspirationsShortTerm || ''}
                    onChange={(e) => handleInputChange('careerAspirationsShortTerm', e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="What are your short-term career goals and aspirations?"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Long-term Career Goals (3-5 years)
                  </label>
                  <textarea
                    value={formData.careerAspirationsLongTerm || ''}
                    onChange={(e) => handleInputChange('careerAspirationsLongTerm', e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="Where do you see yourself in 3-5 years?"
                  />
                </div>
              </div>
            </div>

            {/* Training Needs */}
            <div className="border rounded-lg p-6 bg-gradient-to-r from-green-50 to-emerald-50">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Training Needs</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Specific Training Programs or Courses Needed
                  </label>
                  <textarea
                    value={formData.trainingNeeds || ''}
                    onChange={(e) => handleInputChange('trainingNeeds', e.target.value)}
                    rows={4}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="List specific training programs, courses, certifications, or workshops needed to achieve your development objectives..."
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Priority Level
                  </label>
                  <select
                    value={formData.trainingPriority || 'medium'}
                    onChange={(e) => handleInputChange('trainingPriority', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                  >
                    <option value="high">High Priority</option>
                    <option value="medium">Medium Priority</option>
                    <option value="low">Low Priority</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Development Action Plan */}
            <div className="border rounded-lg p-6 bg-gradient-to-r from-orange-50 to-amber-50">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Development Action Plan</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Specific Actions to Achieve Development Goals
                  </label>
                  <textarea
                    value={formData.developmentActionPlan || ''}
                    onChange={(e) => handleInputChange('developmentActionPlan', e.target.value)}
                    rows={5}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    placeholder="Detail the specific actions, steps, and milestones for your development plan..."
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Target Completion Date
                    </label>
                    <input
                      type="date"
                      value={formData.developmentActionPlanTargetDate || ''}
                      onChange={(e) => handleInputChange('developmentActionPlanTargetDate', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Support Required From Manager
                    </label>
                    <input
                      type="text"
                      value={formData.developmentSupportNeeded || ''}
                      onChange={(e) => handleInputChange('developmentSupportNeeded', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                      placeholder="e.g., Time off, budget approval, mentoring"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )

      case 6:
        return (
          <div className="space-y-6">
            <div className="bg-orange-50 p-4 rounded-lg">
              <h3 className="text-lg font-semibold text-orange-900 mb-2">Resources & Support</h3>
              <p className="text-orange-700">Identify resources, training, and support needed for success.</p>
            </div>

            <div className="grid grid-cols-1 gap-6">
              <div className="border rounded-lg p-6">
                <h4 className="text-lg font-semibold text-gray-900 mb-4">Resource Requirements</h4>
                
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Resources Needed
                    </label>
                    <textarea
                      value={formData.resourcesNeeded}
                      onChange={(e) => handleInputChange("resourcesNeeded", e.target.value)}
                      rows={4}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                      placeholder="List all resources needed (equipment, software, budget, tools, access to systems, etc.)..."
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Training Requirements
                    </label>
                    <textarea
                      value={formData.trainingRequirements}
                      onChange={(e) => handleInputChange("trainingRequirements", e.target.value)}
                      rows={4}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                      placeholder="Specify training programs, courses, certifications, workshops needed..."
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Mentorship & Coaching Needs
                    </label>
                    <textarea
                      value={formData.mentorshipNeeds}
                      onChange={(e) => handleInputChange("mentorshipNeeds", e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                      placeholder="Identify mentoring relationships, coaching support, or knowledge transfer needs..."
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Support from Manager
                    </label>
                    <textarea
                      value={formData.supportFromManager}
                      onChange={(e) => handleInputChange("supportFromManager", e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                      placeholder="Define specific support, guidance, and assistance needed from direct supervisor..."
                    />
                  </div>
                </div>
              </div>

              <div className="bg-yellow-50 p-4 rounded-lg">
                <h4 className="font-semibold text-yellow-900 mb-2">Resource Planning Tips</h4>
                <ul className="text-yellow-700 text-sm space-y-1">
                  <li>• Be specific about resource requirements and timelines</li>
                  <li>• Consider budget implications and approval processes</li>
                  <li>• Identify internal vs. external training options</li>
                  <li>• Plan for both immediate and long-term development needs</li>
                  <li>• Consider workload adjustments needed for training time</li>
                </ul>
              </div>
            </div>
          </div>
        )

      case 7:
        return (
          <div className="space-y-6">
            <div className="bg-teal-50 p-4 rounded-lg">
              <h3 className="text-lg font-semibold text-teal-900 mb-2">Review Schedule</h3>
              <p className="text-teal-700">Plan regular review milestones to track progress and provide feedback.</p>
            </div>

            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-900">Review Milestones</h3>
              <button
                onClick={() => addArrayItem("reviewMilestones", {
                  milestone: "",
                  date: "",
                  reviewType: "informal",
                  expectedOutcomes: ""
                })}
                className="inline-flex items-center px-3 py-1 bg-teal-600 text-white rounded-md hover:bg-teal-700"
              >
                <PlusIcon className="h-4 w-4 mr-1" />
                Add Milestone
              </button>
            </div>

            {formData.reviewMilestones.map((milestone, index) => (
              <div key={index} className="border rounded-lg p-6 space-y-4">
                <div className="flex justify-between items-start">
                  <h4 className="text-lg font-semibold text-gray-900">Review Milestone {index + 1}</h4>
                  {formData.reviewMilestones.length > 1 && (
                    <button
                      onClick={() => removeArrayItem("reviewMilestones", index)}
                      className="text-red-600 hover:text-red-800"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Milestone Name
                    </label>
                    <input
                      type="text"
                      value={milestone.milestone}
                      onChange={(e) => handleArrayChange("reviewMilestones", index, "milestone", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
                      placeholder="e.g., Quarter 1 Review"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Review Date
                    </label>
                    <input
                      type="date"
                      value={milestone.date}
                      onChange={(e) => handleArrayChange("reviewMilestones", index, "date", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Review Type
                    </label>
                    <select
                      value={milestone.reviewType}
                      onChange={(e) => handleArrayChange("reviewMilestones", index, "reviewType", e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="informal">Informal Check-in</option>
                      <option value="formal">Formal Review</option>
                      <option value="360">360-Degree Review</option>
                      <option value="self-assessment">Self Assessment</option>
                      <option value="peer-review">Peer Review</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Expected Outcomes & Focus Areas
                  </label>
                  <textarea
                    value={milestone.expectedOutcomes}
                    onChange={(e) => handleArrayChange("reviewMilestones", index, "expectedOutcomes", e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500"
                    placeholder="What should be achieved or discussed during this review..."
                  />
                </div>

                <div className="flex items-center">
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                    milestone.reviewType === 'formal' ? 'bg-orange-100 text-orange-800' :
                    milestone.reviewType === '360' ? 'bg-purple-100 text-purple-800' :
                    milestone.reviewType === 'self-assessment' ? 'bg-green-100 text-green-800' :
                    milestone.reviewType === 'peer-review' ? 'bg-yellow-100 text-yellow-800' :
                    'bg-gray-100 text-gray-800'
                  }`}>
                    {milestone.reviewType.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')} Review
                  </span>
                </div>
              </div>
            ))}

            <div className="bg-orange-50 p-4 rounded-lg">
              <h4 className="font-semibold text-orange-900 mb-2">Review Schedule Guidelines</h4>
              <ul className="text-orange-700 text-sm space-y-1">
                <li>• Plan regular intervals (monthly, quarterly, etc.)</li>
                <li>• Include both formal and informal check-ins</li>
                <li>• Allow time for course corrections and adjustments</li>
                <li>• Consider peak workload periods when scheduling</li>
                <li>• Include milestone celebrations for achievements</li>
              </ul>
            </div>
          </div>
        )

      case 8:
        return (
          <div className="space-y-6">
            <div className="bg-yellow-50 p-4 rounded-lg">
              <h3 className="text-lg font-semibold text-yellow-900 mb-2">Final Review</h3>
              <p className="text-yellow-700">Please review all information before submitting the performance plan.</p>
            </div>

            {/* Summary Information */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white border rounded-lg p-4">
                <h4 className="font-semibold text-gray-900 mb-3">Employee Information</h4>
                <div className="space-y-2 text-sm">
                  <div><span className="font-medium">Name:</span> {formData.employee.name}</div>
                  <div><span className="font-medium">Position:</span> {formData.employee.position}</div>
                  <div><span className="font-medium">Department:</span> {formData.employee.department}</div>
                  <div><span className="font-medium">Supervisor:</span> {formData.supervisor}</div>
                </div>
              </div>

              <div className="bg-white border rounded-lg p-4">
                <h4 className="font-semibold text-gray-900 mb-3">Plan Details</h4>
                <div className="space-y-2 text-sm">
                  <div><span className="font-medium">Plan Year:</span> {formData.planYear}</div>
                  <div><span className="font-medium">Type:</span> {formData.planType}</div>
                  <div><span className="font-medium">Period:</span> {formData.startDate} to {formData.endDate}</div>
                  <div><span className="font-medium">Status:</span> {formData.status}</div>
                </div>
              </div>
            </div>

            {/* Key Responsibilities Summary */}
            <div className="bg-white border rounded-lg p-4">
              <h4 className="font-semibold text-gray-900 mb-3">Key Responsibilities Summary ({formData.keyResponsibilities.length})</h4>
              <div className="space-y-2">
                {formData.keyResponsibilities.map((responsibility, index) => (
                  <div key={index} className="flex justify-between items-center text-sm">
                    <span>{responsibility.description || `Responsibility ${index + 1}`}</span>
                    <div className="flex space-x-2">
                      <span className="px-2 py-1 rounded bg-purple-100 text-purple-800 text-xs font-medium">
                        {responsibility.weight}%
                      </span>
                      <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusColor(responsibility.status)}`}>
                        {responsibility.status.replace('-', ' ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Success Indicators Summary */}
            <div className="bg-white border rounded-lg p-4">
              <h4 className="font-semibold text-gray-900 mb-3">
                Success Indicators Summary 
                ({formData.keyResponsibilities.reduce((sum, resp) => sum + (resp.successIndicators?.length || 0), 0)} indicators)
              </h4>
              <div className="space-y-3">
                {formData.keyResponsibilities.map((responsibility, respIndex) => (
                  <div key={respIndex}>
                    <p className="text-xs font-semibold text-gray-700 mb-2">
                      {responsibility.description || `Responsibility ${respIndex + 1}`} ({responsibility.weight}%)
                    </p>
                    {responsibility.successIndicators && responsibility.successIndicators.length > 0 ? (
                      <div className="pl-3 space-y-1">
                        {responsibility.successIndicators.map((indicator: any, indIndex: number) => (
                          <div key={indIndex} className="flex justify-between items-center text-xs bg-green-50 p-2 rounded">
                            <span className="text-gray-900">{indicator.indicator || 'Unnamed indicator'}</span>
                            <span className="px-2 py-1 rounded bg-green-100 text-green-800 font-medium">
                              Target: {indicator.target || 'N/A'}
                      </span>
                  </div>
                ))}
              </div>
                    ) : (
                      <p className="text-xs text-gray-500 italic pl-3">No indicators defined</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Development Objectives Summary */}
            <div className="bg-white border rounded-lg p-4">
              <h4 className="font-semibold text-gray-900 mb-3">Development Objectives Summary ({formData.developmentObjectives.length})</h4>
              <div className="space-y-2">
                {formData.developmentObjectives.map((objective, index) => (
                  <div key={index} className="flex justify-between items-center text-sm">
                    <span>{objective.objective}</span>
                    <div className="flex space-x-2">
                      <span className="px-2 py-1 rounded bg-purple-100 text-purple-800 text-xs font-medium">
                        {objective.competencyArea}
                      </span>
                      <span className="px-2 py-1 rounded bg-gray-100 text-gray-800 text-xs font-medium">
                        {objective.timeline}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Behavioral Expectations Summary */}
            <div className="bg-white border rounded-lg p-4">
              <h4 className="font-semibold text-gray-900 mb-3">Behavioral Expectations Summary ({formData.behavioralExpectations.length})</h4>
              <div className="space-y-2">
                {formData.behavioralExpectations.map((behavior, index) => (
                  <div key={index} className="flex justify-between items-center text-sm">
                    <span>{behavior.behavior}</span>
                    <span className={`px-2 py-1 rounded text-xs font-medium ${
                      behavior.importance === 'critical' ? 'bg-red-100 text-red-800' :
                      behavior.importance === 'high' ? 'bg-orange-100 text-orange-800' :
                      behavior.importance === 'medium' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-green-100 text-green-800'
                    }`}>
                      {behavior.importance}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Review Schedule Summary */}
            <div className="bg-white border rounded-lg p-4">
              <h4 className="font-semibold text-gray-900 mb-3">Review Schedule Summary ({formData.reviewMilestones.length})</h4>
              <div className="space-y-2">
                {formData.reviewMilestones.map((milestone, index) => (
                  <div key={index} className="flex justify-between items-center text-sm">
                    <span>{milestone.milestone}</span>
                    <div className="flex space-x-2">
                      <span className="px-2 py-1 rounded bg-teal-100 text-teal-800 text-xs font-medium">
                        {milestone.date}
                      </span>
                      <span className="px-2 py-1 rounded bg-gray-100 text-gray-800 text-xs font-medium">
                        {milestone.reviewType}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Agreement Section */}
            <div className="border-t pt-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Agreement and Sign-off</h3>
              
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Employee Comments
                  </label>
                  <textarea
                    value={formData.employeeComments}
                    onChange={(e) => handleInputChange("employeeComments", e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="Employee's comments on the performance plan..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Supervisor Comments
                  </label>
                  <textarea
                    value={formData.supervisorComments}
                    onChange={(e) => handleInputChange("supervisorComments", e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="Supervisor's comments and expectations..."
                  />
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="employeeAgreement"
                    checked={formData.employeeAgreement}
                    onChange={(e) => handleInputChange("employeeAgreement", e.target.checked)}
                    className="h-4 w-4 text-orange-600 border-gray-300 rounded focus:ring-orange-500"
                  />
                  <label htmlFor="employeeAgreement" className="ml-2 block text-sm text-gray-700">
                    Employee agrees with the performance plan and understands the expectations
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center">
              <div className="flex items-center space-x-2">
                <CheckCircleIcon className="h-5 w-5 text-green-600" />
                <span className="text-sm text-gray-600">Ready to submit performance plan</span>
              </div>
            </div>
          </div>
        )

      default:
        return (
          <div className="text-center py-8">
            <p className="text-gray-500">Step content coming soon...</p>
          </div>
        )
    }
  }

  return (
    <ModulePage metadata={metadata}>
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-orange-50">
        <div className="max-w-7xl mx-auto px-6 py-8">
          
          {/* Header Section with SAYWHAT Branding */}
          <div className="text-center mb-12">
            <div className="inline-flex items-center space-x-3 mb-6">
              <div className="w-12 h-12 bg-gradient-to-br from-orange-500 to-red-600 rounded-xl flex items-center justify-center shadow-lg">
                <span className="text-2xl font-bold text-white">S</span>
              </div>
              <div>
                <h1 className="text-3xl font-bold bg-gradient-to-r from-orange-600 to-red-600 bg-clip-text text-transparent">
                  {planId && (formData.status !== 'draft' || loadedPlanData?.status !== 'draft') && session?.user?.id
                    ? (loadedPlanData?.supervisorId === session.user.id
                        ? 'Supervise Employee Performance Plan'
                        : loadedPlanData?.reviewerId === session.user.id
                        ? 'Review Employee Performance Plan'
                        : 'Performance Plan Creation')
                    : 'Performance Plan Creation'}
                </h1>
                <p className="text-gray-600 text-sm">
                  {planId && (formData.status !== 'draft' || loadedPlanData?.status !== 'draft')
                    ? (loadedPlanData?.supervisorId === session?.user?.id || loadedPlanData?.reviewerId === session?.user?.id
                        ? 'Review and provide feedback on employee performance plan'
                        : 'SAYWHAT Integrated Real-Time Information System')
                    : 'SAYWHAT Integrated Real-Time Information System'}
                </p>
              </div>
            </div>
          </div>

          {/* Workflow Tabs */}
          <div className="mb-8">
            <div className="border-b border-gray-200 bg-white rounded-t-lg shadow-sm">
              <nav className="flex space-x-8 px-6">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => tab.enabled && setActiveTab(tab.id)}
                    disabled={!tab.enabled}
                    className={`py-4 px-2 border-b-2 font-medium text-sm transition-all duration-200 ${
                      activeTab === tab.id
                        ? 'border-saywhat-orange text-saywhat-orange'
                        : tab.enabled
                        ? 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                        : 'border-transparent text-gray-300 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <span>{tab.name}</span>
                      {tab.id === 'supervisor' && supervisorApproval === 'approved' && (
                        <CheckCircleIcon className="h-4 w-4 text-green-500" />
                      )}
                      {tab.id === 'reviewer' && reviewerApproval === 'approved' && (
                        <CheckCircleIcon className="h-4 w-4 text-green-500" />
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-1">{tab.description}</p>
                  </button>
                ))}
              </nav>
            </div>
          </div>

          {/* Clean Progress Steps */}
          <div className="mb-10">
            <div className="flex items-center justify-between max-w-4xl mx-auto">
              {performancePlanSteps.map((step, index) => {
                const stepHasSkippedField = fieldIssues.some((issue) => issue.step === step.id)
                return (
                <div key={step.id} className="flex items-center flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentStep(step.id)
                      const skipped = fieldIssues.find((issue) => issue.step === step.id)
                      if (skipped) setFocusFieldId(skipped.elementId)
                    }}
                    className="flex flex-col items-center"
                  >
                    <div className={`flex items-center justify-center w-12 h-12 rounded-full border-3 transition-all duration-300 shadow-lg ${
                      stepHasSkippedField
                        ? 'bg-white border-red-500 text-red-600 ring-2 ring-red-200'
                      : step.id < currentStep
                        ? 'bg-gradient-to-br from-green-500 to-green-600 border-green-500 text-white'
                      : step.id === currentStep 
                        ? 'bg-gradient-to-br from-orange-500 to-orange-600 border-orange-500 text-white' 
                        : 'bg-white border-gray-300 text-gray-400'
                    }`}>
                      {step.id < currentStep ? (
                        <CheckCircleIcon className="w-6 h-6" />
                      ) : (
                        <span className="text-lg font-bold">{step.id}</span>
                      )}
                    </div>
                    <div className="mt-3 text-center">
                      <p className={`text-sm font-semibold ${
                        stepHasSkippedField ? 'text-red-600' : step.id < currentStep ? 'text-green-600' : step.id === currentStep ? 'text-orange-600' : 'text-gray-400'
                      }`}>
                        {step.title}
                      </p>
                      <p className="text-xs text-gray-500 mt-1 max-w-24">{stepHasSkippedField ? 'Required field skipped' : step.description}</p>
                    </div>
                  </button>
                  {index < performancePlanSteps.length - 1 && (
                    <div className={`flex-1 h-1 mx-6 rounded-full transition-all duration-300 ${
                      step.id < currentStep ? 'bg-gradient-to-r from-green-400 to-green-500' : 'bg-gray-200'
                    }`} />
                  )}
                </div>
                )
              })}
            </div>
          </div>

          {/* Tab Content */}
          <div className="bg-white shadow-2xl rounded-2xl overflow-hidden border border-gray-100">
            
            {/* My Performance Plan Tab */}
            {activeTab === 'my-plan' && (
              <div>
                {/* Form Header */}
                <div className="bg-gradient-to-r from-gray-50 to-blue-50 px-8 py-6 border-b border-gray-200">
                  <div className="flex items-center space-x-4">
                    <div className="w-10 h-10 bg-gradient-to-br from-orange-400 to-orange-600 rounded-xl flex items-center justify-center shadow-md">
                      <span className="text-white font-bold text-lg">{currentStep}</span>
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-gray-900">{performancePlanSteps[currentStep - 1].title}</h2>
                      <p className="text-gray-600 text-sm mt-1">{performancePlanSteps[currentStep - 1].description}</p>
                    </div>
                  </div>
                </div>

                {/* Form Content */}
                <div className="px-8 py-8">
                  {(fieldIssues.length > 0 || error) && (
                    <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4">
                      <p className="text-sm font-semibold text-red-800">
                        {fieldIssues.length > 0
                          ? 'These required fields were skipped. Open one to fill it in.'
                          : error}
                      </p>
                      {fieldIssues.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {fieldIssues.map((issue) => (
                            <button
                              key={issue.field}
                              type="button"
                              onClick={() => goToIssue(issue)}
                              className="rounded-lg border border-red-300 bg-white px-3 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-100"
                            >
                              {issue.message}
                              <span className="ml-2 text-xs font-normal text-red-500">Step {issue.step}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {renderStepContent()}
                </div>

                {/* Navigation Footer */}
                <div className="bg-gradient-to-r from-gray-50 to-blue-50 px-8 py-6 border-t border-gray-200">
                  <div className="flex justify-between items-center">
                    {currentStep > 1 ? (
                      <button
                        onClick={handlePrevious}
                        className="flex items-center space-x-2 px-6 py-3 bg-gray-600 text-white rounded-xl hover:bg-gray-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
                      >
                        <span>← Previous</span>
                      </button>
                    ) : (
                      <div></div>
                    )}
                    
                    <div className="flex space-x-4">
                      <button
                        type="button"
                        onClick={() => handleSaveDraft(true)}
                        disabled={isSavingDraft}
                        className="flex items-center space-x-2 px-6 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 disabled:opacity-50"
                      >
                        <span>{isSavingDraft ? 'Saving...' : (editingLockedPlan ? 'Save changes' : 'Save Draft')}</span>
                      </button>
                      {currentStep < performancePlanSteps.length ? (
                        <button
                          type="button"
                          onClick={handleNext}
                          className="flex items-center space-x-2 px-6 py-3 bg-gradient-to-r from-orange-500 to-orange-600 text-white rounded-xl hover:from-orange-600 hover:to-orange-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
                        >
                          <span>Next →</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleSubmit}
                          disabled={isSubmitting}
                          className="flex items-center space-x-2 px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-xl hover:from-green-600 hover:to-green-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 disabled:opacity-50"
                        >
                          <span>{isSubmitting ? 'Submitting...' : 'Submit Plan'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Supervisor Review Tab */}
            {activeTab === 'supervisor' && (
              <div>
                {/* Supervisor Header */}
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 px-8 py-6 border-b border-gray-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-4">
                      <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-md">
                        <span className="text-white font-bold text-lg">S</span>
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold text-gray-900">Supervisor Review</h2>
                        <p className="text-gray-600 text-sm mt-1">Review employee's performance plan and provide feedback</p>
                      </div>
                    </div>
                    <div className={`px-4 py-2 rounded-full text-sm font-semibold ${
                      workflowStatus === 'supervisor_approved' ? 'bg-green-100 text-green-800' :
                      workflowStatus === 'revision_requested' ? 'bg-yellow-100 text-yellow-800' :
                      workflowStatus === 'approved' ? 'bg-green-100 text-green-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {workflowStatus.replace(/_/g, ' ').toUpperCase()}
                    </div>
                  </div>
                </div>

                {/* Supervisor Content */}
                <div className="px-8 py-8 space-y-6">
                  {/* Employee View Notice */}
                  {isForCurrentUser && (
                    <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded-r-lg">
                      <div className="flex items-center">
                        <div className="flex-shrink-0">
                          <svg className="h-5 w-5 text-blue-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                          </svg>
                        </div>
                        <div className="ml-3">
                          <p className="text-sm text-blue-700 font-medium">
                            You are viewing the supervisor review section. Supervisor comments will appear here once submitted.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Employee Plan Summary */}
                  <div className="bg-gray-50 rounded-lg p-6">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">Employee's Performance Plan Summary</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="font-medium text-gray-700">Employee:</span>
                        <span className="ml-2 text-gray-900">{formData.employee.name || 'Not Selected'}</span>
                      </div>
                      <div>
                        <span className="font-medium text-gray-700">Plan Year:</span>
                        <span className="ml-2 text-gray-900">{formData.planYear || '2025'}</span>
                      </div>
                      <div>
                        <span className="font-medium text-gray-700">Department:</span>
                        <span className="ml-2 text-gray-900">{formData.employee.department || 'Not Assigned'}</span>
                      </div>
                      <div>
                        <span className="font-medium text-gray-700">Status:</span>
                        <span className="ml-2 text-gray-900">{workflowStatus.replace('_', ' ').toUpperCase()}</span>
                      </div>
                    </div>
                  </div>

                  {/* Comments History Timeline */}
                  <div className="bg-white rounded-lg border border-gray-200 p-6">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                      <svg className="w-5 h-5 mr-2 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                      </svg>
                      Comments & Feedback History
                    </h3>
                    
                    {supervisorCommentsHistory.length === 0 ? (
                      <p className="text-gray-500 text-sm italic">No comments yet. Supervisor feedback will appear here.</p>
                    ) : (
                      <div className="space-y-4">
                        {supervisorCommentsHistory.map((comment, index) => (
                          <div key={comment.id} className="border-l-4 border-blue-500 pl-4 py-2">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center space-x-2">
                                <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                                  <span className="text-blue-600 font-semibold text-sm">
                                    {comment.name.split(' ').map(n => n[0]).join('')}
                                  </span>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-900">{comment.name}</p>
                                  <p className="text-xs text-gray-500">
                                    {new Date(comment.timestamp).toLocaleDateString()} at {new Date(comment.timestamp).toLocaleTimeString()}
                                  </p>
                                </div>
                              </div>
                              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                                comment.action === 'approve' ? 'bg-green-100 text-green-800' :
                                comment.action === 'request_changes' ? 'bg-yellow-100 text-yellow-800' :
                                'bg-blue-100 text-blue-800'
                              }`}>
                                {comment.action.replace('_', ' ').toUpperCase()}
                              </span>
                            </div>
                            {comment.comment && (
                              <p className="text-sm text-gray-700 mt-2 bg-gray-50 p-3 rounded">{comment.comment}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Supervisor Action Panel */}
                  {!isForCurrentUser && selectedEmployee?.supervisor?.id === session?.user?.id && (
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg p-6 border border-blue-200">
                      <h3 className="text-lg font-semibold text-gray-900 mb-4">Supervisor Actions</h3>
                      
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Add Comment or Feedback
                          </label>
                          <textarea
                            value={currentSupervisorComment}
                            onChange={(e) => setCurrentSupervisorComment(e.target.value)}
                            rows={4}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                            placeholder="Provide detailed feedback on the employee's performance plan objectives, development activities, and overall approach..."
                          />
                        </div>

                        <div className="flex flex-wrap gap-3">
                          <button
                            onClick={() => handleWorkflowAction('comment', 'supervisor')}
                            disabled={submittingWorkflow || !currentSupervisorComment}
                            className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                            </svg>
                            <span>Add Comment</span>
                          </button>

                          <button
                            onClick={() => handleWorkflowAction('request_changes', 'supervisor')}
                            disabled={submittingWorkflow || !currentSupervisorComment}
                            className="flex items-center space-x-2 px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            <span>Request Changes</span>
                          </button>

                          <button
                            onClick={() => {
                              if (confirm('Are you sure you want to approve this performance plan and forward it to the final reviewer?')) {
                                handleWorkflowAction('approve', 'supervisor')
                              }
                            }}
                            disabled={submittingWorkflow}
                            className="flex items-center space-x-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>Approve & Forward to Reviewer</span>
                          </button>
                        </div>

                        {submittingWorkflow && (
                          <div className="text-sm text-blue-600 flex items-center">
                            <svg className="animate-spin h-4 w-4 mr-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            Processing...
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* Final Reviewer Tab */}
            {activeTab === 'reviewer' && (
              <div>
                {/* Reviewer Header */}
                <div className="bg-gradient-to-r from-green-50 to-emerald-50 px-8 py-6 border-b border-gray-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-4">
                      <div className="w-10 h-10 bg-gradient-to-br from-green-500 to-emerald-600 rounded-xl flex items-center justify-center shadow-md">
                        <span className="text-white font-bold text-lg">R</span>
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold text-gray-900">Final Review</h2>
                        <p className="text-gray-600 text-sm mt-1">Final assessment and approval of the performance plan</p>
                      </div>
                    </div>
                    <div className={`px-4 py-2 rounded-full text-sm font-semibold ${
                      workflowStatus === 'approved' ? 'bg-green-100 text-green-800' :
                      workflowStatus === 'supervisor_approved' ? 'bg-blue-100 text-blue-800' :
                      workflowStatus === 'revision_requested' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-gray-100 text-gray-800'
                    }`}>
                      {workflowStatus.replace(/_/g, ' ').toUpperCase()}
                    </div>
                  </div>
                </div>

                {/* Reviewer Content */}
                <div className="px-8 py-8 space-y-6">
                  {/* Employee View Notice */}
                  {isForCurrentUser && (
                    <div className="bg-green-50 border-l-4 border-green-500 p-4 rounded-r-lg">
                      <div className="flex items-center">
                        <div className="flex-shrink-0">
                          <svg className="h-5 w-5 text-green-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                          </svg>
                        </div>
                        <div className="ml-3">
                          <p className="text-sm text-green-700 font-medium">
                            You are viewing the final review section. Reviewer comments and final approval will appear here once submitted.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Workflow Summary */}
                  <div className="bg-gray-50 rounded-lg p-6">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">Performance Plan Workflow Summary</h3>
                    <div className="space-y-3">
                      <div className="flex items-center">
                        <CheckCircleIcon className="h-5 w-5 text-green-500 mr-3" />
                        <span className="text-sm text-gray-900">Employee: {formData.employee.name || 'Not Selected'}</span>
                      </div>
                      <div className="flex items-center">
                        <CheckCircleIcon className={`h-5 w-5 mr-3 ${workflowStatus === 'supervisor_approved' || workflowStatus === 'approved' ? 'text-green-500' : 'text-gray-400'}`} />
                        <span className="text-sm text-gray-900">Supervisor: {workflowStatus === 'supervisor_approved' || workflowStatus === 'approved' ? 'Approved' : 'Pending'}</span>
                      </div>
                      <div className="flex items-center">
                        <CheckCircleIcon className={`h-5 w-5 mr-3 ${workflowStatus === 'approved' ? 'text-green-500' : 'text-gray-400'}`} />
                        <span className="text-sm text-gray-900">Final Reviewer: {workflowStatus === 'approved' ? 'Approved' : 'Pending'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Supervisor Comments Summary */}
                  {supervisorCommentsHistory.length > 0 && (
                    <div className="bg-blue-50 rounded-lg p-6 border border-blue-200">
                      <h3 className="text-lg font-semibold text-gray-900 mb-3">Supervisor Feedback Summary</h3>
                      <div className="space-y-2">
                        {supervisorCommentsHistory.slice(-2).map((comment) => (
                          <div key={comment.id} className="bg-white p-3 rounded border border-blue-100">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-sm font-semibold text-gray-900">{comment.name}</p>
                              <span className={`px-2 py-1 rounded text-xs font-semibold ${
                                comment.action === 'approve' ? 'bg-green-100 text-green-800' :
                                comment.action === 'request_changes' ? 'bg-yellow-100 text-yellow-800' :
                                'bg-blue-100 text-blue-800'
                              }`}>
                                {comment.action.replace('_', ' ').toUpperCase()}
                              </span>
                            </div>
                            {comment.comment && <p className="text-sm text-gray-700">{comment.comment}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Reviewer Comments History Timeline */}
                  <div className="bg-white rounded-lg border border-gray-200 p-6">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                      <svg className="w-5 h-5 mr-2 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Final Reviewer Comments & Feedback
                    </h3>
                    
                    {reviewerCommentsHistory.length === 0 ? (
                      <p className="text-gray-500 text-sm italic">No final reviewer comments yet. Feedback will appear here once the reviewer provides input.</p>
                    ) : (
                      <div className="space-y-4">
                        {reviewerCommentsHistory.map((comment, index) => (
                          <div key={comment.id} className="border-l-4 border-green-500 pl-4 py-2">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center space-x-2">
                                <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center">
                                  <span className="text-green-600 font-semibold text-sm">
                                    {comment.name.split(' ').map(n => n[0]).join('')}
                                  </span>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-900">{comment.name}</p>
                                  <p className="text-xs text-gray-500">
                                    {new Date(comment.timestamp).toLocaleDateString()} at {new Date(comment.timestamp).toLocaleTimeString()}
                                  </p>
                                </div>
                              </div>
                              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                                comment.action === 'final_approve' ? 'bg-green-100 text-green-800' :
                                comment.action === 'request_changes' ? 'bg-yellow-100 text-yellow-800' :
                                'bg-green-100 text-green-800'
                              }`}>
                                {comment.action.replace('_', ' ').toUpperCase()}
                              </span>
                            </div>
                            {comment.comment && (
                              <p className="text-sm text-gray-700 mt-2 bg-gray-50 p-3 rounded">{comment.comment}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Reviewer Action Panel */}
                  {!isForCurrentUser && formData.reviewerId === session?.user?.id && (
                    <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-lg p-6 border border-green-200">
                      <h3 className="text-lg font-semibold text-gray-900 mb-4">Final Reviewer Actions</h3>
                      
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Final Review Comment
                          </label>
                          <textarea
                            value={currentReviewerComment}
                            onChange={(e) => setCurrentReviewerComment(e.target.value)}
                            rows={4}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-green-500 focus:border-green-500"
                            placeholder="Provide final assessment and overall feedback on the performance plan..."
                          />
                        </div>

                        <div className="flex flex-wrap gap-3">
                          <button
                            onClick={() => handleWorkflowAction('comment', 'reviewer')}
                            disabled={submittingWorkflow || !currentReviewerComment}
                            className="flex items-center space-x-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                            </svg>
                            <span>Add Comment</span>
                          </button>

                          <button
                            onClick={() => handleWorkflowAction('request_changes', 'reviewer')}
                            disabled={submittingWorkflow || !currentReviewerComment}
                            className="flex items-center space-x-2 px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            <span>Request Changes</span>
                          </button>

                          <button
                            onClick={() => {
                              if (confirm('Are you sure you want to give final approval to this performance plan? This will make it active and ready for implementation.')) {
                                handleWorkflowAction('final_approve', 'reviewer')
                              }
                            }}
                            disabled={submittingWorkflow}
                            className="flex items-center space-x-2 px-4 py-2 bg-gradient-to-r from-green-600 to-emerald-600 text-white rounded-lg hover:from-green-700 hover:to-emerald-700 transition-all duration-200 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0121 12c0 3.044-1.143 5.822-3.018 7.938M15 11l2 2-4 4-2-2m7 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>Final Approval</span>
                          </button>
                        </div>

                        {submittingWorkflow && (
                          <div className="text-sm text-green-600 flex items-center">
                            <svg className="animate-spin h-4 w-4 mr-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            Processing...
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}
          </div>

          {/* Original Form Container (now inside tabs) */}
          <div className="hidden bg-white shadow-2xl rounded-2xl overflow-hidden border border-gray-100">
            {/* Form Header */}
            <div className="bg-gradient-to-r from-gray-50 to-blue-50 px-8 py-6 border-b border-gray-200">
              <div className="flex items-center space-x-4">
                <div className="w-10 h-10 bg-gradient-to-br from-orange-400 to-orange-600 rounded-xl flex items-center justify-center shadow-md">
                  <span className="text-white font-bold text-lg">{currentStep}</span>
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-gray-900">{performancePlanSteps[currentStep - 1].title}</h2>
                  <p className="text-gray-600 text-sm mt-1">{performancePlanSteps[currentStep - 1].description}</p>
                </div>
              </div>
            </div>

            {/* Form Content */}
            <div className="px-8 py-8">
              {renderStepContent()}
            </div>

            {/* Navigation Footer */}
            <div className="bg-gradient-to-r from-gray-50 to-blue-50 px-8 py-6 border-t border-gray-200">
              <div className="flex justify-between items-center">
                {currentStep > 1 ? (
                  <button
                    onClick={handlePrevious}
                    className="flex items-center space-x-2 px-6 py-3 bg-gray-600 text-white rounded-xl hover:bg-gray-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
                  >
                    <span>← Previous</span>
                  </button>
                ) : (
                  <div></div>
                )}
                
                <div className="flex items-center space-x-3">
                  <span className="text-sm text-gray-500">
                    Step {currentStep} of {performancePlanSteps.length}
                  </span>
                </div>
                
                <div className="flex space-x-4">
                  <button
                    onClick={() => handleSaveDraft(true)}
                    disabled={isSavingDraft}
                    className="flex items-center space-x-2 px-6 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 disabled:opacity-50 disabled:transform-none"
                  >
                    <span>{isSavingDraft ? 'Saving...' : (editingLockedPlan ? 'Save changes' : '💾 Save Draft')}</span>
                  </button>
                  
                  {currentStep < performancePlanSteps.length ? (
                    <button
                      onClick={handleNext}
                      className="flex items-center space-x-2 px-6 py-3 bg-gradient-to-r from-orange-500 to-orange-600 text-white rounded-xl hover:from-orange-600 hover:to-orange-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
                    >
                      <span>Next →</span>
                    </button>
                  ) : (
                    <button
                      onClick={handleSubmit}
                      disabled={isSubmitting}
                      className="flex items-center space-x-2 px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-xl hover:from-green-600 hover:to-green-700 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 disabled:opacity-50 disabled:transform-none"
                    >
                      <span>{isSubmitting ? 'Submitting...' : '✓ Create Plan'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Branding */}
          <div className="text-center mt-8">
            <div className="inline-flex items-center space-x-2 text-gray-500 text-sm">
              <div className="w-6 h-6 bg-gradient-to-br from-orange-400 to-red-500 rounded-full flex items-center justify-center">
                <span className="text-xs font-bold text-white">S</span>
              </div>
              <span>SAYWHAT Human Resource Management System</span>
            </div>
          </div>
        </div>
      </div>
    </ModulePage>
  )
}

export default function CreatePerformancePlanPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen">Loading...</div>}>
      <CreatePerformancePlanPageContent />
    </Suspense>
  )
}
