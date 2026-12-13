import { NextResponse } from 'next/server'
import { and, eq, gte, lt } from 'drizzle-orm'
import { db, ensureCompanyHolidaysTable, ensurePushNotificationDeliveriesTable, ensureScheduleColumns } from '@/lib/db'
import { attendance, companyHolidays, employees, pushNotificationDeliveries } from '@/lib/db/schema'
import { getDayOffLabel } from '@/lib/holidays'
import { sendPushToUser } from '@/lib/push'

export const runtime = 'nodejs'

function indiaNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date())
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await Promise.all([ensureScheduleColumns(), ensurePushNotificationDeliveriesTable(), ensureCompanyHolidaysTable()])
  const now = indiaNow()
  const customHolidayRows = await db.select().from(companyHolidays)
  const customHolidayMap = Object.fromEntries(customHolidayRows.map((row) => [row.date, row.name]))
  const dayOffLabel = getDayOffLabel(now.date, customHolidayMap)
  if (dayOffLabel) {
    return NextResponse.json({ date: now.date, skipped: dayOffLabel, sent: 0 })
  }
  const start = new Date(`${now.date}T00:00:00+05:30`)
  const end = new Date(start.getTime() + 86_400_000)
  const [activeEmployees, todayAttendance] = await Promise.all([
    db.select().from(employees).where(eq(employees.status, 'Active')),
    db.select().from(attendance).where(and(gte(attendance.checkInAt, start), lt(attendance.checkInAt, end))),
  ])

  let sent = 0
  for (const employee of activeEmployees) {
    const record = todayAttendance.find((item) => item.employeeId === employee.id && item.userId === employee.userId)
    const pending = [
      !record && now.time >= employee.workStartTime ? { key: `missed-checkin:${employee.id}:${now.date}`, title: 'Missed check-in', body: `Your shift started at ${employee.workStartTime}. Please check in to FrontCrewTrack.` } : null,
      record && !record.checkOutAt && now.time >= employee.workEndTime ? { key: `missed-checkout:${employee.id}:${now.date}`, title: 'Missed check-out', body: `Your shift ended at ${employee.workEndTime}. Please check out in FrontCrewTrack.` } : null,
    ].filter((item): item is { key: string; title: string; body: string } => item !== null)

    for (const notification of pending) {
      const delivered = await db.select({ id: pushNotificationDeliveries.id })
        .from(pushNotificationDeliveries)
        .where(eq(pushNotificationDeliveries.eventKey, notification.key))
      if (delivered.length) continue
      const count = await sendPushToUser(employee.userId, { ...notification, url: '/?module=attendance' })
      if (!count) continue
      const saved = await db.insert(pushNotificationDeliveries)
        .values({ userId: employee.userId, eventKey: notification.key })
        .onConflictDoNothing()
        .returning({ id: pushNotificationDeliveries.id })
      if (saved.length) sent += count
    }
  }

  return NextResponse.json({ date: now.date, sent })
}
