export const DEFAULT_WORK_START_TIME = '10:00'
export const DEFAULT_WORK_END_TIME = '19:00'

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/

/** Return true when a value is a valid 24-hour HH:MM string. */
export function isValidWorkTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value.trim())
}

/** Normalize an incoming time value, returning null when non-empty and invalid. */
export function normalizeWorkTime(value: unknown, fallback: string): string | null {
  if (value === undefined || value === null || String(value).trim() === '') return fallback
  const trimmed = String(value).trim()
  return TIME_PATTERN.test(trimmed) ? trimmed : null
}

/** Convert an HH:MM string to minutes since midnight. */
export function timeToMinutes(hhmm: string): number {
  const [hours, minutes] = hhmm.split(':').map(Number)
  return hours * 60 + minutes
}

/** Return true when start and end are valid HH:MM values with end strictly after start. */
export function isValidWorkWindow(startTime: string, endTime: string): boolean {
  if (!isValidWorkTime(startTime) || !isValidWorkTime(endTime)) return false
  return timeToMinutes(endTime) > timeToMinutes(startTime)
}

/** Format a 24-hour HH:MM string into readable 12-hour clock text (e.g. 10:00 AM). */
export function formatWorkTime12h(hhmm: string): string {
  const safe = isValidWorkTime(hhmm) ? hhmm : DEFAULT_WORK_START_TIME
  const [hours24, minutes] = safe.split(':').map(Number)
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${String(minutes).padStart(2, '0')} ${suffix}`
}

/** Combine a YYYY-MM-DD key and HH:MM time into a local Date. */
export function buildLocalDateTime(dateKey: string, hhmm: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number)
  const [hours, minutes] = hhmm.split(':').map(Number)
  return new Date(year, month - 1, day, hours, minutes, 0, 0)
}
