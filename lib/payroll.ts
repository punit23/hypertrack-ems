import { isWorkingDayKey } from '@/lib/holidays'

export { isWorkingDayKey }

export type AttendancePay = {
  monthlySalary: number
  workingDays: number
  attendedDays: number
  unpaidDays: number
  earnedSalary: number
  attendanceDeduction: number
  netSalary: number
}

export function indiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function previousCompletedMonth() {
  const [year, month] = indiaDateKey().slice(0, 7).split('-').map(Number)
  const previous = new Date(Date.UTC(year, month - 2, 1))
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`
}

export function isCompletedPayrollMonth(month: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month < indiaDateKey().slice(0, 7)
}

export function payrollCreditDate(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return ''
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, monthNumber, 8))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function canCreditPayroll(month: string) {
  return indiaDateKey() >= payrollCreditDate(month)
}

export function countWorkingDays(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 0
  const [year, monthNumber] = month.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  let workingDays = 0
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${month}-${String(day).padStart(2, '0')}`
    if (isWorkingDayKey(key)) workingDays += 1
  }
  return workingDays
}

export function indiaMonthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null
  const [year, monthNumber] = month.split('-').map(Number)
  const next = new Date(Date.UTC(year, monthNumber, 1))
  const nextMonth = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`
  return {
    start: new Date(`${month}-01T00:00:00+05:30`),
    end: new Date(`${nextMonth}-01T00:00:00+05:30`),
  }
}

export function attendanceDateKey(value: string | Date) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : indiaDateKey(date)
}

export function calculateAttendancePay(monthlySalary: number, attendedDays: number, workingDays: number): AttendancePay {
  const salary = Number.isFinite(monthlySalary) && monthlySalary > 0 ? monthlySalary : 0
  const safeWorkingDays = Math.max(workingDays, 0)
  const safeAttendedDays = Math.min(Math.max(attendedDays, 0), safeWorkingDays)
  const earnedSalary = safeWorkingDays ? Math.round((salary * 100 * safeAttendedDays) / safeWorkingDays) / 100 : 0
  const attendanceDeduction = Math.round((salary - earnedSalary) * 100) / 100
  return {
    monthlySalary: salary,
    workingDays: safeWorkingDays,
    attendedDays: safeAttendedDays,
    unpaidDays: Math.max(safeWorkingDays - safeAttendedDays, 0),
    earnedSalary,
    attendanceDeduction,
    netSalary: earnedSalary,
  }
}

export function formatINR(amount: number | string) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(amount) || 0)
}

export function formatPayrollMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 'Select a month'
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

export function formatIndiaDate(date: string | Date) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date))
}
