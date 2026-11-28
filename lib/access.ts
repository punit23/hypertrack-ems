import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db, ensureAccessColumns } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { getBootstrapSuperAdminEmails } from '@/lib/super-admin'

export type AccessUser = { id: string; name: string; email: string; image?: string | null; role: 'employee' | 'super_admin' }

/** Emails explicitly allowed to receive the super-admin role during bootstrap. */
export function isConfiguredSuperAdminEmail(email: string) {
  return getBootstrapSuperAdminEmails().includes(email.trim().toLowerCase())
}

export async function getAccessUser(): Promise<AccessUser | null> {
  await ensureAccessColumns()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  // Apply bootstrap access here as well as in the migration. This covers an
  // already-running serverless instance whose role column predates the setting.
  if (isConfiguredSuperAdminEmail(session.user.email)) {
    await db.update(user).set({ role: 'super_admin' }).where(eq(user.id, session.user.id))
  }
  const [record] = await db.select({ role: user.role }).from(user).where(eq(user.id, session.user.id))
  if (!record) return null
  return { ...session.user, role: record.role === 'super_admin' ? 'super_admin' : 'employee' }
}

export async function requireSuperAdmin() {
  const user = await getAccessUser()
  return user?.role === 'super_admin' ? user : null
}
