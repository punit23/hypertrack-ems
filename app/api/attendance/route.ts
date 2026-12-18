import { NextResponse } from 'next/server'
import { and, desc, eq } from 'drizzle-orm'
import { getAccessUser } from '@/lib/access'
import { db, ensureAttendanceLocationColumns, ensureCompanyHolidaysTable, ensureScheduleColumns } from '@/lib/db'
import { attendance, companyHolidays, employees, offices } from '@/lib/db/schema'
import { getDayOffLabel } from '@/lib/holidays'
import { indiaDateKey } from '@/lib/payroll'

async function resolveLiveLocationLabel(
  latitude: number,
  longitude: number,
  officeName: string,
  distanceM: number,
  officeAddress?: string | null,
) {
  const distanceNote = `${distanceM}m from ${officeName}`
  const fallback = officeAddress?.trim()
    ? `${officeAddress.trim()} · ${distanceNote}`
    : `${officeName} (${distanceM}m away)`

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&zoom=18&addressdetails=1`,
      {
        headers: { 'User-Agent': 'FrontCrewEMS/1.0', 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(3500),
      },
    )
    if (response.ok) {
      const payload = await response.json().catch(() => null) as {
        address?: Record<string, string | undefined>
        display_name?: string
      } | null
      const addr = payload?.address
      const streetLine = [
        addr?.house_number,
        addr?.amenity || addr?.building || addr?.office || addr?.shop || addr?.commercial,
        addr?.road || addr?.pedestrian || addr?.footway,
      ]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join(' ')
      const detailedParts = [
        streetLine,
        addr?.neighbourhood || addr?.quarter || addr?.suburb || addr?.residential || addr?.locality,
        addr?.city_district || addr?.city || addr?.town || addr?.village,
        addr?.state,
        addr?.postcode,
      ].filter((part): part is string => Boolean(part && part.trim()))
      const formatted = detailedParts.length
        ? Array.from(new Set(detailedParts)).join(', ')
        : payload?.display_name?.split(',').slice(0, 6).map((part) => part.trim()).filter(Boolean).join(', ')
      if (formatted) return `${formatted} (${distanceNote})`
    }
  } catch {
    // Fall through to secondary reverse geocoder
  }

  try {
    const response = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&localityLanguage=en`,
      { signal: AbortSignal.timeout(2500) },
    )
    if (response.ok) {
      const payload = await response.json().catch(() => null) as {
        locality?: string
        city?: string
        principalSubdivision?: string
        postcode?: string
      } | null
      const parts = [
        payload?.locality,
        payload?.city,
        payload?.principalSubdivision,
        payload?.postcode,
      ].filter((part): part is string => Boolean(part && part.trim()))
      const formatted = Array.from(new Set(parts)).join(', ')
      if (formatted) return `${formatted} (${distanceNote})`
    }
  } catch {
    // Fall back to office address label below
  }

  return fallback
}
const distanceMeters = (latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number) => {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = radians(latitudeB - latitudeA)
  const longitudeDelta = radians(longitudeB - longitudeA)
  const halfChord = Math.min(1, Math.max(0, Math.sin(latitudeDelta / 2) ** 2 + Math.cos(radians(latitudeA)) * Math.cos(radians(latitudeB)) * Math.sin(longitudeDelta / 2) ** 2))
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(halfChord), Math.sqrt(1 - halfChord))
}
const localDateKeyAtOffset = (date: Date, timezoneOffsetMinutes: number) => {
  const localDate = new Date(date.getTime() - timezoneOffsetMinutes * 60_000)
  return `${localDate.getUTCFullYear()}-${String(localDate.getUTCMonth() + 1).padStart(2, '0')}-${String(localDate.getUTCDate()).padStart(2, '0')}`
}

