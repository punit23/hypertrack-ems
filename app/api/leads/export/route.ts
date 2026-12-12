import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { desc, inArray } from 'drizzle-orm'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { requireSuperAdmin } from '@/lib/access'
import { db, ensureLeadManagementTables } from '@/lib/db'
import { auditLogs, leadActivities, leads, user } from '@/lib/db/schema'
import { buildXlsxWorkbook } from '@/lib/xlsx'

export const runtime = 'nodejs'

function formatIndiaDateTime(value: Date | string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

function pdfText(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number, maxLines = 4): string[] {
  const clean = pdfText(text)
  if (!clean) return []
  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate
      continue
    }
    if (current) lines.push(current)
    current = word
    if (lines.length === maxLines) break
  }
  if (current && lines.length < maxLines) lines.push(current)
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1]
    if (font.widthOfTextAtSize(last, size) > maxWidth) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, last.length - 4))}...`
    }
  }
  return lines
}

export async function GET(request: Request) {
  const session = await requireSuperAdmin()
  if (!session) {
    return NextResponse.json({ error: 'Only super admins can export leads.' }, { status: 403 })
  }
  await ensureLeadManagementTables()

  const { searchParams } = new URL(request.url)
  const format = searchParams.get('format') === 'pdf' ? 'pdf' : 'xlsx'

  const leadRows = await db.select().from(leads).orderBy(desc(leads.updatedAt))
  const leadIds = leadRows.map((row) => row.id)

  const [activityRows, peopleRows] = await Promise.all([
    leadIds.length
      ? db
          .select()
          .from(leadActivities)
          .where(inArray(leadActivities.leadId, leadIds))
          .orderBy(desc(leadActivities.createdAt))
      : Promise.resolve([]),
    db.select({ id: user.id, name: user.name, email: user.email }).from(user),
  ])

  const peopleById = new Map(peopleRows.map((person) => [person.id, person]))
  const leadsById = new Map(leadRows.map((lead) => [lead.id, lead]))
  const activitiesByLead = new Map<number, typeof activityRows>()
  for (const act of activityRows) {
    const list = activitiesByLead.get(act.leadId) ?? []
    list.push(act)
    activitiesByLead.set(act.leadId, list)
  }

  await db
    .insert(auditLogs)
    .values({
      userId: session.id,
      action: 'leads_exported',
      entityType: 'lead',
      entityId: null,
      details: `Exported ${leadRows.length} leads and ${activityRows.length} activities as ${format.toUpperCase()}.`,
    })
    .catch(() => undefined)

  const dateSlug = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

  if (format === 'xlsx') {
    const leadsSheetRows = [
      [
        'ID',
        'Contact Name',
        'Company',
        'Phone',
        'Email',
        'City',
        'Source',
        'Stage',
        'Priority',
        'Owner',
        'Owner Email',
        'Created By',
        'Next Follow-up (IST)',
        'Last Contacted (IST)',
        'Total Activities',
        'Latest Activity',
        'Notes',
        'Created At (IST)',
        'Updated At (IST)',
      ],
      ...leadRows.map((lead) => {
        const owner = peopleById.get(lead.assignedToUserId)
        const creator = peopleById.get(lead.createdByUserId)
        const acts = activitiesByLead.get(lead.id) ?? []
        const latest = acts[0]
        const latestSummary = latest
          ? `${latest.activityType.toUpperCase()}${latest.outcome ? `: ${latest.outcome}` : ''}${latest.note ? ` (${latest.note})` : ''}`
          : ''

        return [
          lead.id,
          lead.contactName,
          lead.companyName,
          lead.phone,
          lead.email,
          lead.city,
          lead.source,
          lead.status,
          lead.priority,
          owner?.name ?? 'Unassigned',
          owner?.email ?? '',
          creator?.name ?? '',
          formatIndiaDateTime(lead.nextFollowUpAt),
          formatIndiaDateTime(lead.lastContactedAt),
          acts.length,
          latestSummary,
          lead.notes,
          formatIndiaDateTime(lead.createdAt),
          formatIndiaDateTime(lead.updatedAt),
        ]
      }),
    ]

    const activitiesSheetRows = [
      [
        'Activity ID',
        'Lead ID',
        'Contact Name',
        'Company',
        'Activity Type',
        'Outcome',
        'Note',
        'Next Follow-up (IST)',
        'Logged By',
        'Created At (IST)',
      ],
      ...activityRows.map((act) => {
        const lead = leadsById.get(act.leadId)
        const actor = peopleById.get(act.userId)
        return [
          act.id,
          act.leadId,
          lead?.contactName ?? `Lead #${act.leadId}`,
          lead?.companyName ?? '',
          act.activityType,
          act.outcome,
          act.note,
          formatIndiaDateTime(act.nextFollowUpAt),
          actor?.name ?? 'Team member',
          formatIndiaDateTime(act.createdAt),
        ]
      }),
    ]

    const xlsxBuffer = buildXlsxWorkbook([
      { name: 'Leads', rows: leadsSheetRows },
      { name: 'Lead Activities', rows: activitiesSheetRows },
    ])

    return new Response(new Uint8Array(xlsxBuffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="frontcrewtrack-leads-${dateSlug}.xlsx"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  // PDF Report (A4 Landscape: 841.89 x 595.28)
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const pageWidth = 841.89
  const pageHeight = 595.28
  const marginX = 34
  const contentWidth = pageWidth - marginX * 2
  const navy = rgb(0.08, 0.16, 0.29)
  const blue = rgb(0.12, 0.36, 0.82)
  const ink = rgb(0.12, 0.17, 0.25)
  const muted = rgb(0.39, 0.45, 0.54)
  const lineColor = rgb(0.87, 0.9, 0.94)
  const softBg = rgb(0.96, 0.97, 0.99)

  let logoImage: Awaited<ReturnType<typeof doc.embedPng>> | null = null
  try {
    const logoBytes = await readFile(path.join(process.cwd(), 'public', 'frontcrewtrack-logo.png'))
    logoImage = await doc.embedPng(logoBytes)
  } catch {
    logoImage = null
  }

  const pages: PDFPage[] = []
  let page = doc.addPage([pageWidth, pageHeight])
  pages.push(page)

  // First-page hero header
  page.drawRectangle({ x: 0, y: pageHeight - 82, width: pageWidth, height: 82, color: navy })
  page.drawRectangle({ x: 0, y: pageHeight - 85, width: pageWidth, height: 3, color: blue })
  page.drawText('FRONTCREWTRACK', { x: marginX, y: pageHeight - 30, size: 10, font: bold, color: rgb(0.75, 0.83, 0.97) })
  page.drawText('Leads & Activity Export', { x: marginX, y: pageHeight - 58, size: 21, font: bold, color: rgb(1, 1, 1) })
  page.drawText(pdfText(`Generated ${formatIndiaDateTime(new Date())} IST · By ${session.name}`), {
    x: marginX,
    y: pageHeight - 74,
    size: 8.5,
    font: regular,
    color: rgb(0.82, 0.88, 0.98),
  })

  if (logoImage) {
    const boxW = 148
    const boxH = 52
    const boxX = pageWidth - marginX - boxW
    const boxY = pageHeight - 68
    page.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH, color: rgb(1, 1, 1) })
    const dims = logoImage.scaleToFit(boxW - 12, boxH - 10)
    page.drawImage(logoImage, {
      x: boxX + (boxW - dims.width) / 2,
      y: boxY + (boxH - dims.height) / 2,
      width: dims.width,
      height: dims.height,
    })
  }

  // Summary strip
  const nowMs = Date.now()
  const dueCount = leadRows.filter(
    (lead) =>
      lead.nextFollowUpAt &&
      new Date(lead.nextFollowUpAt).getTime() <= nowMs &&
      !['won', 'lost'].includes(lead.status),
  ).length
  const qualifiedCount = leadRows.filter((lead) => lead.status === 'qualified').length
  const wonCount = leadRows.filter((lead) => lead.status === 'won').length

  const stats = [
    ['TOTAL LEADS', String(leadRows.length)],
    ['CALLS DUE', String(dueCount)],
    ['QUALIFIED', String(qualifiedCount)],
    ['WON', String(wonCount)],
    ['ACTIVITIES', String(activityRows.length)],
  ]
  const cardW = (contentWidth - 32) / 5
  const statsY = pageHeight - 134
  stats.forEach(([label, value], index) => {
    const x = marginX + index * (cardW + 8)
    page.drawRectangle({ x, y: statsY, width: cardW, height: 38, color: softBg, borderColor: lineColor, borderWidth: 0.8 })
    page.drawText(label, { x: x + 10, y: statsY + 24, size: 7.5, font: bold, color: muted })
    page.drawText(value, { x: x + 10, y: statsY + 9, size: 14, font: bold, color: navy })
  })

  let y = statsY - 22

  function ensureSpace(requiredHeight: number) {
    if (y - requiredHeight >= 42) return
    page = doc.addPage([pageWidth, pageHeight])
    pages.push(page)
    page.drawRectangle({ x: 0, y: pageHeight - 36, width: pageWidth, height: 36, color: navy })
    page.drawText('FRONTCREWTRACK · Leads & Activity Export (continued)', {
      x: marginX,
      y: pageHeight - 23,
      size: 10,
      font: bold,
      color: rgb(1, 1, 1),
    })
    y = pageHeight - 58
  }

  if (!leadRows.length) {
    page.drawText('No leads recorded yet.', { x: marginX, y, size: 12, font: regular, color: muted })
  }

  for (const lead of leadRows) {
    const owner = peopleById.get(lead.assignedToUserId)
    const acts = activitiesByLead.get(lead.id) ?? []
    const noteLines = lead.notes ? wrapLines(`Notes: ${lead.notes}`, regular, 8.5, contentWidth - 20, 3) : []
    const actLines = acts.slice(0, 6).flatMap((act) => {
      const actor = peopleById.get(act.userId)?.name ?? 'Team member'
      const line = `[${formatIndiaDateTime(act.createdAt)}] ${act.activityType.toUpperCase()}${act.outcome ? ` - ${act.outcome}` : ''}${act.note ? `: ${act.note}` : ''} (by ${actor})`
      return wrapLines(line, regular, 8, contentWidth - 28, 2)
    })

    const cardHeight = 56 + noteLines.length * 11 + (actLines.length ? 16 + actLines.length * 10.5 : 0) + (acts.length > 6 ? 11 : 0)
    ensureSpace(cardHeight + 10)

    const topY = y
    page.drawRectangle({
      x: marginX,
      y: topY - cardHeight,
      width: contentWidth,
      height: cardHeight,
      color: rgb(1, 1, 1),
      borderColor: lineColor,
      borderWidth: 0.9,
    })
    page.drawRectangle({
      x: marginX,
      y: topY - 22,
      width: contentWidth,
      height: 22,
      color: softBg,
    })

    const title = pdfText(`#${lead.id}  ${lead.contactName}${lead.companyName ? ` — ${lead.companyName}` : ''}`)
    page.drawText(title.slice(0, 88), { x: marginX + 10, y: topY - 15, size: 10.5, font: bold, color: navy })

    const badgeText = pdfText(`${lead.status.toUpperCase()}  |  ${lead.priority.toUpperCase()} PRIORITY`)
    page.drawText(badgeText, {
      x: pageWidth - marginX - 10 - bold.widthOfTextAtSize(badgeText, 8),
      y: topY - 14.5,
      size: 8,
      font: bold,
      color: blue,
    })

    const contactLine = pdfText(
      `Phone: ${lead.phone || '—'}   |   Email: ${lead.email || '—'}   |   City: ${lead.city || '—'}   |   Source: ${lead.source || 'Other'}`,
    )
    page.drawText(contactLine.slice(0, 125), { x: marginX + 10, y: topY - 36, size: 8.5, font: regular, color: ink })

    const metaLine = pdfText(
      `Owner: ${owner?.name ?? 'Unassigned'}   |   Next Follow-up: ${formatIndiaDateTime(lead.nextFollowUpAt)}   |   Last Contacted: ${formatIndiaDateTime(lead.lastContactedAt)}`,
    )
    page.drawText(metaLine.slice(0, 125), { x: marginX + 10, y: topY - 49, size: 8.5, font: regular, color: muted })

    let cursorY = topY - 62
    for (const line of noteLines) {
      page.drawText(line, { x: marginX + 10, y: cursorY, size: 8.5, font: regular, color: ink })
      cursorY -= 11
    }

    if (actLines.length) {
      cursorY -= 4
      page.drawText(`INTERACTIONS (${acts.length})`, { x: marginX + 10, y: cursorY, size: 7.5, font: bold, color: blue })
      cursorY -= 11
      for (const line of actLines) {
        page.drawText(line, { x: marginX + 16, y: cursorY, size: 8, font: regular, color: muted })
        cursorY -= 10.5
      }
      if (acts.length > 6) {
        page.drawText(`+ ${acts.length - 6} earlier interactions (see Excel export for full archive)`, {
          x: marginX + 16,
          y: cursorY,
          size: 7.5,
          font: regular,
          color: muted,
        })
      }
    }

    y = topY - cardHeight - 10
  }

  pages.forEach((p, idx) => {
    const label = `Page ${idx + 1} of ${pages.length}`
    p.drawText(label, {
      x: pageWidth - marginX - regular.widthOfTextAtSize(label, 8),
      y: 18,
      size: 8,
      font: regular,
      color: muted,
    })
  })

  const pdfBytes = await doc.save({ useObjectStreams: false })
  return new Response(new Uint8Array(pdfBytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="frontcrewtrack-leads-${dateSlug}.pdf"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
