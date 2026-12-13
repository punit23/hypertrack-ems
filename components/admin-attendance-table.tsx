'use client'

import { FormEvent, useEffect, useState } from 'react'
import { CheckCircle2, Clock3, LogIn, LogOut, MapPin, Pencil, X } from 'lucide-react'
import { getDayOffLabel } from '@/lib/holidays'

type Employee = {
  id: number
  name?: string | null
  employeeCode: string
  workStartTime?: string
  workEndTime?: string
}

type Attendance = {
  id: number
  employeeId: number
  checkInAt: string
  checkOutAt: string | null
  pausedAt: string | null
  totalPausedSeconds: number
  latitude: string | null
  longitude: string | null
  checkOutLatitude?: string | null
  checkOutLongitude?: string | null
  checkInAccuracy?: number | null
  checkOutAccuracy?: number | null
  checkInAddress?: string | null
  checkOutAddress?: string | null
  verificationStatus: string
  status: string
}

type Props = {
  records: Attendance[]
  employees: Employee[]
  names: Map<number, string | null>
  notice?: string
  onMark: (employeeId: number, action: 'checkin' | 'checkout', date?: string, time?: string) => Promise<boolean>
  onAdminSaveShift: (payload: { employeeId: number; date: string; checkInTime: string; checkOutTime?: string | null }) => Promise<{ ok: boolean; error?: string }>
}

const time = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) : '—'

const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const localTimeInput = (value: string | null, fallback: string) => {
  if (!value) return fallback
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return fallback
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const duration = (record: Attendance, now: number) => {
  const end = record.checkOutAt ? new Date(record.checkOutAt).getTime() : now
  const activePause = record.pausedAt ? Math.max(0, now - new Date(record.pausedAt).getTime()) : 0
  const totalMinutes = Math.max(
    0,
    Math.floor((end - new Date(record.checkInAt).getTime() - (record.totalPausedSeconds * 1000 + activePause)) / 60_000),
  )
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`
}

function LiveLocationBadge({
  latitude,
  longitude,
  address,
  accuracy,
}: {
  latitude?: string | null
  longitude?: string | null
  address?: string | null
  accuracy?: number | null
}) {
  if (!latitude || !longitude) {
    return <span className="mt-1 block text-[11px] text-slate-400">Location not recorded</span>
  }
  const coords = `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`
  return (
    <div className="mt-1 space-y-0.5">
      <a
        href={`https://www.google.com/maps?q=${latitude},${longitude}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-start gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
      >
        <MapPin aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
        <span className="break-words">{address || coords}</span>
      </a>
      <p className="text-[10px] text-slate-400">
        {coords}
        {typeof accuracy === 'number' ? ` · ±${accuracy}m` : ''}
      </p>
    </div>
  )
}

