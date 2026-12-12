import { NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getAccessUser } from "@/lib/access";
import { db, ensureLeadManagementTables } from "@/lib/db";
import { auditLogs, employees, leadActivities, leads, user } from "@/lib/db/schema";
import { sendPushToUser } from "@/lib/push";

const statuses = ["new", "contacted", "qualified", "proposal", "won", "lost"] as const;
const priorities = ["low", "medium", "high"] as const;
const activityTypes = ["call", "whatsapp", "email", "note", "follow_up"] as const;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LeadStatus = (typeof statuses)[number];
type LeadPriority = (typeof priorities)[number];
type ActivityType = (typeof activityTypes)[number];

const isStatus = (value: unknown): value is LeadStatus =>
  typeof value === "string" && statuses.includes(value as LeadStatus);
const isPriority = (value: unknown): value is LeadPriority =>
  typeof value === "string" && priorities.includes(value as LeadPriority);
const isActivityType = (value: unknown): value is ActivityType =>
  typeof value === "string" && activityTypes.includes(value as ActivityType);

function text(value: unknown, limit = 500) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function normalizeEmail(value: unknown) {
  return text(value, 254).toLowerCase();
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

async function getScopedLead(id: number, userId: string, isAdmin: boolean) {
  return (
    await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.id, id),
          isAdmin ? undefined : eq(leads.assignedToUserId, userId),
        ),
      )
  )[0];
}

async function isValidAssignee(userId: string) {
  const [employee] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.userId, userId), eq(employees.status, "Active")));
  if (employee) return true;

  const [admin] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.role, "super_admin")));
  return Boolean(admin);
}

function formatFollowUpIST(date: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

async function notifyLeadAssignee(
  userId: string,
  title: string,
  body: string,
) {
  try {
    return await sendPushToUser(userId, {
      title,
      body,
      url: "/?module=leads",
      channelId: "lead-reminders",
    });
  } catch (error) {
    console.error("[leads] push notification failed:", error);
    return 0;
  }
}

async function recordAudit(
  userId: string,
  action: string,
  leadId: number,
  details: string,
) {
  await db.insert(auditLogs).values({
    userId,
    action,
    entityType: "lead",
    entityId: String(leadId),
    details,
  });
}

export async function GET() {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureLeadManagementTables();

  const isAdmin = session.role === "super_admin";
  const rows = await db
    .select()
    .from(leads)
    .where(isAdmin ? undefined : eq(leads.assignedToUserId, session.id))
    .orderBy(desc(leads.updatedAt));
  const ids = rows.map((row) => row.id);
  const [activities, people] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(leadActivities)
          .where(inArray(leadActivities.leadId, ids))
          .orderBy(desc(leadActivities.createdAt))
      : Promise.resolve([]),
    db.select({ id: user.id, name: user.name, email: user.email }).from(user),
  ]);
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const activitiesByLead = new Map<number, typeof activities>();
  for (const activity of activities) {
    const existing = activitiesByLead.get(activity.leadId) ?? [];
    existing.push(activity);
    activitiesByLead.set(activity.leadId, existing);
  }

  return NextResponse.json(
    rows.map((lead) => ({
      ...lead,
      assignedToName: peopleById.get(lead.assignedToUserId)?.name ?? "Unassigned",
      assignedToEmail: peopleById.get(lead.assignedToUserId)?.email ?? "",
      createdByName: peopleById.get(lead.createdByUserId)?.name ?? "",
      activities: (activitiesByLead.get(lead.id) ?? []).map((activity) => ({
        ...activity,
        userName: peopleById.get(activity.userId)?.name ?? "Team member",
      })),
    })),
  );
}

