const RESEND_API_URL = 'https://api.resend.com/emails'
const FROM = process.env.RESEND_FROM ?? 'HyperTrack EMS <onboarding@resend.dev>'
const APP_NAME = 'HyperTrack EMS'

/** Send transactional mail with Resend. Set RESEND_API_KEY and RESEND_FROM. */
export async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.warn(`[email] RESEND_API_KEY is not configured — skipping email to ${to}: ${subject}`)
    return
  }
  try {
    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], subject, html }),
    })
    if (!response.ok) {
      const detail = await response.text()
      throw new Error(`${response.status} ${detail}`)
    }
  } catch (error) {
    console.error('[email] Resend delivery failed:', error)
  }
}

// ---------------------------------------------------------------------------
// Shared layout wrapper
// ---------------------------------------------------------------------------
function layout(title: string, body: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${title}</title><style>body{margin:0;background:#f7f9fc;font-family:system-ui,sans-serif;color:#15294b}.card{max-width:560px;margin:40px auto;background:#fff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden}.header{background:#2563eb;padding:28px 32px}.header h1{margin:0;font-size:20px;color:#fff;font-weight:700}.body{padding:28px 32px}.body p{margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155}.badge{display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700}.badge-pending{background:#fef3c7;color:#92400e}.badge-approved{background:#d1fae5;color:#065f46}.badge-declined{background:#fee2e2;color:#991b1b}.footer{padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8}table.detail{width:100%;border-collapse:collapse;margin:12px 0 20px}table.detail td{padding:8px 0;font-size:14px;border-bottom:1px solid #f1f5f9}table.detail td:first-child{color:#64748b;width:40%}table.detail td:last-child{font-weight:600;color:#0f172a}</style></head><body><div class="card"><div class="header"><h1>🗓️ ${APP_NAME} — ${title}</h1></div><div class="body">${body}</div><div class="footer">This is an automated message from ${APP_NAME}. Please do not reply to this email.</div></div></body></html>`
}

// ---------------------------------------------------------------------------
// Leave email templates
// ---------------------------------------------------------------------------

/** Sent to employee confirming their application was received */
export async function sendLeaveAppliedToEmployee(opts: {
  to: string
  employeeName: string
  leaveType: string
  startDate: string
  endDate: string
  reason: string
}) {
  const subject = `Leave Application Received — ${opts.leaveType} Leave`
  const body = `
    <p>Hi <strong>${opts.employeeName}</strong>,</p>
    <p>Your leave application has been submitted successfully and is pending review by the admin.</p>
    <table class="detail">
      <tr><td>Leave Type</td><td>${opts.leaveType} Leave</td></tr>
      <tr><td>From</td><td>${opts.startDate}</td></tr>
      <tr><td>To</td><td>${opts.endDate}</td></tr>
      <tr><td>Reason</td><td>${opts.reason || '—'}</td></tr>
      <tr><td>Status</td><td><span class="badge badge-pending">Pending</span></td></tr>
    </table>
    <p>You will be notified by email once the admin reviews your request.</p>
  `
  await sendEmail(opts.to, subject, layout('Leave Application Received', body))
}

/** Sent to admin when an employee applies for leave */
export async function sendLeaveAppliedToAdmin(opts: {
  to: string
  employeeName: string
  employeeCode: string
  department: string
  leaveType: string
  startDate: string
  endDate: string
  reason: string
}) {
  const subject = `New Leave Request — ${opts.employeeName} (${opts.employeeCode})`
  const body = `
    <p>A new leave application has been submitted and requires your approval.</p>
    <table class="detail">
      <tr><td>Employee</td><td>${opts.employeeName}</td></tr>
      <tr><td>Employee Code</td><td>${opts.employeeCode}</td></tr>
      <tr><td>Department</td><td>${opts.department}</td></tr>
      <tr><td>Leave Type</td><td>${opts.leaveType} Leave</td></tr>
      <tr><td>From</td><td>${opts.startDate}</td></tr>
      <tr><td>To</td><td>${opts.endDate}</td></tr>
      <tr><td>Reason</td><td>${opts.reason || '—'}</td></tr>
    </table>
    <p>Please log in to <strong>${APP_NAME}</strong> to approve or decline this request.</p>
  `
  await sendEmail(opts.to, subject, layout('New Leave Request', body))
}

/** Sent to employee when their leave is approved */
export async function sendLeaveApprovedToEmployee(opts: {
  to: string
  employeeName: string
  leaveType: string
  startDate: string
  endDate: string
  adminComment?: string | null
}) {
  const subject = `Leave Approved — ${opts.leaveType} Leave`
  const body = `
    <p>Hi <strong>${opts.employeeName}</strong>,</p>
    <p>Great news! Your leave application has been <strong>approved</strong>.</p>
    <table class="detail">
      <tr><td>Leave Type</td><td>${opts.leaveType} Leave</td></tr>
      <tr><td>From</td><td>${opts.startDate}</td></tr>
      <tr><td>To</td><td>${opts.endDate}</td></tr>
      <tr><td>Status</td><td><span class="badge badge-approved">Approved</span></td></tr>
      ${opts.adminComment ? `<tr><td>Admin Note</td><td>${opts.adminComment}</td></tr>` : ''}
    </table>
    <p>Enjoy your time off. If you have any questions, please contact your manager.</p>
  `
  await sendEmail(opts.to, subject, layout('Leave Approved', body))
}

/** Sent to employee when their leave is declined */
export async function sendLeaveDeclinedToEmployee(opts: {
  to: string
  employeeName: string
  leaveType: string
  startDate: string
  endDate: string
  adminComment?: string | null
}) {
  const subject = `Leave Declined — ${opts.leaveType} Leave`
  const body = `
    <p>Hi <strong>${opts.employeeName}</strong>,</p>
    <p>Unfortunately, your leave application has been <strong>declined</strong>.</p>
    <table class="detail">
      <tr><td>Leave Type</td><td>${opts.leaveType} Leave</td></tr>
      <tr><td>From</td><td>${opts.startDate}</td></tr>
      <tr><td>To</td><td>${opts.endDate}</td></tr>
      <tr><td>Status</td><td><span class="badge badge-declined">Declined</span></td></tr>
      ${opts.adminComment ? `<tr><td>Reason</td><td>${opts.adminComment}</td></tr>` : ''}
    </table>
    <p>Please contact your manager if you have questions about this decision.</p>
  `
  await sendEmail(opts.to, subject, layout('Leave Declined', body))
}
