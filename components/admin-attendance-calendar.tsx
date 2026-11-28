'use client'

import { useMemo, useState } from 'react'
import { CalendarRange, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { formatDateKey, getDayOffLabel } from '@/lib/holidays'

type Attendance = { id: number; employeeId: number; checkInAt: string; checkOutAt: string | null; totalPausedSeconds: number; pausedAt: string | null; status: string }

type Props = { attendance: Attendance[]; names: Map<number, string | null> }

const formatMonth = (date: Date) => date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`

export function AdminAttendanceCalendar({ attendance, names }: Props) {
  const [month, setMonth] = useState(() => new Date())
  const [employee, setEmployee] = useState('all')
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1)
  const firstWeekday = monthStart.getDay()
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const employees = useMemo(() => Array.from(new Set(attendance.map((item) => item.employeeId))).sort((a, b) => a - b), [attendance])
  const visibleAttendance = attendance.filter((item) => employee === 'all' || String(item.employeeId) === employee)
  const byDay = useMemo(() => {
    const map = new Map<string, Attendance[]>()
    visibleAttendance.forEach((item) => map.set(item.checkInAt.slice(0, 10), [...(map.get(item.checkInAt.slice(0, 10)) ?? []), item]))
    return map
  }, [visibleAttendance])

  function exportDailySheet() {
    const rows = [['Date', 'Employee', 'Employee ID', 'Check-in', 'Check-out', 'Attendance status'], ...visibleAttendance
      .filter((item) => { const date = new Date(item.checkInAt); return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth() })
      .sort((a, b) => a.checkInAt.localeCompare(b.checkInAt))
      .map((item) => [item.checkInAt.slice(0, 10), names.get(item.employeeId) ?? `Employee #${item.employeeId}`, item.employeeId, item.checkInAt, item.checkOutAt ?? '', item.checkOutAt ? 'Completed' : item.status])]
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `daily-attendance-${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600"><CalendarRange /></div><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Employee calendar</p><h2 className="mt-1 text-xl font-bold text-slate-900">Daily attendance view</h2><p className="mt-1 text-sm text-slate-500">Review every employee&apos;s attendance by day, then export the month for counting.</p></div></div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"><select aria-label="Filter calendar by employee" value={employee} onChange={(event) => setEmployee(event.target.value)} className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm sm:w-auto"><option value="all">All employees</option>{employees.map((id) => <option key={id} value={id}>{names.get(id) ?? `Employee #${id}`}</option>)}</select><button onClick={exportDailySheet} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 sm:w-auto"><Download data-icon="inline-start" />Export sheet</button></div>
    </div>
    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-5"><button aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="grid size-10 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><ChevronLeft /></button><p className="font-bold text-slate-900">{formatMonth(month)}</p><button aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="grid size-10 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><ChevronRight /></button></div>
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div key={day} className="px-2 py-3">{day}</div>)}</div>
        <div className="grid grid-cols-7">{Array.from({ length: firstWeekday + daysInMonth }, (_, index) => { const day = index - firstWeekday + 1; if (day < 1) return <div key={`empty-${index}`} className="min-h-24 border-b border-r border-slate-100 bg-slate-50/40" />; const date = new Date(month.getFullYear(), month.getMonth(), day); const key = formatDateKey(date); const records = byDay.get(key) ?? []; const dayOffLabel = getDayOffLabel(key); return <div key={day} className={`min-h-24 border-b border-r border-slate-100 p-2 ${dayOffLabel ? 'bg-slate-50/80' : ''}`}><div className="flex items-center justify-between gap-1"><p className={`text-xs font-bold ${key === formatDateKey(new Date()) ? 'grid size-6 place-items-center rounded-full bg-blue-600 text-white' : 'text-slate-500'}`}>{day}</p>{dayOffLabel && <span className="truncate rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">{dayOffLabel}</span>}</div>{records.length > 0 && <div className="mt-2 flex flex-col gap-1">{records.slice(0, 2).map((record) => <div key={record.id} className={`truncate rounded-md px-1.5 py-1 text-[10px] font-bold ${record.checkOutAt ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{names.get(record.employeeId) ?? `#${record.employeeId}`} · {record.checkOutAt ? 'Present' : 'Open'}</div>)}{records.length > 2 && <p className="px-1 text-[10px] text-slate-400">+{records.length - 2} more</p>}</div>}</div> })}</div>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs font-semibold text-slate-500 sm:px-5"><span><i className="mr-2 inline-block size-2 rounded-full bg-emerald-500" />Completed</span><span><i className="mr-2 inline-block size-2 rounded-full bg-amber-500" />Open shift</span><span><i className="mr-2 inline-block size-2 rounded-full bg-slate-400" />Sunday / major Hindu holiday (Mon–Sat working)</span></div>
  </section>
}
