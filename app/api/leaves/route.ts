import { NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { getAccessUser } from "@/lib/access";
import { db, ensureLeaveRequestsTable } from "@/lib/db";
import { employees, leaveRequests, user } from "@/lib/db/schema";
import {
  sendLeaveAppliedToAdmin,
  sendLeaveAppliedToEmployee,
  sendLeaveApprovedToEmployee,
  sendLeaveDeclinedToEmployee,
} from "@/lib/email";
import { sendPushToUser } from "@/lib/push";

const validDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(new Date(`${value}T00:00:00`).getTime());

export async function GET() {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureLeaveRequestsTable();

  const admin = session.role === "super_admin";
  const rows = await db
    .select({
      id: leaveRequests.id,
      userId: leaveRequests.userId,
      employeeId: leaveRequests.employeeId,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      leaveType: leaveRequests.leaveType,
      reason: leaveRequests.reason,
      status: leaveRequests.status,
      adminComment: leaveRequests.adminComment,
      reviewedAt: leaveRequests.reviewedAt,
      createdAt: leaveRequests.createdAt,
      employeeName: user.name,
      employeeEmail: user.email,
      employeeCode: employees.employeeCode,
      department: employees.department,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
    .innerJoin(user, eq(leaveRequests.userId, user.id))
    .where(admin ? undefined : eq(leaveRequests.userId, session.id))
    .orderBy(desc(leaveRequests.createdAt));
  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role === "super_admin")
    return NextResponse.json(
      { error: "Super admins cannot submit employee leave requests." },
      { status: 403 },
    );
  await ensureLeaveRequestsTable();
  const body = await request.json().catch(() => ({}));
  const { startDate, endDate, leaveType } = body;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate)
    return NextResponse.json(
      { error: "Choose a valid leave date range." },
      { status: 400 },
    );
  if (
    typeof leaveType !== "string" ||
    !["Annual", "Sick", "Casual", "Unpaid", "Other"].includes(leaveType)
  )
    return NextResponse.json(
      { error: "Choose a valid leave type." },
      { status: 400 },
    );
  if (reason.length > 1000)
    return NextResponse.json(
      { error: "Reason must be 1,000 characters or fewer." },
      { status: 400 },
    );

  const employee = (
    await db
      .select()
      .from(employees)
      .where(eq(employees.userId, session.id))
  )[0];
  if (!employee)
    return NextResponse.json(
      { error: "Your employee profile was not found." },
      { status: 404 },
    );
  if (employee.status !== "Active")
    return NextResponse.json(
      { error: "Inactive employees cannot apply for leave." },
      { status: 403 },
    );
  const [created] = await db
    .insert(leaveRequests)
    .values({
      userId: session.id,
      employeeId: employee.id,
      startDate,
      endDate,
      leaveType,
      reason,
    })
    .returning();

  const admins = await db
    .select({ email: user.email, role: user.role })
    .from(user)
    .orderBy(asc(user.email));
  await Promise.all([
    sendLeaveAppliedToEmployee({
      to: session.email,
      employeeName: session.name,
      leaveType,
      startDate,
      endDate,
      reason,
    }),
    ...admins
      .filter(({ role }) => role === "super_admin")
      .map(({ email }) =>
        sendLeaveAppliedToAdmin({
          to: email,
          employeeName: session.name,
          employeeCode: employee.employeeCode,
          department: employee.department,
          leaveType,
          startDate,
          endDate,
          reason,
        }),
      ),
  ]);
  return NextResponse.json(created, { status: 201 });
}

export async function PATCH(request: Request) {
  const session = await getAccessUser();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await ensureLeaveRequestsTable();
  const body = await request.json().catch(() => ({}));
  const id = Number(body.id);
  const status = body.status;
  const adminComment =
    typeof body.adminComment === "string" ? body.adminComment.trim() : "";
  if (!Number.isInteger(id) || !["approved", "declined"].includes(status))
    return NextResponse.json(
      { error: "Choose a leave request and a valid decision." },
      { status: 400 },
    );
  if (adminComment.length > 1000)
    return NextResponse.json(
      { error: "Comment must be 1,000 characters or fewer." },
      { status: 400 },
    );
  const row = (
    await db
      .select({
        request: leaveRequests,
        employeeName: user.name,
        employeeEmail: user.email,
      })
      .from(leaveRequests)
      .innerJoin(user, eq(leaveRequests.userId, user.id))
      .where(eq(leaveRequests.id, id))
  )[0];
  if (!row)
    return NextResponse.json(
      { error: "Leave request not found." },
      { status: 404 },
    );
  if (row.request.status !== "pending")
    return NextResponse.json(
      { error: "This leave request has already been reviewed." },
      { status: 409 },
    );
  const [updated] = await db
    .update(leaveRequests)
    .set({
      status,
      adminComment: adminComment || null,
      reviewedByUserId: session.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, "pending")))
    .returning();
  if (!updated)
    return NextResponse.json(
      { error: "This leave request has already been reviewed." },
      { status: 409 },
    );
  const options = {
    to: row.employeeEmail,
    employeeName: row.employeeName,
    leaveType: row.request.leaveType,
    startDate: row.request.startDate,
    endDate: row.request.endDate,
    adminComment: adminComment || null,
  };
  if (status === "approved") {
    await sendLeaveApprovedToEmployee(options);
    await sendPushToUser(row.request.userId, {
      title: "Leave approved",
      body: `Your ${row.request.leaveType} leave request (${row.request.startDate} to ${row.request.endDate}) was approved.`,
      url: "/?module=leave",
    });
  } else {
    await sendLeaveDeclinedToEmployee(options);
    await sendPushToUser(row.request.userId, {
      title: "Leave declined",
      body: `Your ${row.request.leaveType} leave request (${row.request.startDate} to ${row.request.endDate}) was declined.`,
      url: "/?module=leave",
    });
  }
  return NextResponse.json(updated);
}
