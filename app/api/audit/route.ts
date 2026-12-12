import { NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { getAccessUser } from '@/lib/access'
import { db } from '@/lib/db'
import { auditLogs } from '@/lib/db/schema'

async function getUser() {
  const session = await getAccessUser()
  if (!session) throw new Error('Unauthorized')
  return session
}

export async function GET() {
  try {
    const user = await getUser()
    const isSuperAdmin = user.role === 'super_admin'
    const rows = await db.select().from(auditLogs).where(isSuperAdmin ? undefined : eq(auditLogs.userId, user.id)).orderBy(desc(auditLogs.createdAt)).limit(500)
    return NextResponse.json(rows)
  } catch { return NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
}

export async function POST(request: Request) {
  try {
    const user = await getUser()
    const body = await request.json()
    if (!body.action || !body.entityType) return NextResponse.json({ error: 'Action and entity type are required.' }, { status: 400 })
    const [row] = await db.insert(auditLogs).values({ userId: user.id, action: String(body.action), entityType: String(body.entityType), entityId: body.entityId ? String(body.entityId) : null, details: body.details ? JSON.stringify(body.details) : '' }).returning()
    return NextResponse.json(row, { status: 201 })
  } catch { return NextResponse.json({ error: 'Unable to create audit log.' }, { status: 400 }) }
}

export async function DELETE() {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.role !== 'super_admin') return NextResponse.json({ error: 'Only super admins can clear audit logs.' }, { status: 403 })
  await db.delete(auditLogs)
  return NextResponse.json({ success: true })
}
