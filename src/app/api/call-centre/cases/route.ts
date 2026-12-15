import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, checkDatabaseConnection } from '@/lib/db-connection';
import { assignDefaultCaseOfficersOnce, isPlaceholderOfficer } from '@/lib/call-centre/officer-names';
import { formatDisplayDate } from '@/lib/display-date';

const OPEN_STATUSES = ['OPEN', 'Open', 'open'];
const IN_PROGRESS_STATUSES = ['IN_PROGRESS', 'IN PROGRESS', 'In Progress', 'in_progress', 'in-progress'];
const PENDING_STATUSES = ['PENDING', 'Pending', 'pending', 'ON_HOLD', 'On Hold'];
const RESOLVED_STATUSES = ['RESOLVED', 'Resolved', 'resolved', 'DONE', 'Done', 'done'];
const CLOSED_STATUSES = ['CLOSED', 'Closed', 'closed'];
const FINISHED_STATUSES = [...RESOLVED_STATUSES, ...CLOSED_STATUSES];

const TAB_STATUS_MAP: Record<string, string[] | null> = {
  all: null,
  resolved: RESOLVED_STATUSES,
  open: OPEN_STATUSES,
  'in-progress': IN_PROGRESS_STATUSES,
  pending: PENDING_STATUSES,
  closed: CLOSED_STATUSES,
};

function canonicalStatus(status?: string | null) {
  return (status || 'OPEN').toUpperCase().replace(/[\s-]+/g, '_');
}

function isFinishedStatus(status?: string | null) {
  const normalized = canonicalStatus(status);
  return normalized === 'CLOSED' || normalized === 'RESOLVED' || normalized === 'DONE';
}

function normalizeStatus(status?: string | null) {
  const normalized = canonicalStatus(status);
  if (normalized === 'RESOLVED' || normalized === 'DONE') return 'resolved';
  if (normalized === 'CLOSED') return 'closed';
  if (normalized === 'IN_PROGRESS') return 'in-progress';
  if (normalized === 'PENDING' || normalized === 'ON_HOLD') return 'pending';
  return 'open';
}

function formatLocalDate(date: Date) {
  return formatDisplayDate(date);
}

function transformCallToCase(call: {
  id: string;
  caseNumber: string | null;
  callNumber: string | null;
  callerName: string | null;
  callerPhone: string | null;
  summary: string | null;
  purpose: string | null;
  assignedOfficer: string | null;
  status: string | null;
  priority: string | null;
  callStartTime: Date | null;
  createdAt: Date;
  updatedAt: Date;
  notes: string | null;
  description: string | null;
  resolvedAt: Date | null;
}) {
  const now = new Date();
  const referenceDate = call.callStartTime ?? call.createdAt;
  const createdDate = new Date(referenceDate);
  const dueDate = new Date(createdDate);
  dueDate.setDate(dueDate.getDate() + 7);

  const finished = isFinishedStatus(call.status);
  const resolved = canonicalStatus(call.status) === 'RESOLVED' || canonicalStatus(call.status) === 'DONE';
  const closedOn = call.resolvedAt ?? call.updatedAt;

  return {
    id: call.id,
    caseNumber: call.caseNumber,
    callNumber: call.callNumber || call.id,
    clientName: call.callerName,
    phone: call.callerPhone,
    purpose: call.summary || call.purpose || 'General Inquiry',
    officer: call.assignedOfficer,
    status: normalizeStatus(call.status),
    priority: call.priority ? String(call.priority).toLowerCase() : '',
    createdDate: formatLocalDate(createdDate),
    dueDate: finished ? formatLocalDate(new Date(closedOn)) : formatLocalDate(dueDate),
    dateLabel: finished ? (resolved ? 'Resolved' : 'Closed') : 'Due Date',
    lastUpdate: formatLocalDate(call.updatedAt),
    isOverdue: !finished && now > dueDate,
    description: call.notes || call.description || 'No description available',
  };
}

