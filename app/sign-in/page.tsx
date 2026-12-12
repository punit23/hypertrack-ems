'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, LoaderCircle } from 'lucide-react'
import { signIn } from '@/lib/auth-client'

export default function SignInPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'idle' | 'signing-in' | 'redirecting'>('idle')
  const isSubmitting = status !== 'idle'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setStatus('signing-in')
    try {
      const result = await signIn.email({ email, password })
      if (result.error) {
        setError('Unable to sign in. Check your credentials.')
        setStatus('idle')
        return
      }
      setStatus('redirecting')
      router.replace('/')
      router.refresh()
    } catch {
      setError('We could not sign you in. Check your connection and try again.')
      setStatus('idle')
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-2 sm:px-5 sm:py-8">
      <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:gap-6 sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src="/frontcrewtrack-logo.png"
            alt="FrontCrew — Always there"
            className="h-12 w-auto max-w-full object-contain sm:h-16"
          />
          <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:mt-4 sm:text-3xl">Welcome back</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to mark attendance and view your history.</p>
        </div>
        <label className="flex flex-col gap-2 text-sm font-semibold text-slate-700">
          Email
          <input required disabled={isSubmitting} type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" value={email} onChange={(event) => setEmail(event.target.value)} className="rounded-xl border border-slate-200 px-4 py-3 font-normal outline-none focus:border-blue-500 disabled:cursor-wait disabled:bg-slate-50 disabled:text-slate-500" />
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold text-slate-700">
          Password
          <input required disabled={isSubmitting} type="password" autoComplete="current-password" enterKeyHint="go" value={password} onChange={(event) => setPassword(event.target.value)} className="rounded-xl border border-slate-200 px-4 py-3 font-normal outline-none focus:border-blue-500 disabled:cursor-wait disabled:bg-slate-50 disabled:text-slate-500" />
        </label>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <button type="submit" disabled={isSubmitting} aria-busy={isSubmitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-bold text-white transition hover:bg-blue-700 disabled:cursor-wait disabled:bg-blue-500 disabled:shadow-none">
          {status === 'signing-in' && <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />}
          {status === 'redirecting' && <CheckCircle2 aria-hidden="true" className="size-5" />}
          {status === 'signing-in' ? 'Signing you in…' : status === 'redirecting' ? 'Success — loading workspace…' : 'Sign in'}
        </button>
        {isSubmitting && <p role="status" aria-live="polite" className="-mt-3 text-center text-xs font-medium text-slate-500">{status === 'signing-in' ? 'Verifying your account securely…' : 'Your session is ready. Redirecting shortly…'}</p>}
        <a href="/downloads/FrontCrewTrack.apk" download="FrontCrewTrack.apk" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-center font-bold text-blue-700 transition hover:bg-blue-100">
          Download the Android app
        </a>
        <p className="-mt-4 text-center text-xs text-slate-500">For Android 7.0 and newer</p>
      </form>
    </main>
  )
}
