import { NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { getAccessUser } from '@/lib/access'
import { db, ensureLeadManagementTables, ensureLeaveRequestsTable } from '@/lib/db'
import { auditLogs, employees, leadActivities, leads, leaveRequests, user } from '@/lib/db/schema'
import { indiaDateKey } from '@/lib/payroll'

async function getUser() {
  const session = await getAccessUser()
  if (!session) throw new Error('Unauthorized')
  return session
}

function normalizeAuditDetails(raw: string) {
  if (!raw) return ''
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      const parsed = JSON.parse(raw)
      if (typeof parsed === 'string') return parsed
    } catch {
      return raw
    }
  }
  return raw
}

export async function GET(request: Request) {
  try {
    const currentUser = await getUser()
    const isSuperAdmin = currentUser.role === 'super_admin'
    await Promise.all([ensureLeaveRequestsTable(), ensureLeadManagementTables()])

    const [rows, userRows, employeeRows, leaveRows, leadRows] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(isSuperAdmin ? undefined : eq(auditLogs.userId, currentUser.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(500),
      db.select({ id: user.id, name: user.name, email: user.email, role: user.role }).from(user),
      db
        .select({
          id: employees.id,
          userId: employees.userId,
          employeeCode: employees.employeeCode,
          department: employees.department,
        })
        .from(employees),
      db.select({ id: leaveRequests.id, employeeId: leaveRequests.employeeId }).from(leaveRequests),
      db.select({ id: leads.id, assignedToUserId: leads.assignedToUserId }).from(leads),
    ])

    const userMap = new Map(userRows.map((row) => [row.id, row]))
    const employeeById = new Map(employeeRows.map((emp) => [emp.id, emp]))
    const employeeByUserId = new Map(employeeRows.map((emp) => [emp.userId, emp]))
    const leaveEmployeeById = new Map(leaveRows.map((row) => [row.id, row.employeeId]))
    const leadAssigneeById = new Map(leadRows.map((row) => [row.id, row.assignedToUserId]))
    const activityLeadMap = rows.some((r) => r.entityType === 'lead_activity')
      ? new Map(
          (await db.select({ id: leadActivities.id, leadId: leadActivities.leadId }).from(leadActivities)).map((row) => [
            row.id,
            row.leadId,
          ]),
        )
      : new Map<number, number>()

    const enriched = rows.map((log) => {
      const actor = userMap.get(log.userId)
      const numericEntityId = log.entityId && /^\d+$/.test(log.entityId) ? Number(log.entityId) : null

      let targetEmployee =
        (log.entityType === 'attendance' || log.entityType === 'employee') && numericEntityId !== null
          ? employeeById.get(numericEntityId)
          : undefined

      if (!targetEmployee && log.entityType === 'leave_request' && numericEntityId !== null) {
        const leaveEmpId = leaveEmployeeById.get(numericEntityId)
        if (leaveEmpId !== undefined) targetEmployee = employeeById.get(leaveEmpId)
      }

      if (!targetEmployee && log.entityType === 'lead' && numericEntityId !== null) {
        const assigneeUserId = leadAssigneeById.get(numericEntityId)
        targetEmployee = employeeByUserId.get(log.userId) ?? (assigneeUserId ? employeeByUserId.get(assigneeUserId) : undefined)
      }

      if (!targetEmployee && log.entityType === 'lead_activity' && numericEntityId !== null) {
        const leadId = activityLeadMap.get(numericEntityId)
        const assigneeUserId = leadId !== undefined ? leadAssigneeById.get(leadId) : undefined
        targetEmployee = employeeByUserId.get(log.userId) ?? (assigneeUserId ? employeeByUserId.get(assigneeUserId) : undefined)
      }

      if (!targetEmployee) {
        targetEmployee = employeeByUserId.get(log.userId)
      }

      const employeeUser = targetEmployee ? userMap.get(targetEmployee.userId) : undefined
      return {
        ...log,
        details: normalizeAuditDetails(log.details),
        actorName: actor?.name ?? 'Unknown user',
        actorEmail: actor?.email ?? '',
        actorRole: actor?.role ?? 'employee',
        employeeId: targetEmployee?.id ?? null,
        employeeUserId: targetEmployee?.userId ?? null,
        employeeName: employeeUser?.name ?? null,
        employeeCode: targetEmployee?.employeeCode ?? null,
        employeeDepartment: targetEmployee?.department ?? null,
      }
    })

    const { searchParams } = new URL(request.url)
    const employeeIdFilter = searchParams.get('employeeId')
    const entityTypeFilter = searchParams.get('entityType')
    const actionFilter = searchParams.get('action')
    const fromFilter = searchParams.get('from')
    const toFilter = searchParams.get('to')
    const queryFilter = searchParams.get('q')?.trim().toLowerCase() ?? ''

    const filtered = enriched.filter((item) => {
      if (employeeIdFilter === 'system' && item.employeeId !== null) return false
      if (employeeIdFilter && employeeIdFilter !== 'all' && employeeIdFilter !== 'system') {
        if (String(item.employeeId ?? '') !== employeeIdFilter) return false
      }
      if (entityTypeFilter && entityTypeFilter !== 'all' && item.entityType !== entityTypeFilter) return false
      if (actionFilter && actionFilter !== 'all' && item.action !== actionFilter) return false
      const dateKey = indiaDateKey(new Date(item.createdAt))
      if (fromFilter && dateKey < fromFilter) return false
      if (toFilter && dateKey > toFilter) return false
      if (queryFilter) {
        const haystack = [
          item.action,
          item.entityType,
          item.entityId ?? '',
          item.details,
          item.actorName,
          item.actorEmail,
          item.employeeName ?? '',
          item.employeeCode ?? '',
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(queryFilter)) return false
      }
      return true
    })

    return NextResponse.json(filtered)
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
}

export async function POST(request: Request) {
  try {
    const currentUser = await getUser()
    const body = await request.json()
    if (!body.action || !body.entityType) {
      return NextResponse.json({ error: 'Action and entity type are required.' }, { status: 400 })
    }
    const details =
      typeof body.details === 'string'
        ? body.details
        : body.details
          ? JSON.stringify(body.details)
          : ''
    const [row] = await db
      .insert(auditLogs)
      .values({
        userId: currentUser.id,
        action: String(body.action),
        entityType: String(body.entityType),
        entityId: body.entityId ? String(body.entityId) : null,
        details,
      })
      .returning()
    return NextResponse.json(row, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Unable to create audit log.' }, { status: 400 })
  }
}

export async function DELETE() {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.role !== 'super_admin') return NextResponse.json({ error: 'Only super admins can clear audit logs.' }, { status: 403 })
  await db.delete(auditLogs)
  return NextResponse.json({ success: true })
}
