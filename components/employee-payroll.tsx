'use client'

import { useState } from 'react'
import { Download, FileText, ShieldCheck } from 'lucide-react'
import { formatINR, formatIndiaDate, formatPayrollMonth } from '@/lib/payroll'

type PayrollRecord = { id: number; payrollMonth: string; employeeName: string; employeeCode: string; department: string; monthlySalary: string; workingDays: number; attendedDays: number; unpaidDays: number; attendanceDeduction: string; netSalary: string; creditedAt: string | null; status: string }

export function EmployeePayroll({ records }: { records: PayrollRecord[] }) {
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [notice, setNotice] = useState('')

  async function downloadSlip(record: PayrollRecord) {
    setDownloadingId(record.id)
    setNotice('')
    try {
      const response = await fetch(`/api/payroll/${record.id}/slip`, { cache: 'no-store' })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        setNotice(result.error ?? 'Unable to download this salary slip.')
        return
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `salary-slip-${record.employeeCode.replace(/[^a-zA-Z0-9_-]/g, '-')}-${record.payrollMonth}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch {
      setNotice('Unable to download this salary slip. Check your connection and try again.')
    } finally {
      setDownloadingId(null)
    }
  }

  return <div className="flex flex-col gap-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Your compensation</p><h2 className="mt-2 text-xl font-bold text-slate-900">Salary slips</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">Download a PDF for each month after your administrator records the salary as credited. Unpaid days reflect Monday–Saturday working days without recorded attendance; Sundays and major Hindu India festival holidays are excluded.</p><div className="mt-5 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900"><ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-700" /><p>Your salary information and slips are visible only to your account and authorized administrators.</p></div></section>
    {notice && <p role="status" className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{notice}</p>}
    {records.length ? <section aria-label="Available salary slips" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="divide-y divide-slate-100">{records.filter((record) => record.status === 'paid').map((record) => <article key={record.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><FileText aria-hidden="true" className="size-5" /></span><div className="min-w-0"><h3 className="font-bold text-slate-900">{formatPayrollMonth(record.payrollMonth)}</h3><p className="mt-1 text-xs text-slate-500">{record.employeeCode} · {record.department}</p><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><span>{record.attendedDays} / {record.workingDays} working days attended</span><span>Deduction {formatINR(record.attendanceDeduction)}</span><span>Credited {record.creditedAt ? formatIndiaDate(record.creditedAt) : '—'}</span></div></div></div><div className="flex items-center justify-between gap-3 sm:justify-end"><p className="text-lg font-bold tabular-nums text-slate-900">{formatINR(record.netSalary)}</p><button type="button" onClick={() => downloadSlip(record)} disabled={downloadingId !== null} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"> <Download aria-hidden="true" className="size-4" />{downloadingId === record.id ? 'Preparing…' : 'Download PDF'}</button></div></article>)}</div></section> : <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-14 text-center"><span className="mx-auto grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-500"><FileText aria-hidden="true" className="size-5" /></span><h3 className="mt-4 font-bold text-slate-800">No salary slips yet</h3><p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">Your PDF salary slips will appear here once payroll has been prepared and marked as credited by your administrator.</p></section>}
  </div>
}
