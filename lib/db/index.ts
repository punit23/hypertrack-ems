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
let leadManagementTablesReady: Promise<void> | null = null;
let companyHolidaysTableReady: Promise<void> | null = null;
let attendanceLocationColumnsReady: Promise<void> | null = null;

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

/** Create the lead and activity stores used by the sales follow-up workspace. */
export function ensureLeadManagementTables() {
  if (!leadManagementTablesReady) {
    leadManagementTablesReady = pool.query(`
      CREATE TABLE IF NOT EXISTS "leads" (
        "id" serial PRIMARY KEY,
        "created_by_user_id" text NOT NULL REFERENCES "user"("id"),
        "assigned_to_user_id" text NOT NULL REFERENCES "user"("id"),
        "contact_name" text NOT NULL,
        "company_name" text NOT NULL DEFAULT '',
        "phone" text NOT NULL DEFAULT '',
        "email" text NOT NULL DEFAULT '',
        "city" text NOT NULL DEFAULT '',
        "source" text NOT NULL DEFAULT 'Other',
        "status" text NOT NULL DEFAULT 'new',
        "priority" text NOT NULL DEFAULT 'medium',
        "notes" text NOT NULL DEFAULT '',
        "next_follow_up_at" timestamp,
        "last_contacted_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "leads_assigned_to_user_idx" ON "leads" ("assigned_to_user_id");
      CREATE INDEX IF NOT EXISTS "leads_status_idx" ON "leads" ("status");
      CREATE INDEX IF NOT EXISTS "leads_next_follow_up_idx" ON "leads" ("next_follow_up_at");
      CREATE TABLE IF NOT EXISTS "lead_activities" (
        "id" serial PRIMARY KEY,
        "lead_id" integer NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE,
        "user_id" text NOT NULL REFERENCES "user"("id"),
        "activity_type" text NOT NULL,
        "outcome" text NOT NULL DEFAULT '',
        "note" text NOT NULL DEFAULT '',
        "next_follow_up_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "lead_activities_lead_idx" ON "lead_activities" ("lead_id");
      CREATE INDEX IF NOT EXISTS "lead_activities_user_idx" ON "lead_activities" ("user_id");
      CREATE INDEX IF NOT EXISTS "lead_activities_created_at_idx" ON "lead_activities" ("created_at");
    `).then(() => undefined).catch((error) => {
      leadManagementTablesReady = null;
      throw error;
    });
  }
  return leadManagementTablesReady;
}

/** Create the custom company holidays table. */
export function ensureCompanyHolidaysTable() {
  if (!companyHolidaysTableReady) {
    companyHolidaysTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS "company_holidays" (
        "id" serial PRIMARY KEY,
        "date" text NOT NULL UNIQUE,
        "name" text NOT NULL,
        "created_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
    `).then(() => undefined).catch((error) => {
      companyHolidaysTableReady = null;
      throw error;
    });
  }
  return companyHolidaysTableReady;
}

/** Ensure check-in and check-out live location columns exist on attendance. */
export function ensureAttendanceLocationColumns() {
  if (!attendanceLocationColumnsReady) {
    attendanceLocationColumnsReady = pool.query(`
      ALTER TABLE "attendance"
      ADD COLUMN IF NOT EXISTS "check_out_latitude" numeric,
      ADD COLUMN IF NOT EXISTS "check_out_longitude" numeric,
      ADD COLUMN IF NOT EXISTS "check_in_accuracy" integer,
      ADD COLUMN IF NOT EXISTS "check_out_accuracy" integer,
      ADD COLUMN IF NOT EXISTS "check_in_address" text,
      ADD COLUMN IF NOT EXISTS "check_out_address" text;
    `).then(() => undefined).catch((error) => {
      attendanceLocationColumnsReady = null;
      throw error;
    });
  }
  return attendanceLocationColumnsReady;
}