const UNASSIGNED_OFFICER = 'unassigned';

const unassignedCondition = {
  OR: [
    { assignedOfficer: null },
    { assignedOfficer: '' },
    { assignedOfficer: { equals: 'Current Officer', mode: 'insensitive' } },
  ],
};

const unfinishedCondition = {
  OR: [{ status: null }, { status: { notIn: FINISHED_STATUSES } }],
};

function buildBaseConditions(searchParams: URLSearchParams, options: { includeOfficer?: boolean } = {}) {
  const includeOfficer = options.includeOfficer ?? true;
  const dateFrom = searchParams.get('dateFrom');
  const dateTo = searchParams.get('dateTo');
  const officer = includeOfficer ? searchParams.get('officer') : null;
  const province = searchParams.get('province');
  const priority = searchParams.get('priority');
  const search = searchParams.get('search');

  const andConditions: Record<string, unknown>[] = [
    {
      OR: [
        { isCase: { in: ['YES', 'yes', 'Yes'] } },
        {
          AND: [
            { assignedOfficer: { not: null } },
            { OR: [{ isCase: null }, { isCase: '' }] },
          ],
        },
      ],
    },
  ];

  if (officer === UNASSIGNED_OFFICER) {
    andConditions.push(unassignedCondition);
  } else if (officer && officer !== 'all') {
    andConditions.push({ assignedOfficer: officer });
  }
  if (province) {
    andConditions.push({ callerProvince: province });
  }
  if (priority) {
    andConditions.push({ priority: priority.toUpperCase() });
  }
  if (search) {
    andConditions.push({
      OR: [
        { caseNumber: { contains: search, mode: 'insensitive' } },
        { callerName: { contains: search, mode: 'insensitive' } },
        { callerPhone: { contains: search } },
        { purpose: { contains: search, mode: 'insensitive' } },
        { summary: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  if (dateFrom || dateTo) {
    const dateRange: { gte?: Date; lte?: Date } = {};
    if (dateFrom) dateRange.gte = new Date(dateFrom);
    if (dateTo) dateRange.lte = new Date(`${dateTo}T23:59:59.999`);
    andConditions.push({
      OR: [
        { callStartTime: { not: null, ...dateRange } },
        { callStartTime: null, createdAt: dateRange },
      ],
    });
  }

  return andConditions;
}

function buildTabCondition(tab: string) {
  if (tab === 'active') {
    return [unfinishedCondition];
  }
  if (tab === 'open') {
    return [{ OR: [{ status: null }, { status: { in: OPEN_STATUSES } }] }];
  }
  const tabStatuses = TAB_STATUS_MAP[tab];
  if (tabStatuses) {
    return [{ status: { in: tabStatuses } }];
  }
  if (tab === 'overdue') {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    return [
      unfinishedCondition,
      {
        OR: [
          { callStartTime: { lt: sevenDaysAgo } },
          { callStartTime: null, createdAt: { lt: sevenDaysAgo } },
        ],
      },
    ];
  }
  return [];
}

export async function GET(request: NextRequest) {
  try {
    const isConnected = await checkDatabaseConnection();
    if (!isConnected) {
      console.error('Database connection failed in call centre cases API');
      return NextResponse.json(
        { error: 'Database connection unavailable', code: 'DB_CONNECTION_FAILED' },
        { status: 503 }
      );
    }

    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const hasPermission =
      session.user.permissions?.includes('calls.view') ||
      session.user.permissions?.includes('calls.full_access') ||
      session.user.permissions?.includes('call_center_full') ||
      session.user.permissions?.includes('callcentre.access') ||
      session.user.permissions?.includes('callcentre.officer') ||
      session.user.roles?.some((role) =>
        ['admin', 'manager', 'super_user', 'advance_user_1'].includes(role.toLowerCase())
      );

    if (!hasPermission) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '500'), 1000);
    const skip = (page - 1) * limit;

    await assignDefaultCaseOfficersOnce();

    const tab = searchParams.get('tab') || 'all';
    const baseConditions = buildBaseConditions(searchParams);
    const workloadConditions = buildBaseConditions(searchParams, { includeOfficer: false });
    const tabConditions = buildTabCondition(tab);
    const where = { AND: [...baseConditions, ...tabConditions] };
    const statsWhere = { AND: baseConditions };

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const selectFields = {
      id: true,
      caseNumber: true,
      callNumber: true,
      callerName: true,
      callerPhone: true,
      summary: true,
      purpose: true,
      assignedOfficer: true,
      status: true,
      priority: true,
      callStartTime: true,
      createdAt: true,
      updatedAt: true,
      notes: true,
      description: true,
      resolvedAt: true,
    };

    const [calls, totalCount, totalAllCount, openCount, inProgressCount, pendingCount, resolvedCount, closedCount, overdueCount, workloadRows, activeCount] =
      await Promise.all([
        prisma.call_records.findMany({
          where,
          select: selectFields,
          orderBy: [{ callStartTime: 'desc' }, { createdAt: 'desc' }],
          skip,
          take: limit,
        }),
        prisma.call_records.count({ where }),
        prisma.call_records.count({ where: statsWhere }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, { OR: [{ status: null }, { status: { in: OPEN_STATUSES } }] }] },
        }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, { status: { in: IN_PROGRESS_STATUSES } }] },
        }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, { status: { in: PENDING_STATUSES } }] },
        }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, { status: { in: RESOLVED_STATUSES } }] },
        }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, { status: { in: CLOSED_STATUSES } }] },
        }),
        prisma.call_records.count({
          where: {
            AND: [
              ...baseConditions,
              unfinishedCondition,
              {
                OR: [
                  { callStartTime: { lt: sevenDaysAgo } },
                  { callStartTime: null, createdAt: { lt: sevenDaysAgo } },
                ],
              },
            ],
          },
        }),
        prisma.call_records.findMany({
          where: { AND: workloadConditions },
          select: { assignedOfficer: true, status: true, callStartTime: true, createdAt: true },
        }),
        prisma.call_records.count({
          where: { AND: [...baseConditions, unfinishedCondition] },
        }),
      ]);

    const cases = calls.map(transformCallToCase);

    const workloadByOfficer = new Map<string, { officer: string; value: string; total: number; active: number; overdue: number }>();
    for (const row of workloadRows) {
      const unassigned = isPlaceholderOfficer(row.assignedOfficer);
      const officer = unassigned ? 'Unassigned' : String(row.assignedOfficer).trim();
      const key = unassigned ? UNASSIGNED_OFFICER : officer;
      const entry = workloadByOfficer.get(key) || { officer, value: key, total: 0, active: 0, overdue: 0 };
      entry.total += 1;
      if (!isFinishedStatus(row.status)) {
        entry.active += 1;
        if (new Date(row.callStartTime ?? row.createdAt) < sevenDaysAgo) entry.overdue += 1;
      }
      workloadByOfficer.set(key, entry);
    }
    const workload = [...workloadByOfficer.values()].sort((a, b) => {
      if (a.value === UNASSIGNED_OFFICER) return -1;
      if (b.value === UNASSIGNED_OFFICER) return 1;
      return b.overdue - a.overdue || b.active - a.active || a.officer.localeCompare(b.officer);
    });

    return NextResponse.json({
      success: true,
      cases,
      total: totalCount,
      page,
      limit,
      stats: {
        totalCases: totalAllCount,
        openCases: openCount,
        inProgressCases: inProgressCount,
        pendingCases: pendingCount,
        resolvedCases: resolvedCount,
        closedCases: closedCount,
        overdueCases: overdueCount,
        activeCases: activeCount,
      },
      workload,
    });
  } catch (error) {
    console.error('Error fetching cases:', error);
    return NextResponse.json(
      {
        error: 'Failed to fetch cases',
        details: error instanceof Error ? { name: error.name, message: error.message } : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
