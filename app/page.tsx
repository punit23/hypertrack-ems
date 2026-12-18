"use client";

import { useEffect, useMemo, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import {
  Activity,
  BarChart3,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CalendarOff,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import { changePassword, signOut, updateUser } from "@/lib/auth-client";
import { AdminAttendanceCalendar } from "@/components/admin-attendance-calendar";
import { AdminAttendanceTable } from "@/components/admin-attendance-table";
import { EmployeeManagement } from "@/components/employee-management";
import { EmployeePayroll } from "@/components/employee-payroll";
import { PayrollManagement } from "@/components/payroll-management";
import {
  EmployeeAttendancePanel,
  EmployeeDashboard,
  type AttendanceAlertPopup,
  type EmployeeAttendanceRecord,
} from "@/components/employee-attendance-panel";
import { HolidayManagement } from "@/components/holiday-management";
import { formatDateKey, getDayOffLabel } from "@/lib/holidays";
import {
  getAttendanceNotificationPermission,
  requestAttendanceNotificationPermission,
  syncAttendanceReminders,
  type ReminderStatus,
} from "@/lib/attendance-notifications";
import { syncLeadReminders } from "@/lib/lead-notifications";
import { syncPushRegistrationIfPermitted } from "@/lib/push-client";
import {
  DEFAULT_WORK_END_TIME,
  DEFAULT_WORK_START_TIME,
} from "@/lib/work-schedule";
import {
  LeaveManagement,
  type LeaveRequest,
} from "@/components/leave-management";
import { LeadManagement } from "@/components/lead-management";

type Employee = {
  id: number;
  userId: string;
  employeeCode: string;
  department: string;
  office: string;
  status: string;
  monthlySalary: string;
  workStartTime?: string;
  workEndTime?: string;
  name?: string | null;
  email?: string | null;
};
type Office = {
  id: number;
  userId: string;
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  status: string;
};
type Attendance = {
  id: number;
  employeeId: number;
  checkInAt: string;
  checkOutAt: string | null;
  pausedAt: string | null;
  totalPausedSeconds: number;
  latitude: string | null;
  longitude: string | null;
  checkOutLatitude?: string | null;
  checkOutLongitude?: string | null;
  checkInAccuracy?: number | null;
  checkOutAccuracy?: number | null;
  checkInAddress?: string | null;
  checkOutAddress?: string | null;
  verificationStatus: string;
  status: string;
};
type PayrollRecord = {
  id: number;
  employeeId: number;
  userId: string;
  payrollMonth: string;
  employeeName: string;
  employeeCode: string;
  department: string;
  currency: string;
  monthlySalary: string;
  workingDays: number;
  attendedDays: number;
  unpaidDays: number;
  earnedSalary: string;
  attendanceDeduction: string;
  netSalary: string;
  status: "pending" | "paid";
  creditedAt: string | null;
};
type Data = {
  user: { id?: string; name: string; email: string; image?: string | null; role?: "employee" | "super_admin" };
  employees: Employee[];
  attendance: Attendance[];
  payroll?: PayrollRecord[];
  offices?: Office[];
  customHolidays?: Record<string, string>;
};
type Module =
  | "dashboard"
  | "attendance"
  | "leave"
  | "holidays"
  | "leads"
  | "employees"
  | "payroll"
  | "offices"
  | "reports"
  | "audit"
  | "settings";

const modules: { id: Module; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "attendance", label: "Attendance", icon: Clock3 },
  { id: "leave", label: "Leave", icon: CalendarDays },
  { id: "holidays", label: "Holidays", icon: CalendarOff },
  { id: "leads", label: "Leads", icon: BriefcaseBusiness },
  { id: "employees", label: "Employees", icon: Users },
  { id: "payroll", label: "Payroll", icon: WalletCards },
  { id: "offices", label: "Offices & Geofences", icon: Building2 },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "audit", label: "Audit logs", icon: ShieldCheck },
  { id: "settings", label: "Settings", icon: Settings },
];

const time = (value: string | null) =>
  value
    ? new Date(value).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
const today = (value: string) =>
  new Date(value).toDateString() === new Date().toDateString();
const durationMinutes = (
  start: string,
  end?: string | null,
  pausedSeconds = 0,
  pausedAt?: string | null,
) => {
  const livePaused = pausedAt
    ? Math.max(
        0,
        Math.floor((Date.now() - new Date(pausedAt).getTime()) / 1000),
      )
    : 0;
  return Math.max(
    0,
    Math.floor(
      ((end ? new Date(end) : new Date()).getTime() -
        new Date(start).getTime()) /
        60000 -
        (pausedSeconds + livePaused) / 60,
    ),
  );
};
const duration = (
  start: string,
  end?: string | null,
  pausedSeconds = 0,
  pausedAt?: string | null,
) => {
  const minutes = durationMinutes(start, end, pausedSeconds, pausedAt);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
const formatCoords = (latitude?: string | null, longitude?: string | null) =>
  latitude && longitude
    ? `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`
    : "Location unavailable";
const recordAudit = (
  action: string,
  entityType: string,
  entityId?: string | number,
  details?: string,
) =>
  fetch("/api/audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, entityType, entityId, details }),
  }).catch(() => undefined);

async function getAttendancePosition() {
  if (Capacitor.isNativePlatform()) {
    let permission = await Geolocation.checkPermissions();
    if (permission.location !== "granted")
      permission = await Geolocation.requestPermissions({
        permissions: ["location"],
      });
    if (permission.location !== "granted")
      throw new Error("Location permission was not granted");
  }
  return Geolocation.getCurrentPosition({
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 0,
  });
}

function locationPermissionNotice(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("denied") || message.includes("permission"))
    return "Location permission is required to check in and out. Allow FrontCrewEMS or your browser to use precise location. If access was blocked, enable it in your device or browser settings and try again.";
  if (message.includes("unavailable") || message.includes("disabled"))
    return "Your device location is turned off or unavailable. Turn on Location Services and try again.";
  return "We could not get your current location. Turn on Location Services, allow precise location for FrontCrewEMS or your browser, and try again.";
}