export async function POST(request: Request) {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureLeadManagementTables();
  const body = await request.json().catch(() => ({}));
  const isAdmin = session.role === "super_admin";

  if (body.action === "activity") {
    const leadId = Number(body.leadId);
    if (!Number.isInteger(leadId) || leadId < 1)
      return NextResponse.json({ error: "Choose a valid lead." }, { status: 400 });
    const lead = await getScopedLead(leadId, session.id, isAdmin);
    if (!lead)
      return NextResponse.json({ error: "Lead not found or access denied." }, { status: 404 });
    if (!isActivityType(body.activityType))
      return NextResponse.json({ error: "Choose a valid activity type." }, { status: 400 });
    const outcome = text(body.outcome, 160);
    const note = text(body.note, 2000);
    if (body.activityType === "note" && !outcome && !note)
      return NextResponse.json({ error: "Enter an outcome or note before saving." }, { status: 400 });

    const hasFollowUpField = body.nextFollowUpAt !== undefined;
    const nextFollowUpAt = parseOptionalDate(body.nextFollowUpAt);
    if (hasFollowUpField && nextFollowUpAt === undefined)
      return NextResponse.json({ error: "Choose a valid follow-up date and time." }, { status: 400 });
    if (body.status !== undefined && !isStatus(body.status))
      return NextResponse.json({ error: "Choose a valid lead status." }, { status: 400 });

    const effectiveFollowUp = hasFollowUpField ? (nextFollowUpAt ?? null) : lead.nextFollowUpAt;

    await db.transaction(async (transaction) => {
      await transaction.insert(leadActivities).values({
        leadId,
        userId: session.id,
        activityType: body.activityType,
        outcome,
        note,
        nextFollowUpAt: effectiveFollowUp,
      });
      await transaction
        .update(leads)
        .set({
          ...(body.status ? { status: body.status } : {}),
          ...(hasFollowUpField ? { nextFollowUpAt: effectiveFollowUp } : {}),
          lastContactedAt:
            body.activityType === "call" || body.activityType === "whatsapp" || body.activityType === "email"
              ? new Date()
              : lead.lastContactedAt,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, leadId));
    });
    await recordAudit(session.id, "lead_activity_logged", leadId, `${body.activityType} activity logged.`);
    if (
      hasFollowUpField &&
      effectiveFollowUp &&
      effectiveFollowUp.getTime() !== lead.nextFollowUpAt?.getTime() &&
      lead.assignedToUserId !== session.id
    ) {
      const companyLabel = lead.companyName ? ` (${lead.companyName})` : "";
      await notifyLeadAssignee(
        lead.assignedToUserId,
        "Lead call reminder updated",
        `Call ${lead.contactName}${companyLabel} at ${formatFollowUpIST(effectiveFollowUp)}.`,
      );
    }
    return NextResponse.json({ success: true });
  }

  const contactName = text(body.contactName, 160);
  const phone = text(body.phone, 50);
  const email = normalizeEmail(body.email);
  const hasFollowUpField = body.nextFollowUpAt !== undefined;
  const nextFollowUpAt = parseOptionalDate(body.nextFollowUpAt);
  const requestedAssignee = isAdmin ? text(body.assignedToUserId, 255) : "";
  const assignedToUserId = requestedAssignee || session.id;

  if (!contactName)
    return NextResponse.json({ error: "Contact name is required." }, { status: 400 });
  if (!phone && !email)
    return NextResponse.json({ error: "Enter a phone number or email address." }, { status: 400 });
  if (email && !emailPattern.test(email))
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (hasFollowUpField && nextFollowUpAt === undefined)
    return NextResponse.json({ error: "Choose a valid follow-up date and time." }, { status: 400 });
  if (body.status !== undefined && !isStatus(body.status))
    return NextResponse.json({ error: "Choose a valid lead status." }, { status: 400 });
  if (body.priority !== undefined && !isPriority(body.priority))
    return NextResponse.json({ error: "Choose a valid priority." }, { status: 400 });
  if (!(await isValidAssignee(assignedToUserId)))
    return NextResponse.json({ error: "Assign the lead to an active employee or super admin." }, { status: 400 });

  const [created] = await db
    .insert(leads)
    .values({
      createdByUserId: session.id,
      assignedToUserId,
      contactName,
      companyName: text(body.companyName, 160),
      phone,
      email,
      city: text(body.city, 120),
      source: text(body.source, 80) || "Other",
      status: isStatus(body.status) ? body.status : "new",
      priority: isPriority(body.priority) ? body.priority : "medium",
      notes: text(body.notes, 4000),
      nextFollowUpAt: nextFollowUpAt ?? null,
    })
    .returning();
  await recordAudit(session.id, "lead_created", created.id, `Lead created for ${contactName}.`);
  const companyLabel = created.companyName ? ` (${created.companyName})` : "";
  const followUpLabel = created.nextFollowUpAt ? ` · Call ${formatFollowUpIST(created.nextFollowUpAt)}` : "";
  const notifiedCount =
    assignedToUserId !== session.id
      ? await notifyLeadAssignee(
          assignedToUserId,
          "New lead assigned",
          `${contactName}${companyLabel}${followUpLabel}`,
        )
      : 0;
  return NextResponse.json({ ...created, notified: notifiedCount > 0 }, { status: 201 });
}

