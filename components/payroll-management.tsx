'use client'

import { useMemo, useState } from 'react'
import { Banknote, CalendarDays, CheckCircle2, CircleAlert, LockKeyhole, RefreshCw } from 'lucide-react'
import { attendanceDateKey, calculateAttendancePay, canCreditPayroll, countWorkingDays, formatINR, formatIndiaDate, formatPayrollMonth, isCompletedPayrollMonth, isWorkingDayKey, payrollCreditDate, previousCompletedMonth } from '@/lib/payroll'

type Employee = { id: number; employeeCode: string; department: string; status: string; monthlySalary: string; name?: string | null }
type Attendance = { employeeId: number; checkInAt: string }
type PayrollRecord = { id: number; employeeId: number; userId: string; payrollMonth: string; employeeName: string; employeeCode: string; department: string; currency: string; monthlySalary: string; workingDays: number; attendedDays: number; unpaidDays: number; earnedSalary: string; attendanceDeduction: string; netSalary: string; status: 'pending' | 'paid'; creditedAt: string | null }
type Props = { employees: Employee[]; attendance: Attendance[]; records: PayrollRecord[]; onRefresh: () => Promise<void> }

type PayrollRow = {
  employee: Employee
  record?: PayrollRecord
  attendedDays: number
  workingDays: number
  monthlySalary: number
  unpaidDays: number
  earnedSalary: number
  attendanceDeduction: number
  netSalary: number
  offDayCount: number
  isStaleDraft: boolean
}

