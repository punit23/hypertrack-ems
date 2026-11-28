import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(request: Request) {
  const requestHeaders = await headers()
  const session = await auth.api.getSession({ headers: requestHeaders })

  if (!session?.user) {
    return NextResponse.json({ error: 'Sign in again to update your email address.' }, { status: 401 })
  }

  let body: { email?: unknown; currentPassword?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''

  if (email.length > 254 || !emailPattern.test(email)) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  }

  if (email === session.user.email.toLowerCase()) {
    return NextResponse.json({ changed: false })
  }

  if (!currentPassword) {
    return NextResponse.json({ error: 'Enter your current password to confirm this change.' }, { status: 400 })
  }

  try {
    await auth.api.verifyPassword({
      body: { password: currentPassword },
      headers: requestHeaders,
    })
  } catch {
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 })
  }

  try {
    const [updatedUser] = await db
      .update(user)
      .set({ email, emailVerified: false, updatedAt: new Date() })
      .where(eq(user.id, session.user.id))
      .returning({ email: user.email })

    if (!updatedUser) {
      return NextResponse.json({ error: 'Unable to update your account.' }, { status: 404 })
    }

    return NextResponse.json({ changed: true, email: updatedUser.email })
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      return NextResponse.json({ error: 'That email address is already in use.' }, { status: 409 })
    }
    throw error
  }
}
