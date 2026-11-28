import { NextResponse } from 'next/server'
import { and, desc, eq, gte, lt, notInArray } from 'drizzle-orm'
import { getAccessUser, requireSuperAdmin } from '@/lib/access'
import { db } from '@/lib/db'
import { attendance, employees, payrollRecords, user } from '@/lib/db/schema'
import { attendanceDateKey, calculateAttendancePay, canCreditPayroll, countWorkingDays, indiaDateKey, indiaMonthBounds, isCompletedPayrollMonth, isWorkingDayKey, payrollCreditDate } from '@/lib/payroll'
import { sendPushToUser } from '@/lib/push'

function validMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export async function GET() {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const admin = session.role === 'super_admin'
  const records = await db
    .select()
    .from(payrollRecords)
    .where(admin ? undefined : and(eq(payrollRecords.userId, session.id), eq(payrollRecords.status, 'paid')))
    .orderBy(desc(payrollRecords.payrollMonth), desc(payrollRecords.id))
  return NextResponse.json(records)
}

export async function POST(request: Request) {
  if (!await requireSuperAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => ({}))
  const month = body.month
  if (!validMonth(month)) return NextResponse.json({ error: 'Select a valid payroll month.' }, { status: 400 })
  if (!isCompletedPayrollMonth(month)) return NextResponse.json({ error: 'Payroll can only be prepared for a completed month.' }, { status: 400 })

  const bounds = indiaMonthBounds(month)
  if (!bounds) return NextResponse.json({ error: 'Select a valid payroll month.' }, { status: 400 })
  const { start, end } = bounds
  const workingDays = countWorkingDays(month)
  const [staff, attendanceRows] = await Promise.all([
    db.select({ id: employees.id, userId: employees.userId, employeeCode: employees.employeeCode, department: employees.department, monthlySalary: employees.monthlySalary, name: user.name })
      .from(employees)
      .leftJoin(user, eq(employees.userId, user.id))
      .where(eq(employees.status, 'Active'))
      .orderBy(employees.id),
    db.select({ employeeId: attendance.employeeId, userId: attendance.userId, checkInAt: attendance.checkInAt })
      .from(attendance)
      .where(and(gte(attendance.checkInAt, start), lt(attendance.checkInAt, end))),
  ])

  const employeesById = new Map(staff.map((employee) => [employee.id, employee]))
  const attendanceDays = new Map<number, Set<string>>()
  for (const record of attendanceRows) {
    const employee = employeesById.get(record.employeeId)
    if (!employee || employee.userId !== record.userId) continue
    const day = attendanceDateKey(record.checkInAt)
    if (!day.startsWith(`${month}-`) || !isWorkingDayKey(day)) continue
    const days = attendanceDays.get(record.employeeId) ?? new Set<string>()
    days.add(day)
    attendanceDays.set(record.employeeId, days)
  }

  let processed = 0
  let preservedPaid = 0
  let removedInactiveDrafts = 0
  await db.transaction(async (transaction) => {
    const activeEmployeeIds = staff.map((employee) => employee.id)
    const staleDrafts = await transaction
      .delete(payrollRecords)
      .where(and(
        eq(payrollRecords.payrollMonth, month),
        eq(payrollRecords.status, 'pending'),
        activeEmployeeIds.length ? notInArray(payrollRecords.employeeId, activeEmployeeIds) : undefined,
      ))
      .returning({ id: payrollRecords.id })
    removedInactiveDrafts = staleDrafts.length

    const existingRows = await transaction.select().from(payrollRecords).where(eq(payrollRecords.payrollMonth, month))
    const existingByEmployee = new Map(existingRows.map((record) => [record.employeeId, record]))

    for (const employee of staff) {
      const attendedDays = attendanceDays.get(employee.id)?.size ?? 0
      const pay = calculateAttendancePay(Number(employee.monthlySalary), attendedDays, workingDays)
      const values = {
        employeeId: employee.id,
        userId: employee.userId,
        payrollMonth: month,
        employeeName: employee.name?.trim() || employee.employeeCode,
        employeeCode: employee.employeeCode,
        department: employee.department,
        currency: 'INR',
        monthlySalary: pay.monthlySalary.toFixed(2),
        workingDays: pay.workingDays,
        attendedDays: pay.attendedDays,
        unpaidDays: pay.unpaidDays,
        earnedSalary: pay.earnedSalary.toFixed(2),
        attendanceDeduction: pay.attendanceDeduction.toFixed(2),
        netSalary: pay.netSalary.toFixed(2),
        updatedAt: new Date(),
      }
      const existing = existingByEmployee.get(employee.id)
      if (existing?.status === 'paid') {
        preservedPaid += 1
        continue
      }
      if (existing) {
        await transaction.update(payrollRecords).set(values).where(and(eq(payrollRecords.id, existing.id), eq(payrollRecords.status, 'pending')))
      } else {
        await transaction.insert(payrollRecords).values(values).onConflictDoNothing()
      }
      processed += 1
    }
  })

  return NextResponse.json({ success: true, month, processed, preservedPaid, removedInactiveDrafts, preparedAt: indiaDateKey() })
}

export async function PATCH(request: Request) {
  if (!await requireSuperAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => ({}))
  const id = Number(body.id)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Select a valid payroll record.' }, { status: 400 })

  const [record] = await db.select().from(payrollRecords).where(eq(payrollRecords.id, id))
  if (!record) return NextResponse.json({ error: 'Payroll record not found.' }, { status: 404 })
  if (record.status === 'paid') return NextResponse.json({ error: 'This payroll has already been marked as credited.' }, { status: 409 })
  if (!canCreditPayroll(record.payrollMonth)) {
    return NextResponse.json({ error: `This payroll can be marked as credited from ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${payrollCreditDate(record.payrollMonth)}T12:00:00Z`))}.` }, { status: 400 })
  }

  const [updated] = await db.update(payrollRecords)
    .set({ status: 'paid', creditedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(payrollRecords.id, id), eq(payrollRecords.status, 'pending')))
    .returning()
  if (!updated) return NextResponse.json({ error: 'This payroll could not be credited. Refresh and try again.' }, { status: 409 })
  await sendPushToUser(updated.userId, {
    title: 'Salary slip available',
    body: `Your salary for ${updated.payrollMonth} has been credited. Your salary slip is ready.`,
    url: '/?module=payroll',
  })
  return NextResponse.json(updated)
}
