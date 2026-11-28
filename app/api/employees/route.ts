import { NextResponse } from 'next/server'
import { and, asc, eq } from 'drizzle-orm'
import { requireSuperAdmin } from '@/lib/access'
import { auth } from '@/lib/auth'
import { db, ensureScheduleColumns } from '@/lib/db'
import { employees, offices, user } from '@/lib/db/schema'
import { DEFAULT_WORK_END_TIME, DEFAULT_WORK_START_TIME, isValidWorkWindow, normalizeWorkTime } from '@/lib/work-schedule'

function normalizeMonthlySalary(value: unknown, fallback = '0.00') {
  if (value === undefined) return fallback
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999.99) return null
  return amount.toFixed(2)
}

async function requireAdmin() {
  return requireSuperAdmin()
}

export async function GET() {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  await ensureScheduleColumns()
  const rows = await db.select({ id: employees.id, userId: employees.userId, employeeCode: employees.employeeCode, department: employees.department, office: employees.office, status: employees.status, monthlySalary: employees.monthlySalary, workStartTime: employees.workStartTime, workEndTime: employees.workEndTime, createdAt: employees.createdAt, name: user.name, email: user.email }).from(employees).leftJoin(user, eq(employees.userId, user.id)).orderBy(asc(employees.id))
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  await ensureScheduleColumns()
  const body = await request.json().catch(() => ({}))
  if (!body.name || !body.email || !body.password || !body.employeeCode || !body.department) return NextResponse.json({ error: 'Name, email, password, employee code, and department are required' }, { status: 400 })
  if (String(body.password).length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  const monthlySalary = normalizeMonthlySalary(body.monthlySalary)
  if (monthlySalary === null) return NextResponse.json({ error: 'Enter a valid non-negative monthly salary.' }, { status: 400 })
  const workStartTime = normalizeWorkTime(body.workStartTime, DEFAULT_WORK_START_TIME)
  const workEndTime = normalizeWorkTime(body.workEndTime, DEFAULT_WORK_END_TIME)
  if (!workStartTime || !workEndTime || !isValidWorkWindow(workStartTime, workEndTime)) {
    return NextResponse.json({ error: 'Enter a valid working time window where end time is after start time.' }, { status: 400 })
  }
  const created = await auth.api.signUpEmail({ body: { name: String(body.name), email: String(body.email).toLowerCase(), password: String(body.password) } })
  if (!created.user) return NextResponse.json({ error: 'Unable to create employee account' }, { status: 400 })
  try {
    const [employee] = await db.insert(employees).values({ userId: created.user.id, employeeCode: String(body.employeeCode), department: String(body.department), office: body.office ? String(body.office) : 'Main Office', status: 'Active', monthlySalary, workStartTime, workEndTime }).returning()
    return NextResponse.json({ ...employee, name: created.user.name, email: created.user.email }, { status: 201 })
  } catch (error) {
    await db.delete(user).where(eq(user.id, created.user.id))
    return NextResponse.json({ error: error instanceof Error && error.message.includes('duplicate') ? 'Employee code or email already exists' : 'Unable to create employee' }, { status: 400 })
  }
}

export async function PATCH(request: Request) {
  const session = await requireAdmin()
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  await ensureScheduleColumns()

  const body = await request.json().catch(() => ({}))
  const employeeId = Number(body.id)
  if (!Number.isInteger(employeeId) || employeeId < 1) {
    return NextResponse.json({ error: 'Employee is required' }, { status: 400 })
  }

  const [currentEmployee] = await db.select().from(employees).where(eq(employees.id, employeeId))
  if (!currentEmployee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })

  const officeName = typeof body.office === 'string' ? body.office.trim() : ''
  if (officeName && officeName !== currentEmployee.office) {
    const [office] = await db
      .select({ name: offices.name })
      .from(offices)
      .where(and(eq(offices.userId, session.id), eq(offices.name, officeName)))
    if (!office) return NextResponse.json({ error: 'Select a valid office' }, { status: 400 })
  }

  const employeeUpdates: Partial<{ employeeCode: string; department: string; office: string; status: string; monthlySalary: string; workStartTime: string; workEndTime: string }> = {}
  if (body.monthlySalary !== undefined) {
    const monthlySalary = normalizeMonthlySalary(body.monthlySalary)
    if (monthlySalary === null) return NextResponse.json({ error: 'Enter a valid non-negative monthly salary.' }, { status: 400 })
    employeeUpdates.monthlySalary = monthlySalary
  }
  const nextStart = body.workStartTime !== undefined ? normalizeWorkTime(body.workStartTime, currentEmployee.workStartTime) : currentEmployee.workStartTime
  const nextEnd = body.workEndTime !== undefined ? normalizeWorkTime(body.workEndTime, currentEmployee.workEndTime) : currentEmployee.workEndTime
  if (!nextStart || !nextEnd || !isValidWorkWindow(nextStart, nextEnd)) {
    return NextResponse.json({ error: 'Enter a valid working time window where end time is after start time.' }, { status: 400 })
  }
  if (body.workStartTime !== undefined) employeeUpdates.workStartTime = nextStart
  if (body.workEndTime !== undefined) employeeUpdates.workEndTime = nextEnd
  if (typeof body.employeeCode === 'string' && body.employeeCode.trim()) employeeUpdates.employeeCode = body.employeeCode.trim()
  if (typeof body.department === 'string' && body.department.trim()) employeeUpdates.department = body.department.trim()
  if (officeName && officeName !== currentEmployee.office) employeeUpdates.office = officeName
  if (body.status === 'Active' || body.status === 'Inactive') employeeUpdates.status = body.status

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (body.name !== undefined && !name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  if (body.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 })
  }

  try {
    const employee = await db.transaction(async (transaction) => {
      const updatedEmployee = Object.keys(employeeUpdates).length
        ? (await transaction.update(employees).set(employeeUpdates).where(eq(employees.id, employeeId)).returning())[0]
        : currentEmployee
      if (!updatedEmployee) return null
      if (body.name !== undefined || body.email !== undefined) {
        await transaction.update(user).set({ ...(body.name !== undefined ? { name } : {}), ...(body.email !== undefined ? { email } : {}) }).where(eq(user.id, currentEmployee.userId))
      }
      return updatedEmployee
    })
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    return NextResponse.json(employee)
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      return NextResponse.json({ error: 'That email address or employee code is already in use' }, { status: 409 })
    }
    throw error
  }
}

export async function DELETE(request: Request) {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  if (!body.id) return NextResponse.json({ error: 'Employee is required' }, { status: 400 })
  const [employee] = await db.delete(employees).where(eq(employees.id, Number(body.id))).returning()
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
  await db.delete(user).where(eq(user.id, employee.userId))
  return NextResponse.json({ success: true })
}
