'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, Bell, BellRing, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, MapPin, Navigation, X } from 'lucide-react'
import { formatDateKey, getDayOffLabel } from '@/lib/holidays'
import { DEFAULT_WORK_END_TIME, DEFAULT_WORK_START_TIME, formatWorkTime12h } from '@/lib/work-schedule'
import type { ReminderStatus } from '@/lib/attendance-notifications'

export type EmployeeAttendanceRecord = {
  id: number
  checkInAt: string
  checkOutAt: string | null
  status: string
  verificationStatus: string
  checkInAddress?: string | null
  checkOutAddress?: string | null
  totalPausedSeconds?: number
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'
}

export function EmployeeDashboard({ records, now }: { records: EmployeeAttendanceRecord[]; now: number }) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily')
  const today = new Date(now)
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (period === 'weekly') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  if (period === 'monthly') start.setDate(1)
  const periodRecords = records.filter((record) => {
    const checkIn = new Date(record.checkInAt)
    return checkIn >= start && checkIn <= today
  }).sort((a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime())
  const completed = periodRecords.filter((record) => record.checkOutAt).length
  const open = periodRecords.length - completed
  const totalMinutes = periodRecords.reduce((total, record) => {
    const end = record.checkOutAt ? new Date(record.checkOutAt).getTime() : now
    const elapsed = Math.max(0, end - new Date(record.checkInAt).getTime() - (record.totalPausedSeconds ?? 0) * 1000)
    return total + Math.floor(elapsed / 60000)
  }, 0)
  const periodTitle = period === 'daily' ? 'Today' : period === 'weekly' ? 'This week' : 'This month'

  return <div className="flex flex-col gap-6">
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Your work overview</p><h2 className="mt-2 text-xl font-bold text-slate-900">{periodTitle}</h2><p className="mt-1 text-sm text-slate-500">Review your work time and shift activity by period.</p></div>
        <div aria-label="Dashboard date range" className="inline-flex w-fit rounded-xl bg-slate-100 p-1" role="group">{(['daily', 'weekly', 'monthly'] as const).map((option) => <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)} className={`rounded-lg px-3 py-2 text-xs font-bold capitalize transition ${period === option ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{option}</button>)}</div>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardMetric icon={Clock3} label="Hours worked" value={`${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`} tone="blue" />
        <DashboardMetric icon={CalendarDays} label="Shifts recorded" value={periodRecords.length} tone="violet" />
        <DashboardMetric icon={CheckCircle2} label="Completed shifts" value={completed} tone="emerald" />
        <DashboardMetric icon={Clock3} label="Open shifts" value={open} tone="amber" />
      </div>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex items-center justify-between gap-4"><div><h2 className="text-lg font-bold text-slate-900">Shift activity</h2><p className="mt-1 text-sm text-slate-500">Attendance entries for {periodTitle.toLowerCase()}.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{periodRecords.length} {periodRecords.length === 1 ? 'shift' : 'shifts'}</span></div>
      <div className="mt-5 divide-y divide-slate-100">{periodRecords.length ? periodRecords.map((record) => <div key={record.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-slate-800">{new Date(record.checkInAt).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p><p className="mt-1 text-xs text-slate-500">{new Date(record.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – {record.checkOutAt ? new Date(record.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'In progress'}</p></div><span className={`w-fit rounded-full px-3 py-1 text-xs font-bold ${record.checkOutAt ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{record.checkOutAt ? 'Completed' : 'In progress'}</span></div>) : <p className="py-10 text-center text-sm text-slate-500">No shifts recorded for this period.</p>}</div>
    </section>
  </div>
}

function DashboardMetric({ icon: Icon, label, value, tone }: { icon: typeof Clock3; label: string; value: string | number; tone: string }) {
  const tones: Record<string, string> = { blue: 'bg-blue-50 text-blue-600', violet: 'bg-violet-50 text-violet-600', emerald: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600' }
  return <div className="rounded-2xl border border-slate-200 p-5"><div className={`grid size-10 place-items-center rounded-xl ${tones[tone]}`}><Icon className="size-5" /></div><p className="mt-5 text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-sm text-slate-500">{label}</p></div>
}

export type AttendanceAlertPopup = {
  kind: 'location' | 'geofence' | 'holiday'
  title: string
  message: string
  action?: 'checkin' | 'checkout'
}

export function EmployeeAttendancePanel({ records, current, busy, notice, onMark, workStartTime = DEFAULT_WORK_START_TIME, workEndTime = DEFAULT_WORK_END_TIME, reminderStatus, onEnableReminders, customHolidays, alertPopup, onDismissAlert }: { records: EmployeeAttendanceRecord[]; current?: EmployeeAttendanceRecord; busy: boolean; notice: string; onMark: (action: 'checkin' | 'checkout' | 'pause' | 'resume') => void; workStartTime?: string; workEndTime?: string; reminderStatus?: ReminderStatus; onEnableReminders?: () => void; customHolidays?: Record<string, string>; alertPopup?: AttendanceAlertPopup | null; onDismissAlert?: () => void }) {
  const [month, setMonth] = useState(() => new Date())
  const [selectedDay, setSelectedDay] = useState(() => formatDateKey(new Date()))
  const [confirmation, setConfirmation] = useState<'checkin' | 'checkout' | null>(null)
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const leadingDays = firstDay.getDay()
  const monthLabel = month.toLocaleDateString([], { month: 'long', year: 'numeric' })
  const byDay = useMemo(() => new Map(records.map((record) => [formatDateKey(new Date(record.checkInAt)), record])), [records])
  const todayKey = formatDateKey(new Date())
  const todayOffLabel = getDayOffLabel(todayKey, customHolidays)
  const selectedRecord = byDay.get(selectedDay)
  const selectedDayOff = getDayOffLabel(selectedDay, customHolidays)
  const actionLabel = confirmation === 'checkin' ? 'check in' : 'check out'

  function confirmAction() {
    if (!confirmation) return
    onMark(confirmation)
    setConfirmation(null)
  }

  return <>
    <div className="mt-6 flex flex-col gap-6">
      <section className="order-last rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Your attendance</p><h2 className="mt-2 text-xl font-bold text-slate-900">Calendar history</h2><p className="mt-1 text-sm text-slate-500">Green days are complete shifts. Amber days are still open.</p></div><CalendarDays className="size-5 shrink-0 text-slate-400" /></div>
        <div className="mt-6 flex items-center justify-between"><button aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="grid size-10 place-items-center rounded-lg hover:bg-slate-100"><ChevronLeft className="size-5" /></button><h3 className="text-sm font-bold text-slate-800">{monthLabel}</h3><button aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="grid size-10 place-items-center rounded-lg hover:bg-slate-100"><ChevronRight className="size-5" /></button></div>
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:text-[11px]">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day} className="py-2">{day}</span>)}{Array.from({ length: leadingDays }).map((_, index) => <span key={`empty-${index}`} />)}{Array.from({ length: daysInMonth }, (_, index) => { const date = new Date(month.getFullYear(), month.getMonth(), index + 1); const key = formatDateKey(date); const record = byDay.get(key); const dayOffLabel = getDayOffLabel(key, customHolidays); return <button type="button" key={key} aria-pressed={selectedDay === key} aria-label={`${date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}${dayOffLabel ? `, ${dayOffLabel} holiday` : ''}${record ? `, checked in at ${formatTime(record.checkInAt)}` : dayOffLabel ? '' : ', no attendance record'}`} onClick={() => setSelectedDay(key)} className={`min-h-12 overflow-hidden rounded-xl border p-1 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:min-h-16 sm:p-2 ${selectedDay === key ? 'ring-2 ring-blue-500 ring-offset-1' : ''} ${dayOffLabel ? 'border-slate-200 bg-slate-100' : record?.checkOutAt ? 'border-emerald-100 bg-emerald-50' : record ? 'border-amber-100 bg-amber-50' : key === todayKey ? 'border-blue-200 bg-blue-50' : 'border-slate-100 bg-slate-50/60'}`}><span className="block text-xs font-bold text-slate-600">{index + 1}</span>{dayOffLabel ? <span className="mt-1 block truncate text-[9px] font-bold leading-3 text-slate-500 sm:mt-2 sm:text-[10px]">{dayOffLabel}</span> : record && <span className="mt-1 block truncate text-[9px] font-semibold text-slate-500 sm:mt-2 sm:text-[10px]"><span className="sm:hidden">{record.checkOutAt ? 'Done' : 'Open'}</span><span className="hidden sm:inline">{formatTime(record.checkInAt)}<br />{record.checkOutAt ? formatTime(record.checkOutAt) : 'Open'}</span></span>}</button> })}</div>
        <div aria-live="polite" className="mt-4 flex flex-col gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-blue-700">Selected day</p><p className="mt-1 text-sm font-semibold text-slate-800">{dateFromKey(selectedDay).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p></div>{selectedRecord ? <p className="text-sm text-slate-600">{formatTime(selectedRecord.checkInAt)} – {selectedRecord.checkOutAt ? formatTime(selectedRecord.checkOutAt) : 'Shift still open'}</p> : selectedDayOff ? <p className="text-sm font-medium text-slate-600">{selectedDayOff} · Holiday</p> : <p className="text-sm text-slate-500">No attendance recorded</p>}</div>
        <div className="mt-5 flex flex-wrap gap-4 text-xs font-semibold text-slate-500"><span><i className="mr-2 inline-block size-2 rounded-full bg-emerald-500" />Completed</span><span><i className="mr-2 inline-block size-2 rounded-full bg-amber-500" />Open shift</span><span><i className="mr-2 inline-block size-2 rounded-full bg-slate-400" />No record</span><span><i className="mr-2 inline-block size-2 rounded-full bg-slate-600" />Sunday / holiday</span></div>
      </section>

      <section className="order-first rounded-2xl border-2 border-blue-200 bg-gradient-to-r from-blue-50 via-white to-indigo-50 p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Today</p><h2 className="mt-2 text-xl font-bold text-slate-900">Mark attendance</h2><p className="mt-1 text-sm text-slate-500">Your location is checked when you check in and check out.</p></div>
          <div className="inline-flex w-fit items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-xs"><Clock3 aria-hidden="true" className="size-4 text-blue-600" /><span>Shift: {formatWorkTime12h(workStartTime)} – {formatWorkTime12h(workEndTime)}</span></div>
        </div>
        {!todayOffLabel && (reminderStatus?.missedCheckIn || reminderStatus?.missedCheckOut) && <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"><BellRing aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700" /><p className="font-semibold">{reminderStatus.missedCheckIn ? `Reminder: Your shift started at ${formatWorkTime12h(workStartTime)} and check-in is not marked yet.` : `Reminder: Your shift ended at ${formatWorkTime12h(workEndTime)} and check-out is still open.`}</p></div>}
        {todayOffLabel && <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"><CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700" /><div><p className="font-bold">Office closed today ({todayOffLabel})</p><p className="mt-0.5 text-xs text-amber-900">Check-in and check-out are disabled on Sundays and company holidays.</p></div></div>}
        <div className="mt-5 rounded-2xl bg-slate-50 p-4"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-blue-600 shadow-sm"><MapPin className="size-5" /></div><div className="min-w-0"><p className="text-sm font-bold text-slate-800">{todayOffLabel ? `Office off · ${todayOffLabel}` : current?.checkOutAt ? `Shift completed at ${formatTime(current.checkOutAt)}` : current ? `Checked in at ${formatTime(current.checkInAt)}` : 'Ready to start your workday'}</p><p className="mt-1 text-xs text-slate-500">{todayOffLabel ? 'Attendance check-in and check-out are turned off for today. Enjoy your day off.' : current ? current.verificationStatus : 'Location access is needed to check in and out. Allow precise location when prompted.'}</p>{!todayOffLabel && current?.checkInAddress && <p className="mt-1.5 text-xs text-slate-600"><span className="font-semibold text-slate-700">Check-in address:</span> {current.checkInAddress}</p>}{!todayOffLabel && current?.checkOutAddress && <p className="mt-1 text-xs text-slate-600"><span className="font-semibold text-slate-700">Check-out address:</span> {current.checkOutAddress}</p>}<p className="mt-2 max-w-sm text-xs leading-5 text-slate-500">On mobile, allow location while using FrontCrewEMS and turn on Precise Location. On web, allow location for this site in your browser.</p></div></div></div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row">{!current ? <button disabled={busy || Boolean(todayOffLabel)} onClick={() => !todayOffLabel && setConfirmation('checkin')} title={todayOffLabel ? `Disabled on ${todayOffLabel}` : undefined} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-base font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:text-sm"><MapPin aria-hidden="true" className="size-4" />{busy ? 'Updating…' : todayOffLabel ? 'Check in disabled (Off day)' : 'Check in'}</button> : !current.checkOutAt ? <button disabled={busy || Boolean(todayOffLabel)} onClick={() => !todayOffLabel && setConfirmation('checkout')} title={todayOffLabel ? `Disabled on ${todayOffLabel}` : undefined} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-base font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:text-sm"><MapPin aria-hidden="true" className="size-4" />{busy ? 'Updating…' : todayOffLabel ? 'Check out disabled (Off day)' : 'Check out'}</button> : <span className="inline-flex min-h-12 items-center rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">Shift complete</span>}</div>
          {reminderStatus && reminderStatus.permission !== 'unsupported' && (reminderStatus.permission === 'granted' ? <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><Bell aria-hidden="true" className="size-3.5" />Shift reminders active ({formatWorkTime12h(workStartTime)} &amp; {formatWorkTime12h(workEndTime)})</span> : reminderStatus.permission === 'denied' ? <span className="text-xs font-medium text-slate-500">Notifications blocked in browser/device settings.</span> : onEnableReminders && <button type="button" onClick={onEnableReminders} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-50"><Bell aria-hidden="true" className="size-4" />Enable check-in/out notifications</button>)}
        </div>
        {notice && <p role="alert" className={`mt-4 rounded-xl px-4 py-3 text-sm font-semibold ${/outside|location|geofence|unable|not configured|denied|permission/i.test(notice) ? 'bg-rose-50 text-rose-800' : 'bg-blue-50 text-blue-800'}`}>{notice}</p>}
      </section>
    </div>

    {confirmation && <div role="dialog" aria-modal="true" aria-labelledby="attendance-confirm-title" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-5"><div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Confirm action</p><h2 id="attendance-confirm-title" className="mt-2 text-xl font-bold text-slate-900">Are you sure you want to {actionLabel}?</h2><p className="mt-2 text-sm leading-6 text-slate-500">Your current location must be inside your assigned office geofence before this action is recorded. Allow location access when prompted. You can&apos;t undo this action.</p><div className="mt-6 flex justify-end gap-3"><button disabled={busy} onClick={() => setConfirmation(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-50">Cancel</button><button disabled={busy} aria-busy={busy} onClick={confirmAction} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-wait disabled:bg-blue-500">{busy ? 'Recording attendance…' : `Confirm ${actionLabel}`}</button></div>{busy && <p role="status" aria-live="polite" className="mt-3 text-center text-xs font-medium text-slate-500">Checking your location and recording attendance…</p>}</div></div>}
    {alertPopup && <div role="alertdialog" aria-modal="true" aria-labelledby="attendance-alert-title" aria-describedby="attendance-alert-desc" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-5">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className={`grid size-12 shrink-0 place-items-center rounded-2xl ${alertPopup.kind === 'location' ? 'bg-amber-50 text-amber-600' : alertPopup.kind === 'holiday' ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}>
            {alertPopup.kind === 'location' ? <Navigation className="size-6" /> : alertPopup.kind === 'holiday' ? <CalendarDays className="size-6" /> : <AlertTriangle className="size-6" />}
          </div>
          {onDismissAlert && <button type="button" onClick={onDismissAlert} aria-label="Close alert" className="grid size-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-4" /></button>}
        </div>
        <p className={`mt-4 text-xs font-bold uppercase tracking-[0.16em] ${alertPopup.kind === 'location' ? 'text-amber-600' : alertPopup.kind === 'holiday' ? 'text-blue-600' : 'text-rose-600'}`}>
          {alertPopup.kind === 'location' ? 'Location required' : alertPopup.kind === 'holiday' ? 'Office closed' : 'Outside office geofence'}
        </p>
        <h2 id="attendance-alert-title" className="mt-1.5 text-xl font-bold text-slate-900">{alertPopup.title}</h2>
        <p id="attendance-alert-desc" className="mt-2 text-sm leading-6 text-slate-600">{alertPopup.message}</p>
        {alertPopup.kind === 'location' && <ul className="mt-4 space-y-1.5 rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-600">
          <li><strong>Mobile App:</strong> Enable Device GPS/Location and allow Location access (&ldquo;While using the app&rdquo; + Precise Location) for FrontCrewEMS.</li>
          <li><strong>Web Browser:</strong> Click the lock/site icon in your address bar and allow Location access.</li>
        </ul>}
        {alertPopup.kind === 'geofence' && <ul className="mt-4 space-y-1.5 rounded-2xl bg-rose-50/70 p-3.5 text-xs text-rose-900">
          <li>Move closer inside your assigned office geofence boundary.</li>
          <li>Ensure High Accuracy / Precise Location is turned on before retrying.</li>
        </ul>}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => onDismissAlert?.()} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Close</button>
          {alertPopup.action && !todayOffLabel && <button type="button" disabled={busy} onClick={() => { const retryAction = alertPopup.action!; onDismissAlert?.(); onMark(retryAction) }} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">Try again</button>}
        </div>
      </div>
    </div>}
  </>
}