export default function Page() {
  const [data, setData] = useState<Data | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [module, setModule] = useState<Module>("attendance");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [offices, setOffices] = useState<Office[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [customHolidays, setCustomHolidays] = useState<Record<string, string>>({});
  const [attendanceAlert, setAttendanceAlert] =
    useState<AttendanceAlertPopup | null>(null);
  const [reminderStatus, setReminderStatus] = useState<
    ReminderStatus | undefined
  >(undefined);
  const isAdmin = data?.user.role === "super_admin";

  async function load() {
    try {
      const [response, payrollResponse, leaveResponse] = await Promise.all([
        fetch("/api/attendance", { cache: "no-store" }),
        fetch("/api/payroll", { cache: "no-store" }),
        fetch("/api/leaves", { cache: "no-store" }),
      ]);
      if (
        response.status === 401 ||
        payrollResponse.status === 401 ||
        leaveResponse.status === 401
      ) {
        window.location.href = "/sign-in";
        return;
      }
      const next = await response.json().catch(() => null);
      if (!response.ok || !next || typeof next !== "object") return;
      const payroll = payrollResponse.ok
        ? await payrollResponse.json().catch(() => [])
        : [];
      const leaves = leaveResponse.ok
        ? await leaveResponse.json().catch(() => [])
        : [];
      const combined = {
        ...next,
        payroll: Array.isArray(payroll) ? payroll : [],
      };
      setData(combined);
      setCustomHolidays(
        next.customHolidays && typeof next.customHolidays === "object"
          ? (next.customHolidays as Record<string, string>)
          : {},
      );
      setLeaveRequests(Array.isArray(leaves) ? leaves : []);
      if (!employees.length) setEmployees(combined.employees ?? []);
    } catch {
      return;
    }
  }
  useEffect(() => {
    load();
    if (new URLSearchParams(window.location.search).get("module") === "leads")
      setModule("leads");
    const onNavigate = (event: Event) => {
      const target = (event as CustomEvent<{ module?: string }>).detail?.module;
      if (target && modules.some((item) => item.id === target)) {
        setModule(target as Module);
      }
    };
    window.addEventListener("frontcrew:navigate", onNavigate);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.removeEventListener("frontcrew:navigate", onNavigate);
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (isAdmin) {
      fetch("/api/employees", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : []))
        .then(setEmployees);
      fetch("/api/offices", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : []))
        .then(setOffices);
    }
  }, [isAdmin]);

  const employeeProfile = data?.employees[0];
  const currentShift = data?.attendance.find((item) => today(item.checkInAt));
  const employeeWorkStart =
    employeeProfile?.workStartTime ?? DEFAULT_WORK_START_TIME;
  const employeeWorkEnd = employeeProfile?.workEndTime ?? DEFAULT_WORK_END_TIME;
  const hasCheckedInToday = Boolean(currentShift);
  const hasCheckedOutToday = Boolean(currentShift?.checkOutAt);
  const todayOffLabel = getDayOffLabel(formatDateKey(new Date()), customHolidays);

  useEffect(() => {
    if (!data) return;
    void syncPushRegistrationIfPermitted();

    let activeEffect = true;
    const syncLeadAlerts = async () => {
      try {
        const perm = await getAttendanceNotificationPermission();
        if (perm !== "granted") return;
        const response = await fetch("/api/leads", { cache: "no-store" });
        if (!response.ok || !activeEffect) return;
        const leadRows = await response.json().catch(() => []);
        if (Array.isArray(leadRows) && activeEffect) {
          const ownLeads = isAdmin && data.user.id
            ? leadRows.filter((lead) => lead.assignedToUserId === data.user.id)
            : leadRows;
          await syncLeadReminders(ownLeads);
        }
      } catch {
        // Ignore transient network failures during background reminder sync.
      }
    };

    void syncLeadAlerts();
    const leadTimer = window.setInterval(syncLeadAlerts, 60_000);
    return () => {
      activeEffect = false;
      window.clearInterval(leadTimer);
    };
  }, [data]);

  useEffect(() => {
    if (!data || isAdmin || !employeeProfile) return;
    if (todayOffLabel) {
      setReminderStatus(undefined);
      return;
    }
    let activeEffect = true;
    const runSync = () => {
      syncAttendanceReminders({
        workStartTime: employeeWorkStart,
        workEndTime: employeeWorkEnd,
        hasCheckedInToday,
        hasCheckedOutToday,
      }).then((status) => {
        if (activeEffect) setReminderStatus(status);
      });
    };
    runSync();
    const reminderTimer = window.setInterval(runSync, 60_000);
    return () => {
      activeEffect = false;
      window.clearInterval(reminderTimer);
    };
  }, [
    data,
    isAdmin,
    employeeProfile,
    employeeWorkStart,
    employeeWorkEnd,
    hasCheckedInToday,
    hasCheckedOutToday,
    todayOffLabel,
  ]);

  async function enableReminders() {
    await requestAttendanceNotificationPermission();
    const status = await syncAttendanceReminders({
      workStartTime: employeeWorkStart,
      workEndTime: employeeWorkEnd,
      hasCheckedInToday,
      hasCheckedOutToday,
    });
    setReminderStatus(status);
    setNotice(
      status.permission === "granted"
        ? "Shift check-in and check-out reminders are now enabled."
        : status.permission === "denied"
          ? "Notification permission was blocked. Enable notifications in your browser or device settings."
          : "Notification permission was not granted.",
    );
  }

  async function mark(action: "checkin" | "checkout" | "pause" | "resume") {
    const employee = data?.employees[0];
    if (!employee) return;
    if (action === "checkin" || action === "checkout") {
      const dayOff = getDayOffLabel(formatDateKey(new Date()), customHolidays);
      if (dayOff) {
        const message = `Office is closed today (${dayOff}). Check-in and check-out are disabled on Sundays and holidays.`;
        setNotice(message);
        setAttendanceAlert({
          kind: "holiday",
          title: `Office closed · ${dayOff}`,
          message,
        });
        return;
      }
    }
    setBusy(true);
    let position: Awaited<ReturnType<typeof getAttendancePosition>> | null =
      null;
    if (action === "checkin" || action === "checkout") {
      try {
        position = await getAttendancePosition();
      } catch (error) {
        const message = locationPermissionNotice(error);
        setNotice(message);
        setAttendanceAlert({
          kind: "location",
          title: "Enable Location to Continue",
          message,
          action,
        });
        setBusy(false);
        return;
      }
    }
    const response = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        employeeId: employee.id,
        latitude: position?.coords.latitude,
        longitude: position?.coords.longitude,
        accuracy: position?.coords.accuracy,
      }),
    });
    const result = await response.json().catch(() => ({}));
    const errorMessage =
      typeof result.error === "string"
        ? result.error
        : "Unable to update attendance.";
    setNotice(
      response.ok
        ? action === "checkin"
          ? "Attendance marked successfully with verified location."
          : action === "checkout"
            ? "Checked out successfully with verified location."
            : "Attendance updated."
        : errorMessage,
    );
    if (!response.ok && (action === "checkin" || action === "checkout")) {
      if (/outside|geofence/i.test(errorMessage)) {
        setAttendanceAlert({
          kind: "geofence",
          title: "Outside Office Geofence",
          message: errorMessage,
          action,
        });
      } else if (/location/i.test(errorMessage)) {
        setAttendanceAlert({
          kind: "location",
          title: "Enable Location to Continue",
          message: errorMessage,
          action,
        });
      } else if (/holiday|sunday|closed/i.test(errorMessage)) {
        setAttendanceAlert({
          kind: "holiday",
          title: "Office Closed Today",
          message: errorMessage,
        });
      }
    }
    if (response.ok)
      recordAudit(
        `attendance_${action}`,
        "attendance",
        employee.id,
        action === "checkin" || action === "checkout"
          ? `Location verified at ${action === "checkin" ? "check-in" : "check-out"}.`
          : "Attendance status updated.",
      );
    await load();
    setNow(Date.now());
    setBusy(false);
  }
  async function adminMark(
    employeeId: number,
    action: "checkin" | "checkout",
    date?: string,
    time?: string,
  ) {
    setBusy(true);
    const selectedAt = date && time ? new Date(`${date}T${time}:00`) : null;
    const response = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        employeeId,
        date,
        time,
        timestamp:
          selectedAt && !Number.isNaN(selectedAt.getTime())
            ? selectedAt.toISOString()
            : undefined,
        timezoneOffsetMinutes:
          selectedAt && !Number.isNaN(selectedAt.getTime())
            ? selectedAt.getTimezoneOffset()
            : new Date().getTimezoneOffset(),
        currentTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
      }),
    });
    const result = await response.json().catch(() => ({}));
    setNotice(
      response.ok
        ? `${action === "checkin" ? "Check-in" : "Check-out"} recorded for employee.`
        : (result.error ?? "Unable to update attendance."),
    );
    if (response.ok)
      recordAudit(
        `admin_attendance_${action}`,
        "attendance",
        employeeId,
        `Super admin recorded ${action} at ${time ?? "09:00"} on ${date ?? "today"} on behalf of employee.`,
      );
    await load();
    setBusy(false);
    return response.ok;
  }
  async function adminSaveShift(payload: {
    employeeId: number;
    date: string;
    checkInTime: string;
    checkOutTime?: string | null;
  }) {
    setBusy(true);
    try {
      const checkInAt = new Date(`${payload.date}T${payload.checkInTime}:00`);
      const checkOutAt = payload.checkOutTime
        ? new Date(`${payload.date}T${payload.checkOutTime}:00`)
        : null;
      const response = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_mark",
          employeeId: payload.employeeId,
          date: payload.date,
          checkInTime: payload.checkInTime,
          checkOutTime: payload.checkOutTime ?? null,
          checkInTimestamp: !Number.isNaN(checkInAt.getTime())
            ? checkInAt.toISOString()
            : undefined,
          checkOutTimestamp:
            checkOutAt && !Number.isNaN(checkOutAt.getTime())
              ? checkOutAt.toISOString()
              : undefined,
          timezoneOffsetMinutes: !Number.isNaN(checkInAt.getTime())
            ? checkInAt.getTimezoneOffset()
            : new Date().getTimezoneOffset(),
          currentTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result.error ?? "Unable to update attendance.";
        setNotice(message);
        return { ok: false, error: message };
      }
      setNotice(
        `Attendance saved for ${payload.date} (${payload.checkInTime}${payload.checkOutTime ? ` – ${payload.checkOutTime}` : " · open shift"}).`,
      );
      recordAudit(
        "admin_attendance_mark",
        "attendance",
        payload.employeeId,
        `Super admin marked shift on ${payload.date} (${payload.checkInTime}${payload.checkOutTime ? ` - ${payload.checkOutTime}` : " open"}) on behalf of employee.`,
      );
      await load();
      return { ok: true };
    } catch {
      const message = "Unable to update attendance. Check your connection and try again.";
      setNotice(message);
      return { ok: false, error: message };
    } finally {
      setBusy(false);
    }
  }
  async function saveEmployee(
    payload: Record<string, unknown>,
    method = "POST",
  ) {
    const response = await fetch("/api/employees", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      setNotice(result.error ?? "Unable to update employee.");
      return false;
    }
    recordAudit(
      method === "POST" ? "employee_created" : "employee_updated",
      "employee",
      (result?.id as string | number | undefined) ??
        (payload.id as string | number | undefined),
      method === "POST"
        ? "Employee account created."
        : "Employee account updated.",
    );
    setNotice(
      method === "POST"
        ? "Employee account created. They can now sign in with email and password."
        : "Employee account updated.",
    );
    await load();
    if (isAdmin) {
      const refreshed = await fetch("/api/employees", { cache: "no-store" });
      if (refreshed.ok) setEmployees(await refreshed.json());
    }
    return true;
  }
  async function toggleEmployee(employee: Employee) {
    return saveEmployee(
      {
        id: employee.id,
        status: employee.status === "Active" ? "Inactive" : "Active",
      },
      "PATCH",
    );
  }
  async function applyLeave(payload: {
    startDate: string;
    endDate: string;
    leaveType: string;
    reason: string;
  }) {
    setBusy(true);
    try {
      const response = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      setNotice(
        response.ok
          ? "Leave application submitted. Confirmation emails have been sent."
          : (result.error ?? "Unable to submit leave application."),
      );
      if (response.ok) {
        recordAudit(
          "leave_applied",
          "leave_request",
          result.id,
          "Leave application submitted.",
        );
        await load();
      }
      return response.ok;
    } finally {
      setBusy(false);
    }
  }
  async function reviewLeave(
    id: number,
    status: "approved" | "declined",
    adminComment: string,
  ) {
    setBusy(true);
    try {
      const response = await fetch("/api/leaves", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status, adminComment }),
      });
      const result = await response.json().catch(() => ({}));
      setNotice(
        response.ok
          ? `Leave request ${status}. The employee has been notified by email.`
          : (result.error ?? "Unable to review leave request."),
      );
      if (response.ok) {
        recordAudit(
          `leave_${status}`,
          "leave_request",
          id,
          `Leave request ${status}.`,
        );
        await load();
      }
    } finally {
      setBusy(false);
    }
  }
  async function deleteEmployee(employee: Employee) {
    if (
      !window.confirm(
        `Delete ${employee.name ?? employee.employeeCode}? This also removes their attendance records.`,
      )
    )
      return;
    const response = await fetch("/api/employees", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: employee.id }),
    });
    const result = await response.json().catch(() => ({}));
    setNotice(
      response.ok
        ? "Employee account deleted."
        : (result.error ?? "Unable to delete employee."),
    );
    if (response.ok)
      setEmployees((items) => items.filter((item) => item.id !== employee.id));
  }
  async function saveProfile(
    payload: {
      name?: string;
      image?: string;
      email?: string;
      emailCurrentPassword?: string;
    },
    password?: { currentPassword: string; newPassword: string },
  ) {
    const requestedImage = payload.image?.trim() ?? "";
    const isDataImage =
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(
        requestedImage,
      );
    if (requestedImage && !isDataImage) {
      try {
        const imageUrl = new URL(requestedImage);
        if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:")
          throw new Error("Unsupported image URL protocol");
      } catch {
        setNotice("Upload a valid PNG, JPG, WebP, or GIF image.");
        return false;
      }
    }
    if (isDataImage && requestedImage.length > 750_000) {
      setNotice("Profile image is too large. Choose a smaller photo.");
      return false;
    }
    setBusy(true);
    try {
      const { email, emailCurrentPassword, ...profile } = payload;
      const hasProfileUpdate =
        profile.name !== undefined || profile.image !== undefined;
      if (hasProfileUpdate) {
        const result = await updateUser(profile);
        if (result.error) {
          setNotice(result.error.message ?? "Unable to update profile.");
          return false;
        }
      }
      let emailChanged = false;
      if (email !== undefined) {
        const response = await fetch("/api/profile/email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            currentPassword: emailCurrentPassword,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          setNotice(result.error ?? "Unable to update email address.");
          return false;
        }
        emailChanged = result.changed === true;
      }
      const hasPasswordUpdate = Boolean(
        password?.currentPassword && password.newPassword,
      );
      if (hasPasswordUpdate && password) {
        const result = await changePassword({
          currentPassword: password.currentPassword,
          newPassword: password.newPassword,
          revokeOtherSessions: false,
        });
        if (result.error) {
          setNotice(result.error.message ?? "Unable to change password.");
          return false;
        }
      }
      setNotice(
        emailChanged
          ? "Profile updated. Your new email is active, but was not verified because email delivery is not configured."
          : hasPasswordUpdate && !hasProfileUpdate && email === undefined
            ? "Password updated successfully."
            : "Profile updated successfully.",
      );
      recordAudit(
        hasPasswordUpdate ? "password_changed" : "profile_updated",
        "user",
        undefined,
        hasPasswordUpdate ? "Password changed." : "Profile details updated.",
      );
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f9fc] p-6 text-sm text-slate-500">
        <div
          role="status"
          className="flex flex-col items-center gap-4 text-center"
        >
          <div className="size-9 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600" />
          <span>Loading your workspace…</span>
        </div>
      </main>
    );
  const records = data.attendance;
  const todayRecords = records.filter((item) => today(item.checkInAt));
  const current = records.find((item) => today(item.checkInAt));
  const active = employees.filter((item) => item.status === "Active").length;
  const selected = modules.find((item) => item.id === module)!;
  const activeLabel =
    !isAdmin && module === "payroll" ? "Salary slips" : selected.label;
  const names = new Map(
    employees.map((item) => [item.id, item.name ?? item.employeeCode]),
  );

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#f7f9fc] text-[#15294b]">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[234px] flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-slate-100 px-5">
          <img
            src="/frontcrewtrack-mark.png"
            alt="FrontCrewTrack"
            className="size-10 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-xs"
          />
          <div>
            <p className="text-lg font-bold leading-tight">FrontCrewTrack</p>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Workspace intelligence
            </p>
          </div>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-7">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Workspace
          </p>
          {(isAdmin
            ? modules.slice(0, 8)
            : modules.filter(({ id }) =>
                ["dashboard", "attendance", "leave", "holidays", "leads", "payroll"].includes(id),
              )
          ).map(({ id, label, icon: Icon }) => (
            <NavButton
              key={id}
              active={module === id}
              onClick={() => setModule(id)}
            >
              <Icon />
              {!isAdmin && id === "payroll" ? "Salary slips" : label}
              {id === "attendance" && (
                <span className="ml-auto rounded-full bg-blue-100 px-2 py-0.5 text-[10px] text-blue-700">
                  Live
                </span>
              )}
            </NavButton>
          ))}
          {isAdmin && (
            <>
              <div className="my-5 border-t border-slate-100" />
              <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                Manage
              </p>
              {modules.slice(8).map(({ id, label, icon: Icon }) => (
                <NavButton
                  key={id}
                  active={module === id}
                  onClick={() => setModule(id)}
                >
                  <Icon />
                  {label}
                </NavButton>
              ))}
            </>
          )}
        </nav>
        <div className="m-3 mt-0 shrink-0 rounded-2xl bg-slate-50 p-4">
          <p className="truncate text-sm font-bold">{data.user.name}</p>
          <p className="truncate text-xs text-slate-400">
            {isAdmin ? "Super Admin" : "Employee"}
          </p>
          <button
            onClick={() =>
              signOut().then(() => (window.location.href = "/sign-in"))
            }
            className="mt-4 flex items-center gap-2 text-xs font-bold text-slate-500"
          >
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      </aside>
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            aria-label="Close navigation menu"
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            id="mobile-navigation"
            aria-label="Mobile navigation drawer"
            className="absolute inset-y-0 left-0 flex w-[min(86vw,320px)] flex-col border-r border-slate-200 bg-white pt-[env(safe-area-inset-top)] shadow-2xl"
          >
            <div className="flex h-[76px] items-center justify-between border-b border-slate-100 px-5">
              <div className="flex items-center gap-3">
                <img
                  src="/frontcrewtrack-mark.png"
                  alt="FrontCrewTrack"
                  className="size-10 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-xs"
                />
                <div>
                  <p className="text-lg font-bold leading-tight">FrontCrewTrack</p>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Workspace intelligence
                  </p>
                </div>
              </div>
              <button
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="grid size-10 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <nav
              aria-label="Workspace"
              className="flex flex-col gap-1 overflow-y-auto px-3 py-6"
            >
              <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                Workspace
              </p>
              {(isAdmin
                ? modules.slice(0, 8)
                : modules.filter(({ id }) =>
                    ["dashboard", "attendance", "leave", "holidays", "leads", "payroll"].includes(id),
                  )
              ).map(({ id, label, icon: Icon }) => (
                <NavButton
                  key={id}
                  active={module === id}
                  onClick={() => {
                    setModule(id);
                    setMobileMenuOpen(false);
                  }}
                >
                  <Icon aria-hidden="true" />
                  {!isAdmin && id === "payroll" ? "Salary slips" : label}
                  {id === "attendance" && (
                    <span className="ml-auto rounded-full bg-blue-100 px-2 py-0.5 text-[10px] text-blue-700">
                      Live
                    </span>
                  )}
                </NavButton>
              ))}
              {isAdmin && (
                <>
                  <div className="my-4 border-t border-slate-100" />
                  <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                    Manage
                  </p>
                  {modules.slice(8).map(({ id, label, icon: Icon }) => (
                    <NavButton
                      key={id}
                      active={module === id}
                      onClick={() => {
                        setModule(id);
                        setMobileMenuOpen(false);
                      }}
                    >
                      <Icon aria-hidden="true" />
                      {label}
                    </NavButton>
                  ))}
                </>
              )}
            </nav>
            <div className="mt-auto border-t border-slate-100 p-4">
              <p className="truncate text-sm font-bold">{data.user.name}</p>
              <p className="truncate text-xs text-slate-400">
                {isAdmin ? "Super Admin" : "Employee"}
              </p>
              <button
                onClick={() =>
                  signOut().then(() => (window.location.href = "/sign-in"))
                }
                className="mt-4 flex min-h-11 items-center gap-2 text-sm font-bold text-slate-500"
              >
                <LogOut aria-hidden="true" className="size-4" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}
      <div className="lg:pl-[234px]">
        <header className="fixed inset-x-0 top-0 z-20 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-2.5 border-b border-slate-200 bg-white px-3 pt-[env(safe-area-inset-top)] shadow-sm lg:sticky lg:h-[76px] lg:gap-3 lg:px-8 lg:pt-0 lg:shadow-none">
          <button
            aria-label="Open navigation menu"
            aria-controls="mobile-navigation"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(true)}
            className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            <Menu aria-hidden="true" className="size-5" />
          </button>
          <img
            src="/frontcrewtrack-mark.png"
            alt=""
            aria-hidden="true"
            className="size-7 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 sm:hidden"
          />
          <p className="min-w-0 truncate text-sm font-bold text-slate-800 sm:hidden">
            {activeLabel}
          </p>
          <p className="hidden min-w-0 truncate text-sm text-slate-400 sm:block">
            Workspace <span className="mx-2">/</span>{" "}
            <b className="text-slate-700">{activeLabel}</b>
          </p>
          <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
            <div
              role="timer"
              aria-label="Current local time"
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-blue-100 bg-blue-50 px-2 py-2 font-mono text-[10px] font-bold tabular-nums text-blue-900 sm:gap-2 sm:px-3 sm:text-sm"
            >
              <Clock3 aria-hidden="true" className="size-4 text-blue-600" />
              <time dateTime={new Date(now).toISOString()}>
                {new Date(now).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hour12: true,
                })}
              </time>
            </div>
            <div className="relative shrink-0">
              <button
                aria-label={`Open profile menu for ${data.user.name}`}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                onClick={() => setProfileOpen((open) => !open)}
                className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 shadow-sm transition hover:border-blue-200 hover:shadow-md sm:h-11 sm:gap-3 sm:rounded-2xl sm:px-3"
              >
                <div className="grid size-8 place-items-center overflow-hidden rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                  {data.user.image ? (
                    <img
                      src={data.user.image}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    data.user.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="hidden text-left sm:block">
                  <p className="text-xs font-bold text-slate-800">
                    {data.user.name}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {isAdmin ? "Super Admin" : "Employee"}
                  </p>
                </div>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-4 text-slate-400 transition ${profileOpen ? "rotate-180" : ""}`}
                />
              </button>
              {profileOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
                >
                  <div className="border-b border-slate-100 px-3 py-2">
                    <p className="text-sm font-bold text-slate-800">
                      {data.user.name}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {data.user.email}
                    </p>
                  </div>
                  <button
                    role="menuitem"
                    onClick={() => {
                      setModule("settings");
                      setProfileOpen(false);
                    }}
                    className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <UserRound
                      aria-hidden="true"
                      className="size-4 text-slate-400"
                    />
                    Manage profile
                  </button>
                  <button
                    role="menuitem"
                    onClick={() =>
                      signOut().then(() => (window.location.href = "/sign-in"))
                    }
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut aria-hidden="true" className="size-4" />
                    Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1320px] px-3 pb-24 pt-[calc(5rem+env(safe-area-inset-top))] sm:px-6 sm:pb-24 sm:pt-[calc(5.5rem+env(safe-area-inset-top))] lg:p-10">
          <div className="mb-6 sm:mb-8">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
              {isAdmin ? "Super admin workspace" : "Employee workspace"}
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:mt-2 sm:text-3xl">
              {activeLabel}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 sm:mt-2">
              {isAdmin
                ? "Manage your workforce, attendance, offices, and workspace controls."
                : "Track your attendance and review your work history."}
            </p>
          </div>
          {module === "leads" ? (
            <LeadManagement
              isAdmin={isAdmin}
              employees={employees}
              currentUserId={data.user.id ?? ""}
              currentUserName={data.user.name}
            />
          ) : module === "holidays" ? (
            <HolidayManagement
              isAdmin={isAdmin}
              onHolidaysChanged={(holidays) => {
                const map = Object.fromEntries(
                  holidays
                    .filter((item) => item.isCustom)
                    .map((item) => [item.date, item.name]),
                );
                setCustomHolidays(map);
              }}
            />
          ) : module === "leave" ? (
            <LeaveManagement
              isAdmin={isAdmin}
              requests={leaveRequests}
              onApply={applyLeave}
              onReview={reviewLeave}
              busy={busy}
              notice={notice}
            />
          ) : isAdmin ? (
            <AdminContent
              module={module}
              offices={offices}
              employees={employees}
              attendance={records}
              payroll={data.payroll ?? []}
              todayRecords={todayRecords}
              active={active}
              names={names}
              onToggle={toggleEmployee}
              onCreate={(payload) => saveEmployee(payload)}
              onRefresh={load}
              notice={notice}
              user={data.user}
              busy={busy}
              onSaveProfile={saveProfile}
              onAdminMark={adminMark}
              onAdminSaveShift={adminSaveShift}
              onUpdateEmployee={(payload) => saveEmployee(payload, "PATCH")}
              onDeleteEmployee={deleteEmployee}
            />
          ) : (
            <EmployeeContent
              module={module}
              data={data}
              current={current}
              now={now}
              busy={busy}
              notice={notice}
              onMark={mark}
              onSaveProfile={saveProfile}
              workStartTime={employeeWorkStart}
              workEndTime={employeeWorkEnd}
              reminderStatus={reminderStatus}
              onEnableReminders={enableReminders}
              customHolidays={customHolidays}
              alertPopup={attendanceAlert}
              onDismissAlert={() => setAttendanceAlert(null)}
            />
          )}
        </main>
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-1 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
        >
          {(isAdmin
            ? modules.filter(({ id }) =>
                ["dashboard", "attendance", "leads", "employees"].includes(
                  id,
                ),
              )
            : modules.filter(({ id }) =>
                ["dashboard", "attendance", "leads", "payroll"].includes(id),
              )
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setModule(id)}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-bold transition ${module === id ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:text-slate-800"}`}
            >
              <Icon aria-hidden="true" className="size-4" />
              <span className="truncate max-w-full">
                {!isAdmin && id === "payroll"
                  ? "Slips"
                  : id === "settings"
                    ? "Profile"
                    : label}
              </span>
            </button>
          ))}
        </nav>
      </div>
    </main>
  );
}

function NavButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}
    >
      {children}
    </button>
  );
}
function Stat({
  icon: Icon,
  value,
  label,
  tone = "blue",
}: {
  icon: typeof Users;
  value: string | number;
  label: string;
  tone?: string;
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600",
    emerald: "bg-emerald-50 text-emerald-600",
    violet: "bg-violet-50 text-violet-600",
    amber: "bg-amber-50 text-amber-600",
  } as Record<string, string>;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div
        className={`grid size-10 place-items-center rounded-xl ${colors[tone] ?? colors.blue}`}
      >
        <Icon className="size-5" />
      </div>
      <p className="mt-5 text-3xl font-bold">{value}</p>
      <p className="mt-1 text-sm text-slate-500">{label}</p>
    </div>
  );
}

function DashboardOverview({
  employees,
  active,
  todayRecords,
  names,
}: {
  employees: Employee[];
  active: number;
  todayRecords: Attendance[];
  names: Map<number, string | null>;
}) {
  const checkedOut = todayRecords.filter((item) => item.checkOutAt).length;
  const pending = todayRecords.filter((item) => !item.checkOutAt).length;
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_.65fr]">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">
              Today at a glance
            </p>
            <h2 className="mt-2 text-xl font-bold text-slate-900">
              Workforce overview
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              A quick read on attendance activity across your team.
            </p>
          </div>
          <div className="rounded-xl bg-blue-50 px-3 py-2 text-right">
            <p className="text-lg font-bold text-blue-700">
              {todayRecords.length}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
              check-ins
            </p>
          </div>
        </div>
        <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MiniMetric label="Active staff" value={active} tone="blue" />
          <MiniMetric label="Completed" value={checkedOut} tone="emerald" />
          <MiniMetric label="Still working" value={pending} tone="amber" />
        </div>
        <div className="mt-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">
              Recent check-ins
            </h3>
            <span className="text-xs text-slate-400">Today</span>
          </div>
          <div className="flex flex-col gap-2">
            {todayRecords.slice(0, 4).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {names.get(item.employeeId) ??
                      `Employee #${item.employeeId}`}
                  </p>
                  <p className="text-xs text-slate-400">
                    Checked in at {time(item.checkInAt)}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${item.checkOutAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
                >
                  {item.checkOutAt ? "Completed" : "In progress"}
                </span>
              </div>
            ))}
            {!todayRecords.length && (
              <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-400">
                No check-ins recorded today.
              </p>
            )}
          </div>
        </div>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-300">
          Operations pulse
        </p>
        <h2 className="mt-2 text-xl font-bold">Attendance health</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          Keep an eye on open shifts and verify location data from the
          Attendance workspace.
        </p>
        <div className="mt-8 flex items-end gap-3">
          <span className="text-5xl font-bold">
            {todayRecords.length
              ? Math.round((checkedOut / todayRecords.length) * 100)
              : 0}
            %
          </span>
          <span className="pb-1 text-sm text-slate-400">completed today</span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-700">
          <div
            className="h-full rounded-full bg-blue-400"
            style={{
              width: `${todayRecords.length ? Math.round((checkedOut / todayRecords.length) * 100) : 0}%`,
            }}
          />
        </div>
        <p className="mt-6 text-xs text-slate-400">
          {employees.length} employee accounts in workspace
        </p>
      </section>
    </div>
  );
}
function MiniMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  const styles = {
    blue: "bg-blue-50 text-blue-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
  } as Record<string, string>;
  return (
    <div className={`rounded-xl p-3 ${styles[tone]}`}>
      <p className="text-xl font-bold">{value}</p>
      <p className="mt-1 text-xs font-medium opacity-80">{label}</p>
    </div>
  );
}

