import { NextResponse } from 'next/server'
import { and, asc, eq } from 'drizzle-orm'
import { requireSuperAdmin } from '@/lib/access'
import { db } from '@/lib/db'
import { offices } from '@/lib/db/schema'

export async function GET() {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json(await db.select().from(offices).where(eq(offices.userId, session.id)).orderBy(asc(offices.id)))
}

export async function POST(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const name = String(body.name ?? '').trim()
  const latitude = Number(body.latitude)
  const longitude = Number(body.longitude)
  const radiusMeters = Number(body.radiusMeters)
  if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(radiusMeters) || radiusMeters < 10) return NextResponse.json({ error: 'Name, valid coordinates, and a radius of at least 10 meters are required' }, { status: 400 })
  const [office] = await db.insert(offices).values({ userId: session.id, name, address: String(body.address ?? ''), latitude: latitude.toString(), longitude: longitude.toString(), radiusMeters: Math.round(radiusMeters) }).returning()
  return NextResponse.json(office, { status: 201 })
}

export async function PATCH(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const id = Number(body.id)
  if (!id) return NextResponse.json({ error: 'Office is required' }, { status: 400 })
  const [office] = await db.update(offices).set({ ...(body.name ? { name: String(body.name) } : {}), ...(body.address !== undefined ? { address: String(body.address) } : {}), ...(body.radiusMeters ? { radiusMeters: Math.max(10, Math.round(Number(body.radiusMeters))) } : {}), ...(body.status ? { status: String(body.status) } : {}), updatedAt: new Date() }).where(and(eq(offices.id, id), eq(offices.userId, session.id))).returning()
  return office ? NextResponse.json(office) : NextResponse.json({ error: 'Office not found' }, { status: 404 })
}

export async function DELETE(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await request.json().catch(() => ({}))
  await db.delete(offices).where(and(eq(offices.id, Number(id)), eq(offices.userId, session.id)))
  return NextResponse.json({ success: true })
}
