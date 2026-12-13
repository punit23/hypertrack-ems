/**
 * Major Indian festival & national holidays (YYYY-MM-DD).
 * Weekly schedule is Monday–Saturday (6 working days/week), with Sunday off.
 */
export const MAJOR_HINDU_FESTIVALS_INDIA: Record<string, string> = {
  // 2025
  '2025-01-14': 'Makar Sankranti',
  '2025-01-26': 'Republic Day',
  '2025-02-26': 'Maha Shivaratri',
  '2025-03-14': 'Holi',
  '2025-03-19': 'Rangpanchami',
  '2025-04-06': 'Ram Navami',
  '2025-08-09': 'Raksha Bandhan',
  '2025-08-15': 'Independence Day / Janmashtami',
  '2025-08-27': 'Ganesh Chaturthi',
  '2025-10-02': 'Gandhi Jayanti / Dussehra',
  '2025-10-20': 'Diwali',

  // 2026
  '2026-01-14': 'Makar Sankranti',
  '2026-01-26': 'Republic Day',
  '2026-02-15': 'Maha Shivaratri',
  '2026-03-04': 'Holi',
  '2026-03-08': 'Rangpanchami',
  '2026-03-26': 'Ram Navami',
  '2026-08-15': 'Independence Day',
  '2026-08-28': 'Raksha Bandhan',
  '2026-09-04': 'Janmashtami',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-08': 'Diwali',

  // 2027
  '2027-01-15': 'Makar Sankranti',
  '2027-01-26': 'Republic Day',
  '2027-03-06': 'Maha Shivaratri',
  '2027-03-22': 'Holi',
  '2027-03-27': 'Rangpanchami',
  '2027-04-15': 'Ram Navami',
  '2027-08-15': 'Independence Day / Raksha Bandhan',
  '2027-08-25': 'Janmashtami',
  '2027-09-04': 'Ganesh Chaturthi',
  '2027-10-02': 'Gandhi Jayanti',
  '2027-10-09': 'Dussehra',
  '2027-10-29': 'Diwali',
}

export type HolidayItem = {
  id?: number
  date: string
  name: string
  category: 'Major Holiday' | 'Custom'
  isCustom: boolean
}

/** Format a local Date as YYYY-MM-DD. */
export function formatDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseDateKeyUTC(dateKey: string): Date | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(dateKey)) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return date
}

/** Return the festival/holiday name if the date key is a built-in holiday. */
export function getHolidayName(dateKey: string, customHolidays?: Record<string, string>): string | undefined {
  return customHolidays?.[dateKey] ?? MAJOR_HINDU_FESTIVALS_INDIA[dateKey]
}

/** Return whether a YYYY-MM-DD key falls on Sunday (the weekly off day). */
export function isSundayKey(dateKey: string): boolean {
  const date = parseDateKeyUTC(dateKey)
  return date ? date.getUTCDay() === 0 : false
}

/**
 * Return the day-off label (holiday name or 'Sunday') for a Date or YYYY-MM-DD key,
 * or undefined when the date is a scheduled Monday–Saturday working day.
 */
export function getDayOffLabel(dateOrKey: Date | string, customHolidays?: Record<string, string>): string | undefined {
  const key = typeof dateOrKey === 'string' ? dateOrKey : formatDateKey(dateOrKey)
  const holiday = getHolidayName(key, customHolidays)
  if (holiday) return holiday
  return isSundayKey(key) ? 'Sunday' : undefined
}

/**
 * Return true when a YYYY-MM-DD key is a scheduled working day
 * (Monday through Saturday, excluding holidays).
 */
export function isWorkingDayKey(dateKey: string, customHolidays?: Record<string, string>): boolean {
  const date = parseDateKeyUTC(dateKey)
  if (!date) return false
  const weekday = date.getUTCDay()
  if (weekday === 0) return false
  return !getHolidayName(dateKey, customHolidays)
}

/** Return sorted list of built-in major holidays combined with optional custom holidays. */
export function listCombinedHolidays(customRows: { id: number; date: string; name: string }[] = []): HolidayItem[] {
  const byDate = new Map<string, HolidayItem>()
  for (const [date, name] of Object.entries(MAJOR_HINDU_FESTIVALS_INDIA)) {
    byDate.set(date, { date, name, category: 'Major Holiday', isCustom: false })
  }
  for (const row of customRows) {
    byDate.set(row.date, { id: row.id, date: row.date, name: row.name, category: 'Custom', isCustom: true })
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date))
}