function OfficeManager() {
  const [items, setItems] = useState<Office[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState({
    name: "",
    address: "",
    latitude: "",
    longitude: "",
    radiusMeters: "100",
  });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const response = await fetch("/api/offices", { cache: "no-store" });
    if (response.ok) setItems(await response.json());
  }
  useEffect(() => {
    load();
  }, []);
  function reset() {
    setEditing(null);
    setForm({
      name: "",
      address: "",
      latitude: "",
      longitude: "",
      radiusMeters: "100",
    });
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const response = await fetch("/api/offices", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editing
          ? { id: editing, ...form, radiusMeters: Number(form.radiusMeters) }
          : {
              ...form,
              latitude: Number(form.latitude),
              longitude: Number(form.longitude),
              radiusMeters: Number(form.radiusMeters),
            },
      ),
    });
    const result = await response.json().catch(() => ({}));
    setNotice(
      response.ok
        ? editing
          ? "Geofence updated."
          : "Office and geofence created."
        : (result.error ?? "Unable to save office."),
    );
    if (response.ok) {
      reset();
      await load();
    }
    setBusy(false);
  }
  function edit(item: Office) {
    setEditing(item.id);
    setForm({
      name: item.name,
      address: item.address,
      latitude: item.latitude,
      longitude: item.longitude,
      radiusMeters: String(item.radiusMeters),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function remove(id: number) {
    if (!window.confirm("Delete this office and its geofence?")) return;
    const response = await fetch("/api/offices", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (response.ok) {
      setNotice("Office deleted.");
      await load();
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
        <Panel
          title={editing ? "Edit office geofence" : "Add office geofence"}
          description="Set the location and attendance boundary for an office."
        >
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="text-sm font-semibold">
              Office name
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                placeholder="Head Office"
              />
            </label>
            <label className="text-sm font-semibold">
              Address
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                placeholder="Street, city"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                Latitude
                <input
                  required
                  type="number"
                  step="any"
                  value={form.latitude}
                  onChange={(e) =>
                    setForm({ ...form, latitude: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                  placeholder="19.0760"
                />
              </label>
              <label className="text-sm font-semibold">
                Longitude
                <input
                  required
                  type="number"
                  step="any"
                  value={form.longitude}
                  onChange={(e) =>
                    setForm({ ...form, longitude: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                  placeholder="72.8777"
                />
              </label>
            </div>
            <label className="text-sm font-semibold">
              Geofence radius (meters)
              <input
                required
                min="10"
                type="number"
                value={form.radiusMeters}
                onChange={(e) =>
                  setForm({ ...form, radiusMeters: e.target.value })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
              />
            </label>
            <div className="flex gap-2">
              <button
                disabled={busy}
                className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy
                  ? "Saving…"
                  : editing
                    ? "Update geofence"
                    : "Create geofence"}
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600"
                >
                  Cancel
                </button>
              )}
            </div>
            {notice && (
              <p className="text-sm font-medium text-blue-700">{notice}</p>
            )}
          </form>
        </Panel>
        <Panel
          title="Geofence guidance"
          description="Attendance is accepted when employees check in within this radius."
        >
          <div className="flex flex-col gap-3 text-sm text-slate-600">
            <p>
              Use GPS coordinates from the office entrance or the center of the
              site.
            </p>
            <p>
              Start with a 100–200 meter radius for normal GPS accuracy, then
              adjust after testing.
            </p>
            <p>
              Each active office can be reviewed and updated without changing
              employee records.
            </p>
          </div>
        </Panel>
      </div>
      <Panel
        title={`Configured offices (${items.length})`}
        description="Review, edit, or remove location boundaries."
      >
        <div className="flex flex-col gap-3">
          {items.length ? (
            items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-4 rounded-xl border border-slate-100 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-slate-800">{item.name}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${item.status === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {item.address || "No address"} · {item.latitude},{" "}
                    {item.longitude}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-blue-700">
                    Boundary radius: {item.radiusMeters} meters
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => edit(item)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => remove(item.id)}
                    className="rounded-lg border border-rose-100 bg-white px-3 py-2 text-xs font-bold text-rose-600"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          ) : (
            <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">
              No offices configured yet. Add your first office above.
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}

type EnrichedAuditLog = {
  id: number;
  userId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  employeeId: number | null;
  employeeUserId: string | null;
  employeeName: string | null;
  employeeCode: string | null;
  employeeDepartment: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string;
  createdAt: string;
};

function AuditModule({
  employees,
  names,
}: {
  employees: Employee[];
  names: Map<number, string | null>;
}) {
  const [logs, setLogs] = useState<EnrichedAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [auditNotice, setAuditNotice] = useState("");
  const [viewMode, setViewMode] = useState<"timeline" | "employee">("employee");
  const [employeeFilter, setEmployeeFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch("/api/audit", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((rows) => setLogs(Array.isArray(rows) ? rows : []))
      .finally(() => setLoading(false));
  }, []);

  const entityOptions = useMemo(
    () => Array.from(new Set(logs.map((log) => log.entityType))).sort(),
    [logs],
  );
  const actionOptions = useMemo(
    () => Array.from(new Set(logs.map((log) => log.action))).sort(),
    [logs],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (employeeFilter === "system" && log.employeeId !== null) return false;
      if (
        employeeFilter !== "all" &&
        employeeFilter !== "system" &&
        String(log.employeeId ?? "") !== employeeFilter
      ) {
        return false;
      }
      if (entityFilter !== "all" && log.entityType !== entityFilter) return false;
      if (actionFilter !== "all" && log.action !== actionFilter) return false;
      const dayKey = new Date(log.createdAt).toLocaleDateString("en-CA");
      if (fromDate && dayKey < fromDate) return false;
      if (toDate && dayKey > toDate) return false;
      if (query) {
        const empLabel =
          log.employeeName ??
          (log.employeeId ? names.get(log.employeeId) : "") ??
          "";
        const haystack = [
          log.action,
          log.entityType,
          log.entityId ?? "",
          log.details,
          log.actorName,
          log.actorEmail,
          empLabel,
          log.employeeCode ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [
    logs,
    employeeFilter,
    entityFilter,
    actionFilter,
    fromDate,
    toDate,
    search,
    names,
  ]);

  const groupedByEmployee = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        employeeId: number | null;
        title: string;
        subtitle: string;
        items: EnrichedAuditLog[];
      }
    >();

    for (const log of filtered) {
      const key =
        log.employeeId !== null ? `emp-${log.employeeId}` : "system-admin";
      if (!groups.has(key)) {
        const fallbackName =
          log.employeeId !== null ? names.get(log.employeeId) : null;
        groups.set(key, {
          key,
          employeeId: log.employeeId,
          title:
            log.employeeId !== null
              ? log.employeeName || fallbackName || `Employee #${log.employeeId}`
              : "Super Admin & Workspace",
          subtitle:
            log.employeeId !== null
              ? [log.employeeCode, log.employeeDepartment]
                  .filter(Boolean)
                  .join(" · ") || "Employee activity"
              : "System, office, holiday & admin-wide activity",
          items: [],
        });
      }
      groups.get(key)!.items.push(log);
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.employeeId === null) return 1;
      if (b.employeeId === null) return -1;
      return b.items[0].createdAt.localeCompare(a.items[0].createdAt);
    });
  }, [filtered, names]);

  const hasActiveFilters =
    employeeFilter !== "all" ||
    entityFilter !== "all" ||
    actionFilter !== "all" ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(search.trim());

  function resetFilters() {
    setEmployeeFilter("all");
    setEntityFilter("all");
    setActionFilter("all");
    setFromDate("");
    setToDate("");
    setSearch("");
  }

  async function clearAllLogs() {
    if (!logs.length || clearing) return;
    if (!window.confirm("Delete all audit logs? This cannot be undone.")) return;
    setClearing(true);
    setAuditNotice("");
    try {
      const response = await fetch("/api/audit", { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setAuditNotice(result.error ?? "Unable to delete audit logs.");
        return;
      }
      setLogs([]);
      setAuditNotice("All audit logs deleted.");
    } catch {
      setAuditNotice("Unable to delete audit logs. Check your connection and try again.");
    } finally {
      setClearing(false);
    }
  }

  function exportCsv() {
    const csv = [
      [
        "Date",
        "Employee",
        "Employee Code",
        "Performed By",
        "Role",
        "Action",
        "Category",
        "Entity ID",
        "Details",
      ],
      ...filtered.map((log) => [
        log.createdAt,
        log.employeeName ??
          (log.employeeId ? names.get(log.employeeId) ?? `Employee #${log.employeeId}` : "Workspace / System"),
        log.employeeCode ?? "",
        log.actorName,
        log.actorRole,
        log.action,
        log.entityType,
        log.entityId ?? "",
        log.details,
      ]),
    ]
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const renderLogArticle = (log: EnrichedAuditLog) => {
    const empLabel =
      log.employeeName ??
      (log.employeeId ? names.get(log.employeeId) ?? `Employee #${log.employeeId}` : null);
    return (
      <article
        key={log.id}
        aria-label={`${log.action} ${log.entityType} audit event`}
        className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-6"
      >
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 sm:flex-col">
          <time
            dateTime={log.createdAt}
            className="break-words text-xs text-slate-500"
          >
            {new Date(log.createdAt).toLocaleString()}
          </time>
          <span className="break-words text-sm font-semibold text-slate-800">
            {log.action}
          </span>
          <span className="text-xs text-slate-500">
            By <span className="font-semibold text-slate-700">{log.actorName}</span>
            {log.actorRole === "super_admin" ? " (Super Admin)" : ""}
          </span>
        </div>
        <dl className="grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-400">Employee</dt>
            <dd className="mt-1 break-words text-slate-700">
              {empLabel ? (
                <>
                  <span className="font-semibold">{empLabel}</span>
                  {log.employeeCode ? (
                    <span className="block text-xs text-slate-400">
                      {log.employeeCode}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-slate-400">Workspace / System</span>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-400">Entity</dt>
            <dd className="mt-1 break-words text-slate-700">
              {log.entityType}
              {log.entityId ? ` #${log.entityId}` : ""}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-400">Details</dt>
            <dd className="mt-1 break-words text-slate-600">
              {log.details || "—"}
            </dd>
          </div>
        </dl>
      </article>
    );
  };

  return (
    <Panel
      title="Audit logs"
      description="Employee-wise history and filters for workspace and administrative activity."
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-500">
            {loading
              ? "Loading activity…"
              : `Showing ${filtered.length} of ${logs.length} events`}
          </p>
          <div
            role="group"
            aria-label="Audit view mode"
            className="inline-flex rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              aria-pressed={viewMode === "employee"}
              onClick={() => setViewMode("employee")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewMode === "employee" ? "bg-white text-blue-700 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
            >
              Employee-wise
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "timeline"}
              onClick={() => setViewMode("timeline")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewMode === "timeline" ? "bg-white text-blue-700 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
            >
              All timeline
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={clearAllLogs}
            disabled={!logs.length || clearing}
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {clearing ? "Deleting…" : "Delete all"}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!filtered.length}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs font-bold text-slate-500">
          Employee
          <select
            value={employeeFilter}
            onChange={(event) => setEmployeeFilter(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All employees &amp; system</option>
            {employees.map((employee) => (
              <option key={employee.id} value={String(employee.id)}>
                {(names.get(employee.id) ?? employee.employeeCode)} ({employee.employeeCode})
              </option>
            ))}
            <option value="system">Workspace / System only</option>
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500">
          Category
          <select
            value={entityFilter}
            onChange={(event) => setEntityFilter(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All categories</option>
            {entityOptions.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500">
          Action
          <select
            value={actionFilter}
            onChange={(event) => setActionFilter(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="all">All actions</option>
            {actionOptions.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="text-xs font-bold text-slate-500">
          To
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="text-xs font-bold text-slate-500">
          Search
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, action, details…"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
      </div>
      {hasActiveFilters && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-bold text-blue-600 hover:text-blue-800"
          >
            Clear filters
          </button>
        </div>
      )}

      {auditNotice && (
        <p role="status" className="mt-3 rounded-xl bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-800">
          {auditNotice}
        </p>
      )}

      {viewMode === "employee" ? (
        <div className="mt-5 space-y-5">
          {groupedByEmployee.map((group) => (
            <section
              key={group.key}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {group.title}
                  </h3>
                  <p className="text-xs text-slate-500">{group.subtitle}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">
                    {group.items.length} {group.items.length === 1 ? "event" : "events"}
                  </span>
                  {group.employeeId !== null && employeeFilter !== String(group.employeeId) && (
                    <button
                      type="button"
                      onClick={() => setEmployeeFilter(String(group.employeeId))}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Focus
                    </button>
                  )}
                </div>
              </div>
              <div className="divide-y divide-slate-100 px-4">
                {group.items.map(renderLogArticle)}
              </div>
            </section>
          ))}
          {!loading && !groupedByEmployee.length && (
            <p className="py-10 text-center text-sm text-slate-400">
              {logs.length ? "No audit events match your current filters." : "No audit events recorded yet."}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-5 divide-y divide-slate-100">
          {filtered.map(renderLogArticle)}
          {!loading && !filtered.length && (
            <p className="py-10 text-center text-sm text-slate-400">
              {logs.length ? "No audit events match your current filters." : "No audit events recorded yet."}
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

function AdminContent({
  module,
  offices,
  employees,
  attendance,
  payroll,
  todayRecords,
  active,
  names,
  onToggle,
  onCreate,
  onRefresh,
  notice,
  user,
  busy,
  onSaveProfile,
  onAdminMark,
  onAdminSaveShift,
  onUpdateEmployee,
  onDeleteEmployee,
}: {
  module: Module;
  offices: Office[];
  employees: Employee[];
  attendance: Attendance[];
  payroll: PayrollRecord[];
  todayRecords: Attendance[];
  active: number;
  names: Map<number, string | null>;
  onToggle: (employee: Employee) => void;
  onCreate: (payload: Record<string, unknown>) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  notice: string;
  user: Data["user"];
  busy: boolean;
  onSaveProfile: (
    payload: { name?: string; image?: string },
    password?: { currentPassword: string; newPassword: string },
  ) => Promise<boolean>;
  onAdminMark: (
    employeeId: number,
    action: "checkin" | "checkout",
    date?: string,
    time?: string,
  ) => Promise<boolean>;
  onAdminSaveShift: (payload: {
    employeeId: number;
    date: string;
    checkInTime: string;
    checkOutTime?: string | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateEmployee: (payload: Record<string, unknown>) => Promise<boolean>;
  onDeleteEmployee: (employee: Employee) => Promise<void>;
}) {
  if (module === "dashboard")
    return (
      <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={Users} value={employees.length} label="Total employees" />
          <Stat
            icon={Activity}
            value={active}
            label="Active accounts"
            tone="emerald"
          />
          <Stat
            icon={CheckCircle2}
            value={todayRecords.length}
            label="Checked in today"
            tone="violet"
          />
          <Stat
            icon={Clock3}
            value={todayRecords.filter((item) => !item.checkOutAt).length}
            label="Currently in office"
            tone="amber"
          />
        </div>
        <DashboardOverview
          employees={employees}
          active={active}
          todayRecords={todayRecords}
          names={names}
        />
      </>
    );
  if (module === "attendance")
    return (
      <>
        <ActionBar
          label="Live attendance"
          action="Refresh"
          onClick={onRefresh}
        />
        <AdminAttendanceTable
          records={attendance}
          employees={employees}
          names={names}
          notice={notice}
          onMark={onAdminMark}
          onAdminSaveShift={onAdminSaveShift}
        />
      </>
    );
  if (module === "employees")
    return (
      <EmployeeManagement
        offices={offices}
        employees={employees}
        onCreate={onCreate}
        onUpdate={onUpdateEmployee}
        onDelete={onDeleteEmployee}
        notice={notice}
      />
    );
  if (module === "payroll")
    return (
      <PayrollManagement
        employees={employees}
        attendance={attendance}
        records={payroll}
        onRefresh={onRefresh}
      />
    );
  if (module === "reports")
    return <ReportsModule attendance={attendance} names={names} />;
  if (module === "audit")
    return <AuditModule employees={employees} names={names} />;
  if (module === "settings")
    return (
      <ProfileSettings
        user={user}
        busy={busy}
        notice={notice}
        onSave={onSaveProfile}
      />
    );
  if (module === "offices") return <OfficeManager />;
  return (
    <Panel
      title="Settings"
      description="Workspace controls for your FrontCrewTrack organization."
    >
      <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4">
        <div>
          <p className="font-bold">Workspace access</p>
          <p className="text-sm text-slate-500">
            Super admin controls are enabled.
          </p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
          Enabled
        </span>
      </div>
    </Panel>
  );
}

function ReportsModule({
  attendance,
  names,
}: {
  attendance: Attendance[];
  names: Map<number, string | null>;
}) {
  const [employee, setEmployee] = useState("all");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const employees = Array.from(
    new Set(
      attendance.map(
        (item) =>
          `${item.employeeId}:${names.get(item.employeeId) ?? `Employee #${item.employeeId}`}`,
      ),
    ),
  );
  const filtered = attendance.filter((item) => {
    const day = item.checkInAt.slice(0, 10);
    return (
      (employee === "all" || String(item.employeeId) === employee) &&
      (status === "all" ||
        (status === "completed"
          ? Boolean(item.checkOutAt)
          : !item.checkOutAt)) &&
      (!from || day >= from) &&
      (!to || day <= to)
    );
  });
  const completed = filtered.filter((item) => item.checkOutAt).length;
  const totalMinutes = filtered.reduce(
    (total, item) =>
      total +
      durationMinutes(
        item.checkInAt,
        item.checkOutAt,
        item.totalPausedSeconds,
        item.pausedAt,
      ),
    0,
  );
  function exportCsv() {
    const rows = [
      [
        "Employee",
        "Check-in",
        "Check-out",
        "Check-in Location",
        "Check-in Address",
        "Check-out Location",
        "Check-out Address",
        "Duration",
        "Status",
        "Verification",
      ],
      ...filtered.map((item) => [
        names.get(item.employeeId) ?? `Employee #${item.employeeId}`,
        item.checkInAt,
        item.checkOutAt ?? "",
        item.latitude && item.longitude
          ? `${item.latitude}, ${item.longitude}`
          : "",
        item.checkInAddress ?? "",
        item.checkOutLatitude && item.checkOutLongitude
          ? `${item.checkOutLatitude}, ${item.checkOutLongitude}`
          : "",
        item.checkOutAddress ?? "",
        duration(
          item.checkInAt,
          item.checkOutAt,
          item.totalPausedSeconds,
          item.pausedAt,
        ),
        item.checkOutAt ? "Completed" : item.status,
        item.verificationStatus,
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    link.download = `attendance-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat
          icon={BarChart3}
          value={filtered.length}
          label="Matching records"
        />
        <Stat
          icon={CheckCircle2}
          value={completed}
          label="Completed shifts"
          tone="emerald"
        />
        <Stat
          icon={Clock3}
          value={filtered.length - completed}
          label="Open shifts"
          tone="amber"
        />
        <Stat
          icon={Activity}
          value={`${filtered.length ? Math.round((completed / filtered.length) * 100) : 0}%`}
          label="Completion rate"
          tone="violet"
        />
        <Stat
          icon={Clock3}
          value={`${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`}
          label="Hours logged"
          tone="blue"
        />
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">
              Super admin reporting
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              Attendance report
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Filter workforce activity and export a detailed CSV for payroll or
              review.
            </p>
          </div>
          <button
            onClick={exportCsv}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Export CSV
          </button>
        </div>
        <div className="grid gap-3 bg-slate-50 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-bold text-slate-500">
            Employee
            <select
              value={employee}
              onChange={(event) => setEmployee(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All employees</option>
              {employees.map((item) => {
                const [id, label] = item.split(":");
                return (
                  <option key={id} value={id}>
                    {label}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-500">
            Status
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="open">Open</option>
            </select>
          </label>
          <label className="text-xs font-bold text-slate-500">
            From
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-bold text-slate-500">
            To
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
        <AttendanceTable records={filtered} names={names} />
      </section>
    </div>
  );
}

async function compressProfileImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    throw new Error("Please select a PNG, JPG, WebP, or GIF image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Image must be smaller than 5 MB.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not read image file."));
      element.src = objectUrl;
    });
    const maxDimension = 256;
    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Image processing is unavailable in this browser.");
    }
    context.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function ProfileSettings({
  user,
  busy,
  notice,
  onSave,
}: {
  user: Data["user"];
  busy: boolean;
  notice: string;
  onSave: (
    payload: {
      name?: string;
      image?: string;
      email?: string;
      emailCurrentPassword?: string;
    },
    password?: { currentPassword: string; newPassword: string },
  ) => Promise<boolean>;
}) {
  const [name, setName] = useState(user.name);
  const [image, setImage] = useState(user.image ?? "");
  const [photoError, setPhotoError] = useState("");
  const [email, setEmail] = useState(user.email);
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [profileNotice, setProfileNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [lastForm, setLastForm] = useState<"profile" | "password" | null>(null);

  useEffect(() => {
    setName(user.name);
    setImage(user.image ?? "");
    setEmail(user.email);
  }, [user.name, user.email, user.image]);

  async function handlePhotoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError("");
    try {
      const encoded = await compressProfileImage(file);
      setImage(encoded);
      setProfileNotice("Photo ready. Click Save profile to apply it.");
    } catch (error) {
      setPhotoError(
        error instanceof Error ? error.message : "Unable to load photo.",
      );
    }
  }

  async function submitProfile(event: React.FormEvent) {
    event.preventDefault();
    setPhotoError("");
    setProfileNotice("");
    setLastForm("profile");
    const saved = await onSave({
      name: name.trim(),
      image: image.trim(),
      email: email.trim(),
      emailCurrentPassword,
    });
    if (saved) {
      setEmailCurrentPassword("");
      setProfileNotice("Profile saved.");
    }
  }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError("");
    setPasswordSuccess("");
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirm password do not match.");
      return;
    }
    setLastForm("password");
    setPasswordBusy(true);
    const saved = await onSave(
      {},
      { currentPassword, newPassword },
    );
    setPasswordBusy(false);
    if (saved) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Password updated successfully.");
    }
  }

  return (
    <div className="grid min-w-0 gap-4 sm:gap-6 xl:grid-cols-[1fr_.85fr]">
      <Panel
        title="Manage profile"
        description="Update the account details used across your workspace."
      >
        <form onSubmit={submitProfile} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-50 p-4">
            <div className="flex items-center gap-4">
              <div className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-full bg-blue-100 text-xl font-bold text-blue-700 ring-2 ring-white shadow-sm">
                {image ? (
                  <img
                    src={image}
                    alt="Profile"
                    className="size-full object-cover"
                  />
                ) : (
                  user.name.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-800">{email}</p>
                <p className="text-xs text-slate-500">
                  PNG, JPG, WebP or GIF · auto-resized for fast loading.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs font-bold text-blue-700 shadow-xs transition hover:bg-blue-50">
                <Camera aria-hidden="true" className="size-4" />
                <span>{image ? "Change photo" : "Upload photo"}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
              </label>
              {image && (
                <button
                  type="button"
                  onClick={() => {
                    setImage("");
                    setPhotoError("");
                    setProfileNotice("Photo removed. Click Save profile to apply.");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-50"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  Remove
                </button>
              )}
            </div>
          </div>
          {photoError && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {photoError}
            </p>
          )}
          <label className="text-sm font-semibold text-slate-700">
            Full name
            <input
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Email address
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Current password to confirm email change
            <input
              type="password"
              autoComplete="current-password"
              value={emailCurrentPassword}
              onChange={(event) => setEmailCurrentPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          <p className="-mt-2 text-xs text-slate-500">
            Email changes take effect immediately and require your current
            password. No verification email is sent.
          </p>
          <button
            type="submit"
            disabled={busy || passwordBusy}
            className="inline-flex w-fit items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
          >
            <Upload aria-hidden="true" className="size-4" />
            {busy && !passwordBusy ? "Saving…" : "Save profile"}
          </button>
          {(profileNotice || (lastForm === "profile" && notice)) && (
            <p role="status" className="text-sm font-medium text-slate-600">
              {lastForm === "profile" && notice ? notice : profileNotice}
            </p>
          )}
        </form>
      </Panel>
      <Panel
        title="Change password"
        description="Use a strong password you do not reuse elsewhere."
      >
        <form onSubmit={submitPassword} className="flex flex-col gap-4">
          <label className="text-sm font-semibold text-slate-700">
            Current password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
            />
          </label>
          {passwordError && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {passwordError}
            </p>
          )}
          {passwordSuccess && (
            <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
              {passwordSuccess}
            </p>
          )}
          {!passwordError && !passwordSuccess && lastForm === "password" && notice && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {notice}
            </p>
          )}
          <button
            type="submit"
            disabled={passwordBusy || busy}
            className="inline-flex w-fit items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            <KeyRound aria-hidden="true" className="size-4" />
            {passwordBusy ? "Updating…" : "Update password"}
          </button>
        </form>
      </Panel>
    </div>
  );
}

function ActionBar({
  label,
  action,
  onClick,
}: {
  label: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <div className="mb-5 flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-6 py-5">
      <div>
        <h2 className="font-bold">{label}</h2>
        <p className="text-sm text-slate-500">
          Live server data from your workspace.
        </p>
      </div>
      <button
        onClick={onClick}
        className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white"
      >
        {action}
      </button>
    </div>
  );
}
function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 className="font-bold">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}
function AttendanceTable({
  records,
  names,
}: {
  records: Attendance[];
  names: Map<number, string | null>;
}) {
  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="divide-y divide-slate-100">
        {records.map((item) => {
          const employeeName =
            names.get(item.employeeId) ?? `Employee #${item.employeeId}`;
          return (
            <article
              key={item.id}
              aria-label={`Attendance record for ${employeeName}`}
              className="grid min-w-0 gap-4 p-4 sm:p-5"
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h3 className="break-words font-semibold text-slate-900">
                  {employeeName}
                </h3>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.checkOutAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
                >
                  {item.checkOutAt ? "Completed" : item.status}
                </span>
              </div>
              <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Check-in
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    {time(item.checkInAt)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Check-out
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    {time(item.checkOutAt)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Check-in location
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    <AttendanceLocationCell
                      latitude={item.latitude}
                      longitude={item.longitude}
                      address={item.checkInAddress}
                      accuracy={item.checkInAccuracy}
                    />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Check-out location
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    {item.checkOutAt ? (
                      <AttendanceLocationCell
                        latitude={item.checkOutLatitude}
                        longitude={item.checkOutLongitude}
                        address={item.checkOutAddress}
                        accuracy={item.checkOutAccuracy}
                      />
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Time in office
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    {duration(
                      item.checkInAt,
                      item.checkOutAt,
                      item.totalPausedSeconds,
                      item.pausedAt,
                    )}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-400">
                    Verification
                  </dt>
                  <dd className="mt-1 break-words text-slate-700">
                    {item.verificationStatus}
                  </dd>
                </div>
              </dl>
            </article>
          );
        })}
        {!records.length && (
          <p className="px-6 py-10 text-center text-sm text-slate-400">
            No attendance records found.
          </p>
        )}
      </div>
    </section>
  );
}
function AttendanceLocationCell({
  latitude,
  longitude,
  address,
  accuracy,
}: {
  latitude?: string | null;
  longitude?: string | null;
  address?: string | null;
  accuracy?: number | null;
}) {
  if (!latitude || !longitude) {
    return (
      <span className="text-slate-400">{formatCoords(latitude, longitude)}</span>
    );
  }
  const coords = formatCoords(latitude, longitude);
  return (
    <div className="space-y-0.5">
      <a
        className="inline-flex items-start gap-1.5 break-words font-semibold text-blue-600 hover:text-blue-800"
        href={`https://www.google.com/maps?q=${latitude},${longitude}`}
        target="_blank"
        rel="noreferrer"
      >
        <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>{address || coords}</span>
      </a>
      <p className="text-[11px] text-slate-400">
        {coords}
        {typeof accuracy === "number" ? ` · ±${accuracy}m` : ""}
      </p>
    </div>
  );
}
function EmployeeTable({
  offices,
  employees,
  onToggle,
  onCreate,
  notice,
}: {
  offices: Office[];
  employees: Employee[];
  onToggle: (employee: Employee) => void;
  onCreate: (payload: Record<string, unknown>) => Promise<boolean>;
  notice: string;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    employeeCode: "",
    department: "",
    office: "Main Office",
  });
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (await onCreate(form)) {
      setForm({
        name: "",
        email: "",
        password: "",
        employeeCode: "",
        department: "",
        office: "Main Office",
      });
      setOpen(false);
    }
  }
  async function remove(employee: Employee) {
    if (!window.confirm(`Delete ${employee.name ?? employee.employeeCode}?`))
      return;
    await fetch("/api/employees", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: employee.id }),
    });
    window.location.reload();
  }
  return (
    <Panel
      title="Employee accounts"
      description="Create login credentials and manage your workforce."
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-800">
            {employees.length} employee accounts
          </p>
          <p className="text-xs text-slate-500">
            New employees can sign in immediately with the credentials you
            enter.
          </p>
        </div>
        <button
          onClick={() => setOpen((value) => !value)}
          className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white"
        >
          {open ? "Close form" : "Add employee"}
        </button>
      </div>
      {open && (
        <form
          onSubmit={submit}
          className="mb-6 grid gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 sm:grid-cols-2"
        >
          <input
            required
            placeholder="Full name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Login email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder="Temporary password (8+ chars)"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          />
          <input
            required
            placeholder="Employee code"
            value={form.employeeCode}
            onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          />
          <input
            required
            placeholder="Department"
            value={form.department}
            onChange={(e) => setForm({ ...form, department: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          />
          <select
            required
            aria-label="Office"
            value={form.office}
            onChange={(e) => setForm({ ...form, office: e.target.value })}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
          >
            <option value="">Select office</option>
            {offices.map((office) => (
              <option key={office.id} value={office.name}>
                {office.name} · {office.radiusMeters}m geofence
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white sm:col-span-2"
          >
            Create employee account
          </button>
        </form>
      )}
      {notice && (
        <p className="mb-4 rounded-lg bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700">
          {notice}
        </p>
      )}
      <div className="divide-y divide-slate-100">
        {employees.map((employee) => (
          <article key={employee.id} className="grid min-w-0 gap-4 p-4 sm:p-5">
            <div className="min-w-0">
              <p className="break-words font-semibold text-slate-900">
                {employee.name ?? employee.employeeCode}
              </p>
              <p className="break-all text-xs text-slate-400">
                {employee.email ?? employee.userId}
              </p>
            </div>
            <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-400">
                  Department
                </dt>
                <dd className="mt-1 break-words text-slate-700">
                  {employee.department}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-400">Office</dt>
                <dd className="mt-1 break-words text-slate-700">
                  {employee.office}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-400">Status</dt>
                <dd className="mt-1 break-words text-slate-700">
                  {employee.status}
                </dd>
              </div>
            </dl>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                onClick={() => onToggle(employee)}
                className="min-h-10 rounded-xl bg-blue-50 px-4 py-2 text-sm font-bold text-blue-700 hover:bg-blue-100"
              >
                {employee.status === "Active" ? "Deactivate" : "Activate"}
              </button>
              <button
                onClick={() => remove(employee)}
                className="min-h-10 rounded-xl bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-100"
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </Panel>
  );
}
function EmployeeContent({
  module,
  data,
  current,
  now,
  busy,
  notice,
  onMark,
  onSaveProfile,
  workStartTime,
  workEndTime,
  reminderStatus,
  onEnableReminders,
  customHolidays,
  alertPopup,
  onDismissAlert,
}: {
  module: Module;
  data: Data;
  current?: Attendance;
  now: number;
  busy: boolean;
  notice: string;
  onMark: (action: "checkin" | "checkout" | "pause" | "resume") => void;
  onSaveProfile: (
    payload: {
      name?: string;
      image?: string;
      email?: string;
      emailCurrentPassword?: string;
    },
    password?: { currentPassword: string; newPassword: string },
  ) => Promise<boolean>;
  workStartTime?: string;
  workEndTime?: string;
  reminderStatus?: ReminderStatus;
  onEnableReminders?: () => void;
  customHolidays?: Record<string, string>;
  alertPopup?: AttendanceAlertPopup | null;
  onDismissAlert?: () => void;
}) {
  const records = data.attendance as EmployeeAttendanceRecord[];
  if (module === "settings")
    return (
      <ProfileSettings
        user={data.user}
        busy={busy}
        notice={notice}
        onSave={onSaveProfile}
      />
    );
  if (module === "payroll")
    return <EmployeePayroll records={data.payroll ?? []} />;
  return module === "attendance" ? (
    <EmployeeAttendancePanel
      records={records}
      current={current}
      busy={busy}
      notice={notice}
      onMark={onMark}
      workStartTime={workStartTime}
      workEndTime={workEndTime}
      reminderStatus={reminderStatus}
      onEnableReminders={onEnableReminders}
      customHolidays={customHolidays}
      alertPopup={alertPopup}
      onDismissAlert={onDismissAlert}
    />
  ) : (
    <EmployeeDashboard records={records} now={now} />
  );
}

function EmployeeContentLegacy({
  data,
  current,
  now,
  busy,
  notice,
  onMark,
}: {
  data: Data;
  current?: Attendance;
  now: number;
  busy: boolean;
  notice: string;
  onMark: (action: "checkin" | "checkout" | "pause" | "resume") => void;
}) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <Stat
          icon={CalendarDays}
          value={current ? "Present" : "Not marked"}
          label="Today's status"
        />
        <Stat
          icon={Clock3}
          value={current ? time(current.checkInAt) : "—"}
          label="Check-in time"
          tone="violet"
        />
        <Stat
          icon={Activity}
          value={
            current
              ? duration(
                  current.checkInAt,
                  current.checkOutAt ?? new Date(now).toISOString(),
                  current.totalPausedSeconds,
                  current.pausedAt,
                )
              : "0h 0m"
          }
          label="Time in office"
          tone="emerald"
        />
      </div>
      <Panel
        title="Mark attendance"
        description="Your location is verified when you check in."
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-slate-500">
            {current?.checkOutAt
              ? `Shift completed at ${time(current.checkOutAt)}.`
              : current?.pausedAt
                ? "Your shift is paused. Resume when you return."
                : current
                  ? "You are currently checked in."
                  : "Start your workday by checking in."}
          </p>
          {!current ? (
            <button
              disabled={busy}
              onClick={() => onMark("checkin")}
              className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? "Updating…" : "Check in"}
            </button>
          ) : !current.checkOutAt ? (
            <div className="flex flex-wrap gap-3">
              <button
                disabled={busy}
                onClick={() => onMark(current.pausedAt ? "resume" : "pause")}
                className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-50"
              >
                {busy
                  ? "Updating…"
                  : current.pausedAt
                    ? "Resume shift"
                    : "Pause shift"}
              </button>
              <button
                disabled={busy}
                onClick={() => onMark("checkout")}
                className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? "Updating…" : "Check out"}
              </button>
            </div>
          ) : (
            <span className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">
              Shift complete
            </span>
          )}
        </div>
        {notice && (
          <p className="mt-5 rounded-lg bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700">
            {notice}
          </p>
        )}
      </Panel>
      <AttendanceTable
        records={data.attendance}
        names={
          new Map(
            data.employees.map((item) => [
              item.id,
              item.name ?? item.employeeCode,
            ]),
          )
        }
      />
    </>
  );
}
