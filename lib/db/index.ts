import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getBootstrapSuperAdminEmails } from "../super-admin";
import * as schema from "./schema";

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const db = drizzle(pool, { schema });

let scheduleColumnsReady: Promise<void> | null = null;
let leaveRequestsTableReady: Promise<void> | null = null;
let accessColumnsReady: Promise<void> | null = null;
let pushSubscriptionsTableReady: Promise<void> | null = null;
let pushNotificationDeliveriesTableReady: Promise<void> | null = null;

/** Ensure per-employee working-time columns exist before querying employees. */
export function ensureScheduleColumns() {
  if (!scheduleColumnsReady) {
    scheduleColumnsReady = pool
      .query(
        `
        ALTER TABLE "employees"
        ADD COLUMN IF NOT EXISTS "work_start_time" text NOT NULL DEFAULT '10:00',
        ADD COLUMN IF NOT EXISTS "work_end_time" text NOT NULL DEFAULT '19:00';
      `,
      )
      .then(() => undefined)
      .catch((error) => {
        scheduleColumnsReady = null;
        throw error;
      });
  }
  return scheduleColumnsReady;
}

/** Create the leave-request store for installations that predate leave management. */
export function ensureLeaveRequestsTable() {
  if (!leaveRequestsTableReady) {
    leaveRequestsTableReady = pool
      .query(
        `
        CREATE TABLE IF NOT EXISTS "leave_requests" (
          "id" serial PRIMARY KEY,
          "user_id" text NOT NULL,
          "employee_id" integer NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
          "start_date" text NOT NULL,
          "end_date" text NOT NULL,
          "leave_type" text NOT NULL,
          "reason" text NOT NULL DEFAULT '',
          "status" text NOT NULL DEFAULT 'pending',
          "admin_comment" text,
          "reviewed_by_user_id" text,
          "reviewed_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS "leave_requests_user_idx" ON "leave_requests" ("user_id");
        CREATE INDEX IF NOT EXISTS "leave_requests_employee_idx" ON "leave_requests" ("employee_id");
        CREATE INDEX IF NOT EXISTS "leave_requests_status_idx" ON "leave_requests" ("status");
      `,
      )
      .then(() => undefined)
      .catch((error) => {
        leaveRequestsTableReady = null;
        throw error;
      });
  }
  return leaveRequestsTableReady;
}

/** Ensure server-owned authorization roles are available on existing databases. */
export function ensureAccessColumns() {
  if (!accessColumnsReady) {
    const bootstrapEmails = getBootstrapSuperAdminEmails();
    accessColumnsReady = pool
      .query('ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "role" text NOT NULL DEFAULT \'employee\'')
      .then(async () => {
        if (bootstrapEmails.length) {
          await pool.query(
            'UPDATE "user" SET "role" = \'super_admin\' WHERE lower("email") = ANY($1::text[])',
            [bootstrapEmails],
          );
        }
      })
      .then(() => undefined)
      .catch((error) => {
        accessColumnsReady = null;
        throw error;
      });
  }
  return accessColumnsReady;
}

/** Create the FCM device-token store for web and native push delivery. */
export function ensurePushSubscriptionsTable() {
  if (!pushSubscriptionsTableReady) {
    pushSubscriptionsTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS "push_subscriptions" (
        "id" serial PRIMARY KEY,
        "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "token" text NOT NULL UNIQUE,
        "platform" text NOT NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");
    `).then(() => undefined).catch((error) => {
      pushSubscriptionsTableReady = null;
      throw error;
    });
  }
  return pushSubscriptionsTableReady;
}

/** Store sent reminder keys so scheduled checks do not notify an employee twice. */
export function ensurePushNotificationDeliveriesTable() {
  if (!pushNotificationDeliveriesTableReady) {
    pushNotificationDeliveriesTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS "push_notification_deliveries" (
        "id" serial PRIMARY KEY,
        "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "event_key" text NOT NULL UNIQUE,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "push_notification_deliveries_user_idx" ON "push_notification_deliveries" ("user_id");
    `).then(() => undefined).catch((error) => {
      pushNotificationDeliveriesTableReady = null;
      throw error;
    });
  }
  return pushNotificationDeliveriesTableReady;
}
