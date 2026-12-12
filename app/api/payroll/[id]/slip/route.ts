import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getAccessUser } from '@/lib/access'
import { db } from '@/lib/db'
import { payrollRecords } from '@/lib/db/schema'
import { formatPayrollMonth } from '@/lib/payroll'

function pdfText(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '')
}

function formatAmount(amount: string) {
  return `INR ${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getAccessUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id: rawId } = await context.params
  const id = Number(rawId)
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Salary slip not found.' }, { status: 404 })

  const [record] = await db.select().from(payrollRecords).where(eq(payrollRecords.id, id))
  if (!record || (record.userId !== session.id && session.role !== 'super_admin')) {
    return NextResponse.json({ error: 'Salary slip not found.' }, { status: 404 })
  }
  if (record.status !== 'paid' || !record.creditedAt) {
    return NextResponse.json({ error: 'This salary slip is available after payroll is marked as credited.' }, { status: 404 })
  }

  const document = await PDFDocument.create()
  const page = document.addPage([612, 792])
  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(0.08, 0.16, 0.29)
  const blue = rgb(0.12, 0.36, 0.82)
  const muted = rgb(0.39, 0.45, 0.54)
  const line = rgb(0.88, 0.91, 0.95)
  const ink = rgb(0.12, 0.17, 0.25)

  page.drawRectangle({ x: 0, y: 690, width: 612, height: 102, color: navy })
  page.drawRectangle({ x: 0, y: 687, width: 612, height: 3, color: blue })
  page.drawText('FRONTCREWTRACK', { x: 44, y: 748, size: 10, font: bold, color: rgb(0.75, 0.83, 0.97) })
  page.drawText('Salary slip', { x: 44, y: 711, size: 25, font: bold, color: rgb(1, 1, 1) })
  try {
    const logoBytes = await readFile(path.join(process.cwd(), 'public', 'frontcrewtrack-logo.png'))
    const logoImage = await document.embedPng(logoBytes)
    const boxX = 412
    const boxY = 711
    const boxW = 164
    const boxH = 60
    page.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH, color: rgb(1, 1, 1) })
    const dims = logoImage.scaleToFit(boxW - 14, boxH - 12)
    page.drawImage(logoImage, {
      x: boxX + (boxW - dims.width) / 2,
      y: boxY + (boxH - dims.height) / 2,
      width: dims.width,
      height: dims.height,
    })
  } catch {
    // Continue rendering the salary slip even if the logo asset cannot be read.
  }
  page.drawText(pdfText(formatPayrollMonth(record.payrollMonth)), { x: 44, y: 672, size: 13, font: bold, color: blue })
  page.drawText(`Credited ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(record.creditedAt))}`, { x: 44, y: 651, size: 10, font: regular, color: muted })

  page.drawText('EMPLOYEE DETAILS', { x: 44, y: 606, size: 9, font: bold, color: muted })
  page.drawText(pdfText(record.employeeName) || 'Employee', { x: 44, y: 582, size: 16, font: bold, color: ink })
  page.drawText(`Employee code  ${pdfText(record.employeeCode)}`, { x: 44, y: 561, size: 10, font: regular, color: muted })
  page.drawText(`Department  ${pdfText(record.department)}`, { x: 300, y: 561, size: 10, font: regular, color: muted })

  page.drawText('ATTENDANCE SUMMARY', { x: 44, y: 514, size: 9, font: bold, color: muted })
  const summary = [
    ['Scheduled working days', `${record.workingDays} days`],
    ['Recorded attendance', `${record.attendedDays} days`],
    ['Unrecorded working days', `${record.unpaidDays} days`],
  ]
  let y = 488
  for (const [label, value] of summary) {
    page.drawText(label, { x: 44, y, size: 11, font: regular, color: ink })
    page.drawText(value, { x: 500 - bold.widthOfTextAtSize(value, 11), y, size: 11, font: bold, color: ink })
    page.drawLine({ start: { x: 44, y: y - 12 }, end: { x: 568, y: y - 12 }, thickness: 0.7, color: line })
    y -= 32
  }

  page.drawText('PAY BREAKDOWN', { x: 44, y: 376, size: 9, font: bold, color: muted })
  page.drawText('Monthly salary', { x: 44, y: 350, size: 11, font: regular, color: ink })
  page.drawText(formatAmount(record.monthlySalary), { x: 568 - bold.widthOfTextAtSize(formatAmount(record.monthlySalary), 11), y: 350, size: 11, font: bold, color: ink })
  page.drawText(`Attendance deduction (${record.unpaidDays} unpaid days)`, { x: 44, y: 321, size: 11, font: regular, color: ink })
  page.drawText(`- ${formatAmount(record.attendanceDeduction)}`, { x: 568 - bold.widthOfTextAtSize(`- ${formatAmount(record.attendanceDeduction)}`, 11), y: 321, size: 11, font: bold, color: ink })
  page.drawLine({ start: { x: 44, y: 299 }, end: { x: 568, y: 299 }, thickness: 1, color: line })

  page.drawRectangle({ x: 32, y: 220, width: 548, height: 58, color: rgb(0.93, 0.96, 1), borderColor: rgb(0.83, 0.89, 0.99), borderWidth: 1 })
  page.drawText('NET AMOUNT CREDITED', { x: 48, y: 254, size: 9, font: bold, color: blue })
  const netAmount = formatAmount(record.netSalary)
  page.drawText(netAmount, { x: 564 - bold.widthOfTextAtSize(netAmount, 19), y: 239, size: 19, font: bold, color: navy })

  page.drawLine({ start: { x: 44, y: 89 }, end: { x: 568, y: 89 }, thickness: 0.7, color: line })
  page.drawText('Based on recorded Monday-Saturday attendance; unrecorded working days are unpaid.', { x: 44, y: 69, size: 8, font: regular, color: muted })
  page.drawText('Sundays and major Hindu India festival holidays are excluded; other leave is not tracked.', { x: 44, y: 55, size: 8, font: regular, color: muted })
  page.drawText('This confirms a recorded credit; it is not a bank transfer instruction.', { x: 44, y: 41, size: 8, font: regular, color: muted })

  const pdfBytes = await document.save({ useObjectStreams: false })
  const filename = `salary-slip-${record.employeeCode.replace(/[^a-zA-Z0-9_-]/g, '-')}-${record.payrollMonth}.pdf`
  return new Response(pdfBytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