export function AdminAttendanceTable({ records, employees, names, notice, onMark, onAdminSaveShift }: Props) {
  const [busyKey, setBusyKey] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(new Date()))
  const [filter, setFilter] = useState<'all' | 'missed'>('all')
  const [checkInTime, setCheckInTime] = useState('10:00')
  const [checkOutTime, setCheckOutTime] = useState('19:00')

  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null)
  const [modalDate, setModalDate] = useState('')
  const [modalIn, setModalIn] = useState('10:00')
  const [modalOut, setModalOut] = useState('19:00')
  const [modalError, setModalError] = useState('')
  const [modalBusy, setModalBusy] = useState(false)

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])

  const todayKey = localDateKey(new Date())
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : todayKey
  const selectedDayOff = getDayOffLabel(safeDate)
  const selectedDay = new Date(`${safeDate}T12:00:00`).toDateString()
  const selectedRecords = new Map(
    records
      .filter((record) => new Date(record.checkInAt).toDateString() === selectedDay)
      .map((record) => [record.employeeId, record]),
  )

  const missedCount = employees.filter((employee) => {
    const rec = selectedRecords.get(employee.id)
    return !rec || !rec.checkOutAt
  }).length

  const visibleEmployees = filter === 'missed'
    ? employees.filter((employee) => {
        const rec = selectedRecords.get(employee.id)
        return !rec || !rec.checkOutAt
      })
    : employees

  async function mark(employeeId: number, action: 'checkin' | 'checkout') {
    setBusyKey(`${employeeId}-${action}`)
    await onMark(employeeId, action, safeDate, action === 'checkin' ? checkInTime : checkOutTime)
    setBusyKey('')
  }

  async function markFullDay(employee: Employee) {
    setBusyKey(`${employee.id}-full`)
    await onAdminSaveShift({
      employeeId: employee.id,
      date: safeDate,
      checkInTime,
      checkOutTime,
    })
    setBusyKey('')
  }

  function openEditModal(employee: Employee, record?: Attendance) {
    setEditingEmployee(employee)
    setModalDate(safeDate)
    setModalIn(localTimeInput(record?.checkInAt ?? null, employee.workStartTime || checkInTime))
    setModalOut(localTimeInput(record?.checkOutAt ?? null, employee.workEndTime || checkOutTime))
    setModalError('')
  }

  async function submitModal(event: FormEvent) {
    event.preventDefault()
    if (!editingEmployee) return
    setModalError('')

    if (!/^\d{4}-\d{2}-\d{2}$/.test(modalDate) || modalDate > todayKey) {
      setModalError('Choose a valid attendance date (today or earlier).')
      return
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(modalIn)) {
      setModalError('Enter a valid check-in time.')
      return
    }
    const cleanOut = modalOut.trim()
    if (cleanOut && !/^([01]\d|2[0-3]):[0-5]\d$/.test(cleanOut)) {
      setModalError('Enter a valid check-out time or leave blank.')
      return
    }
    if (cleanOut && cleanOut < modalIn) {
      setModalError('Check-out time must be after check-in time.')
      return
    }

    setModalBusy(true)
    const result = await onAdminSaveShift({
      employeeId: editingEmployee.id,
      date: modalDate,
      checkInTime: modalIn,
      checkOutTime: cleanOut || null,
    })
    setModalBusy(false)
    if (!result.ok) {
      setModalError(result.error ?? 'Unable to record attendance.')
      return
    }
    setSelectedDate(modalDate)
    setEditingEmployee(null)
  }

  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Admin controls</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">Attendance by date</h2>
          <p className="mt-1 text-sm text-slate-500">
            Record or edit check-in and check-out on an employee&apos;s behalf for any missed date. Actions are recorded in Audit logs.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <label className="col-span-2 flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start">
            <span>Attendance date</span>
            <input
              aria-label="Attendance date"
              type="date"
              max={todayKey}
              value={safeDate}
              onChange={(event) => event.target.value && setSelectedDate(event.target.value)}
              className="bg-transparent text-xs font-bold text-slate-900 outline-none"
            />
          </label>
          {selectedDayOff && (
            <span className="col-span-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
              {selectedDayOff} · Holiday (excluded from payroll)
            </span>
          )}
          <label className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start">
            <span>In</span>
            <input
              aria-label="Admin check-in time"
              type="time"
              value={checkInTime}
              onChange={(event) => setCheckInTime(event.target.value)}
              className="bg-transparent text-xs font-bold text-slate-900 outline-none"
            />
          </label>
          <label className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 sm:justify-start">
            <span>Out</span>
            <input
              aria-label="Admin check-out time"
              type="time"
              value={checkOutTime}
              onChange={(event) => setCheckOutTime(event.target.value)}
              className="bg-transparent text-xs font-bold text-slate-900 outline-none"
            />
          </label>
          <div className="col-span-2 flex min-h-10 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 sm:col-span-1">
            <CheckCircle2 className="size-4 text-emerald-600" />
            {selectedRecords.size} marked
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${filter === 'all' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
          >
            All ({employees.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('missed')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${filter === 'missed' ? 'bg-amber-600 text-white' : 'bg-white text-amber-800 border border-amber-200 hover:bg-amber-50'}`}
          >
            Missing / Open ({missedCount})
          </button>
        </div>
        {notice && (
          <p role="status" className="text-xs font-semibold text-blue-700">
            {notice}
          </p>
        )}
      </div>

      <div className="divide-y divide-slate-100">
        {visibleEmployees.map((employee) => {
          const record = selectedRecords.get(employee.id)
          const checkedIn = Boolean(record)
          const checkedOut = Boolean(record?.checkOutAt)
          const displayName = names.get(employee.id) ?? employee.name ?? employee.employeeCode

          return (
            <article
              key={employee.id}
              aria-label={`Attendance for ${displayName}`}
              className="grid min-w-0 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] lg:items-center"
            >
              <div className="flex min-w-0 items-start justify-between gap-3 lg:block">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-slate-900">{displayName}</p>
                  <p className="mt-1 text-xs text-slate-400">{employee.employeeCode}</p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                    checkedOut
                      ? 'bg-emerald-50 text-emerald-700'
                      : checkedIn
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Clock3 aria-hidden="true" className="size-3" />
                  {checkedOut ? 'Completed' : checkedIn ? 'Working' : 'Not marked'}
                </span>
              </div>

              <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">Check-in</dt>
                  <dd className="mt-1 break-words text-slate-700">
                    <span className="block font-semibold text-slate-800">{time(record?.checkInAt ?? null)}</span>
                    {record && (
                      <LiveLocationBadge
                        latitude={record.latitude}
                        longitude={record.longitude}
                        address={record.checkInAddress}
                        accuracy={record.checkInAccuracy}
                      />
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">Check-out</dt>
                  <dd className="mt-1 break-words text-slate-700">
                    <span className="block font-semibold text-slate-800">{time(record?.checkOutAt ?? null)}</span>
                    {record?.checkOutAt && (
                      <LiveLocationBadge
                        latitude={record.checkOutLatitude}
                        longitude={record.checkOutLongitude}
                        address={record.checkOutAddress}
                        accuracy={record.checkOutAccuracy}
                      />
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">Time in office</dt>
                  <dd className="mt-1 break-words font-semibold text-slate-700">{record ? duration(record, now) : '—'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">Verification</dt>
                  <dd className="mt-1 break-words text-slate-700">{record?.verificationStatus ?? '—'}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-2">
                {!checkedIn && (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => mark(employee.id, 'checkin')}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-700 disabled:opacity-40"
                    >
                      <LogIn aria-hidden="true" className="size-3.5" />
                      {busyKey === `${employee.id}-checkin` ? 'Saving…' : 'Check in'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => markFullDay(employee)}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      {busyKey === `${employee.id}-full` ? 'Saving…' : 'Mark In + Out'}
                    </button>
                  </>
                )}
                {checkedIn && !checkedOut && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => mark(employee.id, 'checkout')}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-40"
                  >
                    <LogOut aria-hidden="true" className="size-3.5" />
                    {busyKey === `${employee.id}-checkout` ? 'Saving…' : 'Check out'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => openEditModal(employee, record)}
                  aria-label={`Mark or edit attendance for ${displayName}`}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                  {checkedIn ? 'Edit times' : 'Custom'}
                </button>
              </div>
            </article>
          )
        })}
        {!visibleEmployees.length && (
          <p className="px-5 py-10 text-center text-sm text-slate-400">
            {employees.length ? 'Every employee has completed attendance for this date.' : 'No employees available.'}
          </p>
        )}
      </div>

      {editingEmployee && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-slate-950/40 p-0 sm:place-items-center sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Mark attendance for ${names.get(editingEmployee.id) ?? editingEmployee.name ?? editingEmployee.employeeCode}`}
            className="w-full rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Mark on behalf</p>
                <h3 className="mt-1 text-lg font-bold text-slate-900">
                  {names.get(editingEmployee.id) ?? editingEmployee.name ?? editingEmployee.employeeCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                aria-label="Close"
                className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={submitModal} className="grid gap-4">
              {modalError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700">
                  {modalError}
                </p>
              )}
              <label className="field">
                Date *
                <input
                  required
                  type="date"
                  max={todayKey}
                  value={modalDate}
                  onChange={(event) => setModalDate(event.target.value)}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="field">
                  Check-in time *
                  <input
                    required
                    type="time"
                    value={modalIn}
                    onChange={(event) => setModalIn(event.target.value)}
                  />
                </label>
                <label className="field">
                  Check-out time
                  <input
                    type="time"
                    value={modalOut}
                    onChange={(event) => setModalOut(event.target.value)}
                  />
                </label>
              </div>
              <p className="text-xs text-slate-500">
                Leave check-out blank to mark only check-in (open shift), or fill both to record a completed shift.
              </p>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setEditingEmployee(null)} className="button-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={modalBusy} className="button-primary">
                  {modalBusy ? 'Saving…' : 'Save attendance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