export function PayrollManagement({ employees, attendance, records, onRefresh }: Props) {
  const [month, setMonth] = useState(previousCompletedMonth)
  const [busyId, setBusyId] = useState<number | 'generate' | null>(null)
  const [notice, setNotice] = useState('')
  const workingDays = useMemo(() => countWorkingDays(month), [month])
  const { attendanceByEmployee, offDaysByEmployee } = useMemo(() => {
    const days = new Map<number, Set<string>>()
    const offDays = new Map<number, Set<string>>()
    for (const entry of attendance) {
      const day = attendanceDateKey(entry.checkInAt)
      if (day.slice(0, 7) !== month) continue
      const target = isWorkingDayKey(day) ? days : offDays
      const employeeDays = target.get(entry.employeeId) ?? new Set<string>()
      employeeDays.add(day)
      target.set(entry.employeeId, employeeDays)
    }
    return { attendanceByEmployee: days, offDaysByEmployee: offDays }
  }, [attendance, month])
  const recordsByEmployee = useMemo(() => new Map(records.filter((record) => record.payrollMonth === month).map((record) => [record.employeeId, record])), [records, month])
  const rows = useMemo<PayrollRow[]>(() => employees.map((employee) => {
    const record = recordsByEmployee.get(employee.id)
    const isPaid = record?.status === 'paid'
    const currentSalary = Number(employee.monthlySalary || 0)
    const liveAttended = attendanceByEmployee.get(employee.id)?.size ?? 0
    const offDayCount = offDaysByEmployee.get(employee.id)?.size ?? 0
    const pay = isPaid
      ? {
          monthlySalary: Number(record.monthlySalary),
          workingDays: record.workingDays,
          attendedDays: record.attendedDays,
          unpaidDays: record.unpaidDays,
          earnedSalary: Number(record.earnedSalary),
          attendanceDeduction: Number(record.attendanceDeduction),
          netSalary: Number(record.netSalary),
        }
      : calculateAttendancePay(currentSalary, liveAttended, workingDays)
    const isStaleDraft = Boolean(
      record &&
      record.status === 'pending' &&
      (record.attendedDays !== liveAttended || record.workingDays !== workingDays || Number(record.monthlySalary) !== pay.monthlySalary)
    )
    return { employee, record, ...pay, offDayCount, isStaleDraft }
  }).sort((first, second) => (first.employee.name ?? first.employee.employeeCode).localeCompare(second.employee.name ?? second.employee.employeeCode)), [employees, recordsByEmployee, attendanceByEmployee, offDaysByEmployee, workingDays])
  const creditDate = payrollCreditDate(month)
  const creditDateLabel = creditDate ? formatIndiaDate(`${creditDate}T12:00:00+05:30`) : 'Select a month'
  const creditEligible = Boolean(creditDate) && canCreditPayroll(month)
  const creditedCount = rows.filter((row) => row.record?.status === 'paid').length
  const pendingCount = rows.filter((row) => row.record?.status !== 'paid').length
  const zeroSalaryCount = employees.filter((employee) => Number(employee.monthlySalary || 0) === 0).length
  const totalNet = rows.reduce((total, row) => total + row.netSalary, 0)
  const periodComplete = isCompletedPayrollMonth(month)

  async function generateDrafts() {
    setBusyId('generate')
    setNotice('')
    try {
      const response = await fetch('/api/payroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ month }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        setNotice(result.error ?? 'Unable to prepare payroll.')
        return
      }
      await onRefresh()
      setNotice(`Payroll draft prepared for ${formatPayrollMonth(month)}. Already credited records were left unchanged.`)
    } catch {
      setNotice('Unable to prepare payroll. Check your connection and try again.')
    } finally {
      setBusyId(null)
    }
  }

  async function markCredited(record: PayrollRecord) {
    if (!window.confirm(`Record ${formatINR(record.netSalary)} as credited to ${record.employeeName}? This records a completed payment; it does not initiate a bank transfer.`)) return
    setBusyId(record.id)
    setNotice('')
    try {
      const response = await fetch('/api/payroll', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: record.id }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        setNotice(result.error ?? 'Unable to record the credit.')
        return
      }
      await fetch('/api/audit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'payroll_credited', entityType: 'payroll', entityId: record.id, details: `${record.employeeCode} · ${month} · ${record.netSalary} INR` }) }).catch(() => undefined)
      await onRefresh()
      setNotice(`${record.employeeName} payroll is marked as credited.`)
    } catch {
      setNotice('Unable to record the credit. Check your connection and try again.')
    } finally {
      setBusyId(null)
    }
  }

  return <div className="flex flex-col gap-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Monthly compensation</p><h2 className="mt-2 text-xl font-bold text-slate-900">Attendance-based payroll</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">Review each employee&apos;s salary and attendance, prepare a draft, then record the payment once it has been credited.</p></div>
        <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-600">Payroll month<input aria-label="Payroll month" type="month" value={month} max={previousCompletedMonth()} onChange={(event) => { setMonth(event.target.value); setNotice('') }} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" /></label>
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-950"><CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700" /><p><span className="font-bold">Calculation rule:</span> monthly salary × recorded Monday–Saturday attendance ÷ working days in the month. Sundays and major Hindu India festival holidays are excluded; any other unrecorded working day is unpaid.</p></div>
      {zeroSalaryCount > 0 && <p role="status" className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-950">{zeroSalaryCount} {zeroSalaryCount === 1 ? 'employee has' : 'employees have'} a monthly salary of ₹0. Update salaries in Employees before crediting payroll.</p>}
      <div className="mt-5 grid gap-3 sm:grid-cols-3"><SummaryCard label="Scheduled working days" value={workingDays} detail={formatPayrollMonth(month)} icon={CalendarDays} /><SummaryCard label="Uncredited staff" value={pendingCount} detail={`${creditedCount} already credited`} icon={Banknote} /><SummaryCard label="Net payroll" value={formatINR(totalNet)} detail="Before any manual bank transfer" icon={CheckCircle2} /></div>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-slate-500">Credit recording opens on <span className="font-bold text-slate-700">{creditDateLabel}</span>, after the 7th of the following month.</p><button onClick={generateDrafts} disabled={!periodComplete || busyId !== null || !employees.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"><RefreshCw aria-hidden="true" className={`size-4 ${busyId === 'generate' ? 'animate-spin' : ''}`} />{busyId === 'generate' ? 'Preparing…' : 'Generate or refresh draft'}</button></div>
      {!periodComplete && <p role="status" className="mt-3 text-sm font-medium text-rose-700">Payroll is available after the selected month has ended.</p>}
      {notice && <p role="status" className="mt-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800">{notice}</p>}
    </section>

    <section aria-label={`${formatPayrollMonth(month)} payroll records`} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="font-bold text-slate-900">Payroll register</h3><p className="mt-1 text-xs text-slate-500">Amounts are rounded to INR paise. Credited records are locked to preserve the issued slip.</p></div><span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{rows.length} employees</span></div>
      {!employees.length ? <p className="px-5 py-12 text-center text-sm text-slate-500">Add employees to prepare payroll.</p> : <>
        <div className="divide-y divide-slate-100 md:hidden">
          {rows.map((row) => <article key={row.employee.id} className="flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="break-words font-semibold text-slate-900">{row.record?.employeeName ?? row.employee.name ?? 'Unnamed employee'}</p><p className="mt-0.5 text-xs text-slate-500">{row.employee.employeeCode} · {row.employee.department}</p></div>
              {row.record?.status === 'paid' ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700"><CheckCircle2 aria-hidden="true" className="size-3.5" />Credited</span> : row.isStaleDraft ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800"><RefreshCw aria-hidden="true" className="size-3.5" />Needs refresh</span> : row.record ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800"><LockKeyhole aria-hidden="true" className="size-3.5" />Draft</span> : <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">Preview</span>}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div><dt className="text-slate-400">Monthly salary</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-700">{formatINR(row.monthlySalary)}</dd></div>
              <div><dt className="text-slate-400">Present / working</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-700">{row.attendedDays} / {row.workingDays}{row.offDayCount > 0 ? ` (+${row.offDayCount} off)` : ''}</dd></div>
              <div><dt className="text-slate-400">Unpaid / deduction</dt><dd className="mt-0.5 font-semibold tabular-nums text-rose-700">{row.unpaidDays}d · {formatINR(row.attendanceDeduction)}</dd></div>
              <div><dt className="text-slate-400">Net pay</dt><dd className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">{formatINR(row.netSalary)}</dd></div>
            </dl>
            <div className="pt-1">{row.record?.status === 'pending' ? <button type="button" onClick={() => markCredited(row.record!)} disabled={!creditEligible || row.isStaleDraft || busyId !== null} className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45">{busyId === row.record.id ? 'Saving…' : row.isStaleDraft ? 'Refresh draft first' : 'Mark credited'}</button> : row.record?.status === 'paid' ? <span className="text-xs font-medium text-slate-500">Credited {row.record.creditedAt ? formatIndiaDate(row.record.creditedAt) : ''}</span> : <span className="text-xs text-slate-400">Generate draft first</span>}</div>
          </article>)}
        </div>
        <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th scope="col" className="px-5 py-3">Employee</th><th scope="col" className="px-4 py-3 text-right">Monthly salary</th><th scope="col" className="px-4 py-3 text-center">Present / working days</th><th scope="col" className="px-4 py-3 text-right">Unpaid days</th><th scope="col" className="px-4 py-3 text-right">Deduction</th><th scope="col" className="px-4 py-3 text-right">Net pay</th><th scope="col" className="px-5 py-3">Status</th><th scope="col" className="px-5 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.employee.id} className="align-middle"><td className="px-5 py-4"><p className="font-semibold text-slate-900">{row.record?.employeeName ?? row.employee.name ?? 'Unnamed employee'}</p><p className="mt-1 text-xs text-slate-500">{row.employee.employeeCode} · {row.employee.department}</p></td><td className="px-4 py-4 text-right tabular-nums text-slate-700">{formatINR(row.monthlySalary)}</td><td className="px-4 py-4 text-center tabular-nums text-slate-700"><span>{row.attendedDays} / {row.workingDays}</span>{row.offDayCount > 0 && <span className="mt-0.5 block text-[11px] text-slate-400">+{row.offDayCount} on Sunday/holiday</span>}</td><td className="px-4 py-4 text-right tabular-nums text-slate-700">{row.unpaidDays}</td><td className="px-4 py-4 text-right tabular-nums text-rose-700">{formatINR(row.attendanceDeduction)}</td><td className="px-4 py-4 text-right font-bold tabular-nums text-slate-900">{formatINR(row.netSalary)}</td><td className="px-5 py-4">{row.record?.status === 'paid' ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700"><CheckCircle2 aria-hidden="true" className="size-3.5" />Credited</span> : row.isStaleDraft ? <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800"><RefreshCw aria-hidden="true" className="size-3.5" />Needs refresh</span> : row.record ? <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800"><LockKeyhole aria-hidden="true" className="size-3.5" />Draft</span> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">Preview</span>}</td><td className="px-5 py-4 text-right">{row.record?.status === 'pending' ? <button type="button" onClick={() => markCredited(row.record!)} disabled={!creditEligible || row.isStaleDraft || busyId !== null} title={row.isStaleDraft ? 'Click Generate or refresh draft to save updated attendance' : creditEligible ? 'Record the payroll as credited' : `Available ${creditDateLabel}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45">{busyId === row.record.id ? 'Saving…' : row.isStaleDraft ? 'Refresh draft first' : 'Mark credited'}</button> : row.record?.status === 'paid' ? <span className="text-xs font-medium text-slate-500">{row.record.creditedAt ? formatIndiaDate(row.record.creditedAt) : 'Recorded'}</span> : <span className="text-xs text-slate-400">Generate draft first</span>}</td></tr>)}</tbody></table></div>
      </>}
      {!creditEligible && periodComplete && rows.some((row) => row.record?.status === 'pending') && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Drafts can be marked credited from {creditDateLabel}. This action records payment; no bank transfer is initiated.</p>}
    </section>
  </div>
}

function SummaryCard({ label, value, detail, icon: Icon }: { label: string; value: string | number; detail: string; icon: typeof CalendarDays }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold text-slate-500">{label}</p><Icon aria-hidden="true" className="size-4 text-blue-600" /></div><p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div>
}
