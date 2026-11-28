'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, LogIn, LogOut, MapPin } from 'lucide-react'
import { getDayOffLabel } from '@/lib/holidays'

type Employee = { id: number; name?: string | null; employeeCode: string }
type Attendance = { id: number; employeeId: number; checkInAt: string; checkOutAt: string | null; pausedAt: string | null; totalPausedSeconds: number; latitude: string | null; longitude: string | null; verificationStatus: string; status: string }

type Props = { records: Attendance[]; employees: Employee[]; names: Map<number, string | null>; onMark: (employeeId: number, action: 'checkin' | 'checkout', date?: string, time?: string) => Promise<void> }

const time = (value: string | null) => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) : '—'
const localDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const duration = (record: Attendance, now: number) => {
  const end = record.checkOutAt ? new Date(record.checkOutAt).getTime() : now
  const activePause = record.pausedAt ? Math.max(0, now - new Date(record.pausedAt).getTime()) : 0
  const totalMinutes = Math.max(0, Math.floor((end - new Date(record.checkInAt).getTime() - (record.totalPausedSeconds * 1000 + activePause)) / 60_000))
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`
}

export function AdminAttendanceTable({ records, employees, names, onMark }: Props) {
  const [busyKey, setBusyKey] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(new Date()))
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])
  const [checkInTime, setCheckInTime] = useState('10:00')
  const [checkOutTime, setCheckOutTime] = useState('19:00')
  const todayKey = localDateKey(new Date())
  const selectedDayOff = getDayOffLabel(selectedDate)
  const selectedDay = new Date(`${selectedDate}T12:00:00`).toDateString()
  const selectedRecords = new Map(records.filter((record) => new Date(record.checkInAt).toDateString() === selectedDay).map((record) => [record.employeeId, record]))

  async function mark(employeeId: number, action: 'checkin' | 'checkout') {
    setBusyKey(`${employeeId}-${action}`)
    await onMark(employeeId, action, selectedDate, action === 'checkin' ? checkInTime : checkOutTime)
    setBusyKey('')
  }

  return <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Admin controls</p><h2 className="mt-1 text-lg font-bold text-slate-900">Attendance by date</h2><p className="mt-1 text-sm text-slate-500">Record or complete attendance on an employee&apos;s behalf, including missed days. Actions are recorded in Audit logs.</p></div>
      <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center"><label className="col-span-2 flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start"><span>Attendance date</span><input aria-label="Attendance date" type="date" max={todayKey} value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} className="bg-transparent text-xs font-bold text-slate-900 outline-none" /></label>{selectedDayOff && <span className="col-span-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{selectedDayOff} · Holiday (excluded from payroll)</span>}<label className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start"><span>In</span><input aria-label="Admin check-in time" type="time" value={checkInTime} onChange={(event) => setCheckInTime(event.target.value)} className="bg-transparent text-xs font-bold text-slate-900 outline-none" /></label><label className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start"><span>Out</span><input aria-label="Admin check-out time" type="time" value={checkOutTime} onChange={(event) => setCheckOutTime(event.target.value)} className="bg-transparent text-xs font-bold text-slate-900 outline-none" /></label><div className="col-span-2 flex min-h-10 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 sm:col-span-1"><CheckCircle2 className="size-4 text-emerald-600" />{selectedRecords.size} marked</div></div>
    </div>
    <div className="divide-y divide-slate-100">{employees.map((employee) => { const record = selectedRecords.get(employee.id); const checkedIn = Boolean(record); const checkedOut = Boolean(record?.checkOutAt); const key = `${employee.id}-${checkedIn ? 'checkout' : 'checkin'}`; return <article key={employee.id} aria-label={`Attendance for ${names.get(employee.id) ?? employee.name ?? employee.employeeCode}`} className="grid min-w-0 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] lg:items-center"><div className="flex min-w-0 items-start justify-between gap-3 lg:block"><div className="min-w-0"><p className="break-words font-semibold text-slate-900">{names.get(employee.id) ?? employee.name ?? employee.employeeCode}</p><p className="mt-1 text-xs text-slate-400">{employee.employeeCode}</p></div><span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${checkedOut ? 'bg-emerald-50 text-emerald-700' : checkedIn ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}><Clock3 aria-hidden="true" className="size-3" />{checkedOut ? 'Completed' : checkedIn ? 'Working' : 'Not marked'}</span></div><dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4"><div className="min-w-0"><dt className="text-xs font-medium text-slate-400">Check-in</dt><dd className="mt-1 break-words text-slate-700">{time(record?.checkInAt ?? null)}</dd></div><div className="min-w-0"><dt className="text-xs font-medium text-slate-400">Check-out</dt><dd className="mt-1 break-words text-slate-700">{time(record?.checkOutAt ?? null)}</dd></div><div className="min-w-0"><dt className="text-xs font-medium text-slate-400">Time in office</dt><dd className="mt-1 break-words font-semibold text-slate-700">{record ? duration(record, now) : '—'}</dd></div><div className="min-w-0"><dt className="text-xs font-medium text-slate-400">Verification</dt><dd className="mt-1 break-words text-slate-700">{record?.verificationStatus ?? '—'}</dd></div></dl><button aria-label={`${checkedIn ? 'Check out' : 'Check in'} ${names.get(employee.id) ?? employee.name ?? employee.employeeCode}`} disabled={Boolean(record && checkedOut) || Boolean(busyKey)} onClick={() => mark(employee.id, checkedIn ? 'checkout' : 'checkin')} className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto ${checkedIn ? 'bg-slate-900 text-white hover:bg-slate-800' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>{checkedIn ? <LogOut aria-hidden="true" className="size-3.5" /> : <LogIn aria-hidden="true" className="size-3.5" />}{busyKey === key ? 'Saving…' : checkedIn ? 'Check out' : 'Check in'}</button></article> })}{!employees.length && <p className="px-5 py-10 text-center text-sm text-slate-400">No employees available.</p>}</div>
  </section>
}