export async function GET() {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await Promise.all([ensureScheduleColumns(), ensureCompanyHolidaysTable(), ensureAttendanceLocationColumns()])

  const isAdmin = session.role === 'super_admin'
  const employeeRows = await db
    .select()
    .from(employees)
    .where(isAdmin ? undefined : eq(employees.userId, session.id))
    .orderBy(employees.id)
  const attendanceRows = await db
    .select()
    .from(attendance)
    .where(isAdmin ? undefined : eq(attendance.userId, session.id))
    .orderBy(desc(attendance.checkInAt))
  const officeRows = isAdmin
    ? await db.select().from(offices).where(eq(offices.userId, session.id)).orderBy(offices.id)
    : []
  const customHolidayRows = await db.select().from(companyHolidays).orderBy(companyHolidays.date)
  const customHolidays = Object.fromEntries(customHolidayRows.map((row) => [row.date, row.name]))

  return NextResponse.json({
    user: { id: session.id, name: session.name, email: session.email, image: session.image ?? null, role: session.role },
    employees: employeeRows,
    attendance: attendanceRows,
    offices: officeRows,
    customHolidays,
  })
}

export async function POST(request: Request) {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureAttendanceLocationColumns()

  const body = await request.json().catch(() => ({}))
  const action = body.action as 'checkin' | 'checkout' | 'pause' | 'resume' | 'admin_mark' | undefined
  const isAdmin = session.role === 'super_admin'
  if (!['checkin', 'checkout', 'pause', 'resume', 'admin_mark'].includes(action ?? '')) return NextResponse.json({ error: 'Choose a valid attendance action' }, { status: 400 })
  if (action === 'admin_mark' && !isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const employeeId = Number(body.employeeId)
  if (!Number.isInteger(employeeId)) return NextResponse.json({ error: 'Employee is required' }, { status: 400 })

  const employeeRows = await db
    .select()
    .from(employees)
    .where(and(eq(employees.id, employeeId), ...(isAdmin ? [] : [eq(employees.userId, session.id)])))
  const employee = employeeRows[0]
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
  if (!isAdmin && employee.status !== 'Active') {
    return NextResponse.json({ error: 'Inactive employees cannot record attendance' }, { status: 403 })
  }

  const employeeTodayKey = indiaDateKey()
  if (!isAdmin) {
    await ensureCompanyHolidaysTable()
    const customHolidayRows = await db.select().from(companyHolidays)
    const customHolidayMap = Object.fromEntries(customHolidayRows.map((row) => [row.date, row.name]))
    const dayOffLabel = getDayOffLabel(employeeTodayKey, customHolidayMap)
    if (dayOffLabel) {
      return NextResponse.json(
        { error: `Office is closed today (${dayOffLabel}). Check-in and check-out are disabled on Sundays and holidays.` },
        { status: 403 }
      )
    }
  }

  let verifiedAccuracy: number | null = null
  let resolvedLocationLabel: string | null = null

  if (!isAdmin && (action === 'checkin' || action === 'checkout')) {
    const latitude = body.latitude
    const longitude = body.longitude
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return NextResponse.json({ error: 'Location access is required to check in or out. Enable device location and allow FrontCrewTrack or your browser to share your precise location, then try again.' }, { status: 400 })
    }

    const assignedOffices = await db.select().from(offices).where(and(eq(offices.name, employee.office), eq(offices.status, 'Active')))
    if (!assignedOffices.length) {
      return NextResponse.json({ error: `No active geofence is configured for your assigned office (${employee.office}). Contact your administrator.` }, { status: 403 })
    }
    if (assignedOffices.length > 1) {
      return NextResponse.json({ error: `More than one active geofence matches your assigned office (${employee.office}). Contact your administrator to resolve the office setup.` }, { status: 409 })
    }

    const office = assignedOffices[0]
    const distance = distanceMeters(latitude, longitude, Number(office.latitude), Number(office.longitude))
    if (distance > office.radiusMeters) {
      return NextResponse.json({ error: `You are outside the ${employee.office} geofence (about ${Math.round(distance)} m away; the configured range is ${office.radiusMeters} m). Move within the office boundary and share your location to ${action === 'checkin' ? 'check in' : 'check out'}.` }, { status: 403 })
    }
    verifiedAccuracy = typeof body.accuracy === 'number' && Number.isFinite(body.accuracy) && body.accuracy >= 0
      ? Math.round(body.accuracy)
      : null
    resolvedLocationLabel = await resolveLiveLocationLabel(
      latitude,
      longitude,
      office.name,
      Math.round(distance),
      office.address,
    )
  }

  const existing = await db
    .select()
    .from(attendance)
    .where(and(eq(attendance.employeeId, employee.id), eq(attendance.userId, employee.userId)))
    .orderBy(desc(attendance.checkInAt))
  const requestedDateKey = typeof body.date === 'string' ? body.date : employeeTodayKey
  const requestedTime = isAdmin ? (typeof body.time === 'string' ? body.time : action === 'checkout' ? '19:00' : '10:00') : '00:00'
  const timezoneOffsetMinutes = isAdmin && Number.isInteger(body.timezoneOffsetMinutes) ? body.timezoneOffsetMinutes as number : new Date().getTimezoneOffset()
  const currentTimezoneOffsetMinutes = isAdmin && Number.isInteger(body.currentTimezoneOffsetMinutes) ? body.currentTimezoneOffsetMinutes as number : timezoneOffsetMinutes
  if (isAdmin && [timezoneOffsetMinutes, currentTimezoneOffsetMinutes].some((offset) => !Number.isInteger(offset) || Math.abs(offset) > 840)) return NextResponse.json({ error: 'A valid timezone is required' }, { status: 400 })
  const todayKey = isAdmin ? localDateKeyAtOffset(new Date(), currentTimezoneOffsetMinutes) : employeeTodayKey
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDateKey)) return NextResponse.json({ error: 'A valid attendance date is required' }, { status: 400 })
  if (!isAdmin && requestedDateKey !== todayKey) return NextResponse.json({ error: 'Employees can only mark attendance for today' }, { status: 403 })
  if (isAdmin && requestedDateKey > todayKey) return NextResponse.json({ error: 'Attendance cannot be recorded for a future date' }, { status: 400 })
  const target = existing.find((entry) => isAdmin ? localDateKeyAtOffset(new Date(entry.checkInAt), timezoneOffsetMinutes) === requestedDateKey : indiaDateKey(new Date(entry.checkInAt)) === requestedDateKey)

  if (action === 'admin_mark') {
    const checkInTime = typeof body.checkInTime === 'string' ? body.checkInTime : ''
    const checkOutTime = typeof body.checkOutTime === 'string' && body.checkOutTime.trim() ? body.checkOutTime.trim() : null
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(checkInTime)) return NextResponse.json({ error: 'A valid check-in time is required' }, { status: 400 })
    if (checkOutTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(checkOutTime)) return NextResponse.json({ error: 'A valid check-out time is required' }, { status: 400 })

    const checkInAt = typeof body.checkInTimestamp === 'string' ? new Date(body.checkInTimestamp) : new Date(`${requestedDateKey}T${checkInTime}:00`)
    if (Number.isNaN(checkInAt.getTime()) || localDateKeyAtOffset(checkInAt, timezoneOffsetMinutes) !== requestedDateKey) {
      return NextResponse.json({ error: 'A valid check-in date and time are required' }, { status: 400 })
    }
    if (checkInAt.getTime() > Date.now()) return NextResponse.json({ error: 'Check-in cannot be recorded in the future' }, { status: 400 })

    let checkOutAt: Date | null = null
    if (checkOutTime) {
      checkOutAt = typeof body.checkOutTimestamp === 'string' ? new Date(body.checkOutTimestamp) : new Date(`${requestedDateKey}T${checkOutTime}:00`)
      if (Number.isNaN(checkOutAt.getTime()) || localDateKeyAtOffset(checkOutAt, timezoneOffsetMinutes) !== requestedDateKey) {
        return NextResponse.json({ error: 'A valid check-out date and time are required' }, { status: 400 })
      }
      if (checkOutAt.getTime() < checkInAt.getTime()) return NextResponse.json({ error: 'Check-out must be after check-in' }, { status: 400 })
      if (checkOutAt.getTime() > Date.now()) return NextResponse.json({ error: 'Check-out cannot be recorded in the future' }, { status: 400 })
    }

    if (target) {
      const [updated] = await db
        .update(attendance)
        .set({
          checkInAt,
          checkOutAt,
          ...(checkOutAt ? { pausedAt: null } : {}),
          verificationStatus: 'Admin recorded',
          status: requestedDateKey !== todayKey ? 'Backdated' : 'On time',
        })
        .where(eq(attendance.id, target.id))
        .returning()
      return NextResponse.json(updated)
    }

    const [created] = await db
      .insert(attendance)
      .values({
        userId: employee.userId,
        employeeId: employee.id,
        checkInAt,
        checkOutAt,
        verificationStatus: 'Admin recorded',
        status: requestedDateKey !== todayKey ? 'Backdated' : 'On time',
      })
      .returning()
    return NextResponse.json(created, { status: 201 })
  }

  if (isAdmin && !/^([01]\d|2[0-3]):[0-5]\d$/.test(requestedTime)) return NextResponse.json({ error: 'A valid attendance date and time are required' }, { status: 400 })
  const requestedDate = !isAdmin
    ? new Date()
    : typeof body.timestamp === 'string'
      ? new Date(body.timestamp)
      : new Date(`${requestedDateKey}T${requestedTime}:00`)
  const actualDateKey = isAdmin ? localDateKeyAtOffset(requestedDate, timezoneOffsetMinutes) : indiaDateKey(requestedDate)
  if (Number.isNaN(requestedDate.getTime()) || (isAdmin && actualDateKey !== requestedDateKey)) return NextResponse.json({ error: 'A valid attendance date is required' }, { status: 400 })

  if (action === 'checkout') {
    if (!target) return NextResponse.json({ error: 'Check in first' }, { status: 400 })
    if (target.checkOutAt) return NextResponse.json(target)
    if (requestedDate.getTime() < new Date(target.checkInAt).getTime()) return NextResponse.json({ error: 'Check-out must be after check-in' }, { status: 400 })
    if (isAdmin && requestedDate.getTime() > Date.now()) return NextResponse.json({ error: 'Attendance cannot be recorded in the future' }, { status: 400 })
    const totalPausedSeconds = (target.totalPausedSeconds ?? 0) + (target.pausedAt ? Math.max(0, Math.floor((Date.now() - new Date(target.pausedAt).getTime()) / 1000)) : 0)
    const checkoutAt = isAdmin ? requestedDate : new Date()
    const [updated] = await db
      .update(attendance)
      .set({
        checkOutAt: checkoutAt,
        pausedAt: null,
        totalPausedSeconds,
        ...(!isAdmin
          ? {
              checkOutLatitude: String(body.latitude),
              checkOutLongitude: String(body.longitude),
              checkOutAccuracy: verifiedAccuracy,
              checkOutAddress: resolvedLocationLabel,
            }
          : {}),
      })
      .where(eq(attendance.id, target.id))
      .returning()
    return NextResponse.json(updated)
  }

  if (action === 'checkin' && isAdmin && requestedDate.getTime() > Date.now()) return NextResponse.json({ error: 'Attendance cannot be recorded in the future' }, { status: 400 })

  if (action === 'pause' || action === 'resume') {
    if (!target) return NextResponse.json({ error: 'Check in first' }, { status: 400 })
    if (target.checkOutAt) return NextResponse.json({ error: 'Shift already completed' }, { status: 400 })
    if (action === 'pause') {
      if (target.pausedAt) return NextResponse.json(target)
      const [updated] = await db.update(attendance).set({ pausedAt: new Date(), status: 'Paused' }).where(eq(attendance.id, target.id)).returning()
      return NextResponse.json(updated)
    }
    const totalPausedSeconds = (target.totalPausedSeconds ?? 0) + (target.pausedAt ? Math.max(0, Math.floor((Date.now() - new Date(target.pausedAt).getTime()) / 1000)) : 0)
    const [updated] = await db.update(attendance).set({ pausedAt: null, totalPausedSeconds, status: 'On time' }).where(eq(attendance.id, target.id)).returning()
    return NextResponse.json(updated)
  }

  if (target) return NextResponse.json(target)
  const [created] = await db.insert(attendance).values({
    userId: employee.userId,
    employeeId: employee.id,
    checkInAt: requestedDate,
    latitude: body.latitude?.toString(),
    longitude: body.longitude?.toString(),
    checkInAccuracy: !isAdmin ? verifiedAccuracy : null,
    checkInAddress: !isAdmin ? resolvedLocationLabel : null,
    verificationStatus: isAdmin ? 'Admin recorded' : 'Verified',
    status: isAdmin && requestedDateKey !== todayKey ? 'Backdated' : 'On time',
  }).returning()
  return NextResponse.json(created, { status: 201 })
}
