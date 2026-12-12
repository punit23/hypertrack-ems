import { NextResponse } from "next/server";
import { and, eq, inArray, lte } from "drizzle-orm";
import {
  db,
  ensureLeadManagementTables,
  ensurePushNotificationDeliveriesTable,
} from "@/lib/db";
import { leads, pushNotificationDeliveries } from "@/lib/db/schema";
import { sendPushToUser } from "@/lib/push";

export const runtime = "nodejs";

/**
 * Sends one push reminder per saved follow-up time. The delivery key includes
 * that time, so moving a reminder creates a new eligible notification while a
 * scheduled job retry can never duplicate the original one.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await Promise.all([
    ensureLeadManagementTables(),
    ensurePushNotificationDeliveriesTable(),
  ]);
  const now = new Date();
  const dueLeads = await db
    .select({
      id: leads.id,
      contactName: leads.contactName,
      companyName: leads.companyName,
      assignedToUserId: leads.assignedToUserId,
      nextFollowUpAt: leads.nextFollowUpAt,
    })
    .from(leads)
    .where(
      and(
        lte(leads.nextFollowUpAt, now),
        inArray(leads.status, ["new", "contacted", "qualified", "proposal"]),
      ),
    );

  let sent = 0;
  for (const lead of dueLeads) {
    if (!lead.nextFollowUpAt) continue;
    const eventKey = `lead-follow-up:${lead.id}:${lead.nextFollowUpAt.toISOString()}`;
    const existing = await db
      .select({ id: pushNotificationDeliveries.id })
      .from(pushNotificationDeliveries)
      .where(eq(pushNotificationDeliveries.eventKey, eventKey));
    if (existing.length) continue;

    const count = await sendPushToUser(lead.assignedToUserId, {
      title: "Lead follow-up due",
      body: `Call ${lead.contactName}${lead.companyName ? ` at ${lead.companyName}` : ""}.`,
      url: "/?module=leads",
      channelId: "lead-reminders",
    });
    if (!count) continue;
    const saved = await db
      .insert(pushNotificationDeliveries)
      .values({ userId: lead.assignedToUserId, eventKey })
      .onConflictDoNothing()
      .returning({ id: pushNotificationDeliveries.id });
    if (saved.length) sent += count;
  }

  return NextResponse.json({ checked: dueLeads.length, sent });
}