export async function PATCH(request: Request) {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureLeadManagementTables();
  const body = await request.json().catch(() => ({}));
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1)
    return NextResponse.json({ error: "Choose a valid lead." }, { status: 400 });
  const isAdmin = session.role === "super_admin";
  const current = await getScopedLead(id, session.id, isAdmin);
  if (!current)
    return NextResponse.json({ error: "Lead not found or access denied." }, { status: 404 });

  const nextContactName = body.contactName !== undefined ? text(body.contactName, 160) : current.contactName;
  const nextPhone = body.phone !== undefined ? text(body.phone, 50) : current.phone;
  const nextEmail = body.email !== undefined ? normalizeEmail(body.email) : current.email;

  if (!nextContactName)
    return NextResponse.json({ error: "Contact name is required." }, { status: 400 });
  if (!nextPhone && !nextEmail)
    return NextResponse.json({ error: "Enter a phone number or email address." }, { status: 400 });
  if (nextEmail && !emailPattern.test(nextEmail))
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (body.status !== undefined && !isStatus(body.status))
    return NextResponse.json({ error: "Choose a valid lead status." }, { status: 400 });
  if (body.priority !== undefined && !isPriority(body.priority))
    return NextResponse.json({ error: "Choose a valid priority." }, { status: 400 });

  const hasFollowUpField = body.nextFollowUpAt !== undefined;
  const nextFollowUpAt = parseOptionalDate(body.nextFollowUpAt);
  if (hasFollowUpField && nextFollowUpAt === undefined)
    return NextResponse.json({ error: "Choose a valid follow-up date and time." }, { status: 400 });

  const requestedAssignee = text(body.assignedToUserId, 255);
  if (requestedAssignee && requestedAssignee !== current.assignedToUserId) {
    if (!isAdmin)
      return NextResponse.json({ error: "Only super admins can reassign leads." }, { status: 403 });
    if (!(await isValidAssignee(requestedAssignee)))
      return NextResponse.json({ error: "Assign the lead to an active employee or super admin." }, { status: 400 });
  }

  const [updated] = await db
    .update(leads)
    .set({
      ...(body.contactName !== undefined ? { contactName: nextContactName } : {}),
      ...(body.companyName !== undefined ? { companyName: text(body.companyName, 160) } : {}),
      ...(body.phone !== undefined ? { phone: nextPhone } : {}),
      ...(body.email !== undefined ? { email: nextEmail } : {}),
      ...(body.city !== undefined ? { city: text(body.city, 120) } : {}),
      ...(body.source !== undefined ? { source: text(body.source, 80) || "Other" } : {}),
      ...(body.notes !== undefined ? { notes: text(body.notes, 4000) } : {}),
      ...(isStatus(body.status) ? { status: body.status } : {}),
      ...(isPriority(body.priority) ? { priority: body.priority } : {}),
      ...(hasFollowUpField ? { nextFollowUpAt: nextFollowUpAt ?? null } : {}),
      ...(requestedAssignee && isAdmin ? { assignedToUserId: requestedAssignee } : {}),
      updatedAt: new Date(),
    })
    .where(eq(leads.id, id))
    .returning();
  await recordAudit(session.id, "lead_updated", id, `Lead updated for ${nextContactName}.`);
  const targetUserId = updated.assignedToUserId;
  const companyLabel = updated.companyName ? ` (${updated.companyName})` : "";
  const followUpLabel = updated.nextFollowUpAt ? ` · Call ${formatFollowUpIST(updated.nextFollowUpAt)}` : "";
  let notifiedCount = 0;
  if (requestedAssignee && requestedAssignee !== current.assignedToUserId && targetUserId !== session.id) {
    notifiedCount = await notifyLeadAssignee(
      targetUserId,
      "Lead assigned to you",
      `${updated.contactName}${companyLabel}${followUpLabel}`,
    );
  } else if (
    hasFollowUpField &&
    updated.nextFollowUpAt &&
    updated.nextFollowUpAt.getTime() !== current.nextFollowUpAt?.getTime() &&
    targetUserId !== session.id
  ) {
    notifiedCount = await notifyLeadAssignee(
      targetUserId,
      "Lead call reminder updated",
      `Call ${updated.contactName}${companyLabel} at ${formatFollowUpIST(updated.nextFollowUpAt)}.`,
    );
  }
  return NextResponse.json({ ...updated, notified: notifiedCount > 0 });
}

export async function DELETE(request: Request) {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin")
    return NextResponse.json({ error: "Only super admins can delete leads." }, { status: 403 });
  await ensureLeadManagementTables();
  const body = await request.json().catch(() => ({}));
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1)
    return NextResponse.json({ error: "Choose a valid lead." }, { status: 400 });
  const [deleted] = await db.delete(leads).where(eq(leads.id, id)).returning();
  if (!deleted)
    return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  await recordAudit(session.id, "lead_deleted", id, `Deleted lead for ${deleted.contactName}.`);
  return NextResponse.json({ success: true });
}
