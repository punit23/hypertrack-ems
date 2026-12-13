import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { getAccessUser, requireSuperAdmin } from '@/lib/access'
import { db, ensureCompanyHolidaysTable } from '@/lib/db'
import { auditLogs, companyHolidays } from '@/lib/db/schema'
import { listCombinedHolidays } from '@/lib/holidays'

export async function GET() {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureCompanyHolidaysTable()
  const customRows = await db
    .select({ id: companyHolidays.id, date: companyHolidays.date, name: companyHolidays.name })
    .from(companyHolidays)
    .orderBy(asc(companyHolidays.date))

  return NextResponse.json(listCombinedHolidays(customRows))
}

export async function POST(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Only super admins can add holidays.' }, { status: 403 })

  await ensureCompanyHolidaysTable()
  const body = await request.json().catch(() => ({}))
  const date = typeof body.date === 'string' ? body.date.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : ''

  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) {
    return NextResponse.json({ error: 'Enter a valid holiday date (YYYY-MM-DD).' }, { status: 400 })
  }
  const parsed = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return NextResponse.json({ error: 'Enter a valid calendar date.' }, { status: 400 })
  }
  if (!name) {
    return NextResponse.json({ error: 'Holiday name is required.' }, { status: 400 })
  }

  try {
    const [created] = await db
      .insert(companyHolidays)
      .values({ date, name, createdByUserId: session.id })
      .onConflictDoUpdate({
        target: companyHolidays.date,
        set: { name },
      })
      .returning()

    await db
      .insert(auditLogs)
      .values({
        userId: session.id,
        action: 'holiday_saved',
        entityType: 'holiday',
        entityId: String(created.id),
        details: `${name} (${date})`,
      })
      .catch(() => undefined)

    return NextResponse.json(created, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Unable to save holiday.' }, { status: 400 })
  }
}

export async function DELETE(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Only super admins can remove holidays.' }, { status: 403 })

  await ensureCompanyHolidaysTable()
  const body = await request.json().catch(() => ({}))
  const id = Number(body.id)
  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json({ error: 'Choose a valid custom holiday.' }, { status: 400 })
  }

  const [deleted] = await db.delete(companyHolidays).where(eq(companyHolidays.id, id)).returning()
  if (!deleted) return NextResponse.json({ error: 'Holiday not found.' }, { status: 404 })

  await db
    .insert(auditLogs)
    .values({
      userId: session.id,
      action: 'holiday_deleted',
      entityType: 'holiday',
      entityId: String(id),
      details: `${deleted.name} (${deleted.date})`,
    })
    .catch(() => undefined)

  return NextResponse.json({ success: true })
}
