'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import { CalendarDays, CalendarOff, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { listCombinedHolidays, type HolidayItem } from '@/lib/holidays'
import { indiaDateKey } from '@/lib/payroll'

function formatHolidayDate(dateKey: string) {
  const date = new Date(`${dateKey}T12:00:00`)
  if (Number.isNaN(date.getTime())) return { label: dateKey, weekday: '' }
  return {
    label: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    weekday: date.toLocaleDateString('en-IN', { weekday: 'long' }),
  }
}

export function HolidayManagement({
  isAdmin,
  onHolidaysChanged,
}: {
  isAdmin: boolean
  onHolidaysChanged?: (holidays: HolidayItem[]) => void
}) {
  const [holidays, setHolidays] = useState<HolidayItem[]>(() => listCombinedHolidays())
  const [loading, setLoading] = useState(true)
  const [year, setYear] = useState(() => indiaDateKey().slice(0, 4))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [date, setDate] = useState(() => indiaDateKey())
  const [name, setName] = useState('')
  const [formError, setFormError] = useState('')

  const todayKey = indiaDateKey()

  async function load() {
    setLoading(true)
    try {
      const response = await fetch('/api/holidays', { cache: 'no-store' })
      if (!response.ok) return
      const data = await response.json()
      if (Array.isArray(data)) {
        setHolidays(data)
        onHolidaysChanged?.(data)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const years = useMemo(() => {
    const set = new Set(holidays.map((item) => item.date.slice(0, 4)))
    set.add(todayKey.slice(0, 4))
    return Array.from(set).sort()
  }, [holidays, todayKey])

  const visible = useMemo(
    () => holidays.filter((item) => year === 'all' || item.date.startsWith(year)),
    [holidays, year],
  )

  const upcoming = useMemo(
    () => holidays.filter((item) => item.date >= todayKey).slice(0, 3),
    [holidays, todayKey],
  )

  const todayHoliday = holidays.find((item) => item.date === todayKey)
  const isSundayToday = new Date(`${todayKey}T12:00:00`).getDay() === 0

  async function saveHoliday(event: FormEvent) {
    event.preventDefault()
    if (!isAdmin) return
    setFormError('')
    const cleanName = name.trim()
    if (!date) {
      setFormError('Select a holiday date.')
      return
    }
    if (!cleanName) {
      setFormError('Enter the holiday name.')
      return
    }
    setBusy(true)
    try {
      const response = await fetch('/api/holidays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, name: cleanName }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        setFormError(result.error ?? 'Unable to save holiday.')
        return
      }
      setNotice(`Saved holiday: ${cleanName} (${date}).`)
      setFormOpen(false)
      setName('')
      setYear(date.slice(0, 4))
      await load()
    } catch {
      setFormError('Unable to save holiday. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function removeHoliday(item: HolidayItem) {
    if (!isAdmin || !item.id) return
    if (!window.confirm(`Remove custom holiday "${item.name}" (${item.date})?`)) return
    setBusy(true)
    try {
      const response = await fetch('/api/holidays', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id }),
      })
      const result = await response.json().catch(() => ({}))
      setNotice(response.ok ? `Removed ${item.name}.` : (result.error ?? 'Unable to remove holiday.'))
      if (response.ok) await load()
    } catch {
      setNotice('Unable to remove holiday. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Office calendar</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900">Holiday schedule</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Office is closed on all Sundays and listed holidays (Diwali, Holi, Rangpanchami, Dussehra, national &amp; custom company holidays). Check-in and check-out are automatically disabled on off days.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setFormError('')
              setFormOpen(true)
            }}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
          >
            <Plus className="size-4" /> Add holiday
          </button>
        )}
      </section>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">
            <X className="size-4" />
          </button>
        </div>
      )}

      {(todayHoliday || isSundayToday) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
          <CalendarOff aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amber-700" />
          <div>
            <p className="font-bold">
              Office closed today ({todayHoliday ? todayHoliday.name : 'Sunday'})
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Employee check-in and check-out are disabled for today.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="grid size-9 place-items-center rounded-xl bg-blue-50 text-blue-600">
            <CalendarDays className="size-4" />
          </div>
          <p className="mt-3 text-2xl font-bold text-slate-900">{visible.length}</p>
          <p className="mt-1 text-xs font-medium text-slate-500">
            {year === 'all' ? 'Total listed holidays' : `Holidays in ${year}`}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="grid size-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
            <CalendarOff className="size-4" />
          </div>
          <p className="mt-3 text-lg font-bold text-slate-900">Every Sunday</p>
          <p className="mt-1 text-xs font-medium text-slate-500">Weekly off · Check-in/out disabled</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Sparkles className="size-4" />
          </div>
          <p className="mt-3 truncate text-lg font-bold text-slate-900">
            {upcoming[0] ? upcoming[0].name : 'None upcoming'}
          </p>
          <p className="mt-1 text-xs font-medium text-slate-500">
            {upcoming[0] ? `Next: ${formatHolidayDate(upcoming[0].date).label}` : 'Check next year'}
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h3 className="font-bold text-slate-900">Holidays list</h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setYear('all')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${year === 'all' ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              All
            </button>
            {years.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYear(y)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${year === y ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
              >
                {y}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {visible.map((item) => {
            const formatted = formatHolidayDate(item.date)
            const isToday = item.date === todayKey
            const isPast = item.date < todayKey
            return (
              <article
                key={`${item.date}-${item.name}`}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <div className={`grid size-10 shrink-0 place-items-center rounded-xl text-xs font-bold ${isToday ? 'bg-amber-100 text-amber-800' : isPast ? 'bg-slate-100 text-slate-500' : 'bg-blue-50 text-blue-700'}`}>
                    {item.date.slice(8, 10)}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-slate-900">{item.name}</p>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${item.isCustom ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700'}`}>
                        {item.category}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                          Today · Office closed
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatted.label} · {formatted.weekday}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-semibold ${isPast ? 'text-slate-400' : 'text-emerald-700'}`}>
                    {isToday ? 'Holiday today' : isPast ? 'Completed' : 'Upcoming'}
                  </span>
                  {isAdmin && item.isCustom && item.id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeHoliday(item)}
                      aria-label={`Remove ${item.name}`}
                      className="grid size-9 place-items-center rounded-lg border border-rose-100 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </article>
            )
          })}
          {!loading && !visible.length && (
            <p className="px-5 py-10 text-center text-sm text-slate-400">No holidays found for this period.</p>
          )}
          {loading && <p className="px-5 py-10 text-center text-sm text-slate-400">Loading holidays…</p>}
        </div>
      </section>

      {formOpen && isAdmin && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-slate-950/40 p-0 sm:place-items-center sm:p-6">
          <div role="dialog" aria-modal="true" aria-label="Add holiday" className="w-full rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Add custom holiday</h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close"
                className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={saveHoliday} className="grid gap-4">
              {formError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
                  {formError}
                </p>
              )}
              <label className="field">
                Holiday date *
                <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label className="field">
                Holiday name *
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Diwali, Holi, Rangpanchami, Foundation Day"
                />
              </label>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setFormOpen(false)} className="button-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="button-primary">
                  {busy ? 'Saving…' : 'Save holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
