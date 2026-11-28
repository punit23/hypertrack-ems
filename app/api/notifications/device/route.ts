import { NextResponse } from 'next/server'
import { getAccessUser } from '@/lib/access'
import { db, ensurePushSubscriptionsTable } from '@/lib/db'
import { pushSubscriptions } from '@/lib/db/schema'

export async function POST(request: Request) {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const platform = body.platform === 'android' ? 'android' : body.platform === 'web' ? 'web' : null
  if (!token || token.length > 4096 || !platform) return NextResponse.json({ error: 'A valid device token is required' }, { status: 400 })

  await ensurePushSubscriptionsTable()
  await db.insert(pushSubscriptions)
    .values({ userId: session.id, token, platform, updatedAt: new Date() })
    .onConflictDoUpdate({ target: pushSubscriptions.token, set: { userId: session.id, platform, updatedAt: new Date() } })

  return NextResponse.json({ ok: true })
}
