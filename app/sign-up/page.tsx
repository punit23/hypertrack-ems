'use client'

import { FormEvent, useState } from 'react'
import { CheckCircle2, LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { signUp } from '@/lib/auth-client'

export default function SignUpPage() {
  const router = useRouter()
  const [form, setForm] = useState({ name: 'Test Employee', email: 'employee@frontcrewtrack.test', password: '' })
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'idle' | 'creating' | 'redirecting'>('idle')
  const isSubmitting = status !== 'idle'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setStatus('creating')
    try {
      const result = await signUp.email(form)
      if (result.error) {
        setError(result.error.message ?? 'Unable to create account')
        setStatus('idle')
        return
      }
      const employee = await fetch('/api/employees', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ employeeCode: 'EMP-TEST-001', department: 'Engineering', office: 'Main Office' }) })
      if (!employee.ok) {
        setError('Your account was created, but the employee profile could not be prepared. Please contact an administrator.')
        setStatus('idle')
        return
      }
      setStatus('redirecting')
      router.replace('/')
      router.refresh()
    } catch {
      setError('We could not create your account. Check your connection and try again.')
      setStatus('idle')
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5"><form onSubmit={submit} className="flex w-full max-w-md flex-col gap-5 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm"><div className="flex flex-col items-center text-center"><img src="/frontcrewtrack-logo.png" alt="FrontCrew — Always there" className="h-14 w-auto max-w-full object-contain" /><h1 className="mt-3 text-2xl font-bold text-slate-900">Create employee account</h1></div><fieldset disabled={isSubmitting} className="contents">{(['name', 'email', 'password'] as const).map((key) => <label key={key} className="flex flex-col gap-2 text-sm font-semibold capitalize text-slate-700">{key}<input required type={key === 'password' ? 'password' : key === 'email' ? 'email' : 'text'} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="rounded-xl border border-slate-200 px-4 py-3 font-normal disabled:cursor-wait disabled:bg-slate-50" /></label>)}</fieldset>{error && <p role="alert" className="text-sm text-rose-600">{error}</p>}<button type="submit" disabled={isSubmitting} aria-busy={isSubmitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-bold text-white transition hover:bg-blue-700 disabled:cursor-wait disabled:bg-blue-500">{status === 'creating' && <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />}{status === 'redirecting' && <CheckCircle2 aria-hidden="true" className="size-5" />}{status === 'creating' ? 'Creating your account…' : status === 'redirecting' ? 'Success — loading workspace…' : 'Create account'}</button>{isSubmitting && <p role="status" aria-live="polite" className="-mt-3 text-center text-xs font-medium text-slate-500">{status === 'creating' ? 'Setting up your secure account…' : 'Your workspace is ready. Redirecting shortly…'}</p>}<a href="/downloads/FrontCrewTrack.apk" download="FrontCrewTrack.apk" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-center font-bold text-blue-700 transition hover:bg-blue-100">Download the Android app</a><p className="-mt-3 text-center text-xs text-slate-500">For Android 7.0 and newer</p></form></main>
}
