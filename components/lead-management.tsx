"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  StickyNote,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { requestAttendanceNotificationPermission } from "@/lib/attendance-notifications";

type TeamMember = { userId: string; name?: string | null; email?: string | null; status: string };
type LeadStatus = "new" | "contacted" | "qualified" | "proposal" | "won" | "lost";
type ActivityType = "call" | "whatsapp" | "email" | "note" | "follow_up";

type LeadActivity = {
  id: number;
  activityType: ActivityType;
  outcome: string;
  note: string;
  nextFollowUpAt: string | null;
  createdAt: string;
  userName: string;
};

type Lead = {
  id: number;
  contactName: string;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  source: string;
  status: LeadStatus;
  priority: "low" | "medium" | "high";
  notes: string;
  nextFollowUpAt: string | null;
  lastContactedAt: string | null;
  createdAt: string;
  assignedToUserId: string;
  assignedToName: string;
  assignedToEmail: string;
  createdByName: string;
  activities: LeadActivity[];
};

const statuses: { value: LeadStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "proposal", label: "Proposal" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];

const emptyLead = {
  contactName: "",
  companyName: "",
  phone: "",
  email: "",
  city: "",
  source: "Other",
  status: "new" as LeadStatus,
  priority: "medium",
  notes: "",
  nextFollowUpAt: "",
  assignedToUserId: "",
};

const localDateTime = (value: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const apiDate = (value: string) => (value ? new Date(value).toISOString() : null);
const displayDate = (value: string | null) =>
  value
    ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : "No follow-up set";
const isDue = (value: string | null) => Boolean(value && new Date(value).getTime() <= Date.now());
const activityLabel: Record<ActivityType, string> = {
  call: "Call",
  whatsapp: "WhatsApp",
  email: "Email",
  note: "Note",
  follow_up: "Follow-up",
};

export function LeadManagement({
  isAdmin,
  employees,
}: {
  isAdmin: boolean;
  employees: TeamMember[];
}) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "all">("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [form, setForm] = useState(emptyLead);
  const [activity, setActivity] = useState({
    activityType: "call" as ActivityType,
    outcome: "",
    note: "",
    status: "contacted" as LeadStatus,
    nextFollowUpAt: "",
  });

  const activeEmployees = employees.filter((employee) => employee.status === "Active");

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/leads", { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        setNotice(result.error ?? "Unable to load leads.");
        return;
      }
      const result = await response.json();
      const next = Array.isArray(result) ? result : [];
      setLeads(next);
      setSelected((current) => next.find((lead) => lead.id === current?.id) ?? null);
    } catch {
      setNotice("Unable to load leads. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function enableCallAlerts() {
    const permission = await requestAttendanceNotificationPermission();
    setNotice(
      permission === "granted"
        ? "Call reminders are enabled on this device."
        : permission === "denied"
          ? "Notifications are blocked. Enable them in your browser or device settings."
          : "Notification permission was not granted.",
    );
  }

  const due = useMemo(() => leads.filter((lead) => isDue(lead.nextFollowUpAt) && !["won", "lost"].includes(lead.status)), [leads]);
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesSearch = !search || [lead.contactName, lead.companyName, lead.phone, lead.email, lead.city]
        .some((value) => value.toLowerCase().includes(search));
      return matchesSearch && (statusFilter === "all" || lead.status === statusFilter) &&
        (!isAdmin || assigneeFilter === "all" || lead.assignedToUserId === assigneeFilter);
    });
  }, [assigneeFilter, isAdmin, leads, query, statusFilter]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyLead, assignedToUserId: isAdmin ? activeEmployees[0]?.userId ?? "" : "" });
    setFormOpen(true);
  }
  function openEdit(lead: Lead) {
    setEditing(lead);
    setForm({
      contactName: lead.contactName, companyName: lead.companyName, phone: lead.phone, email: lead.email,
      city: lead.city, source: lead.source, status: lead.status, priority: lead.priority, notes: lead.notes,
      nextFollowUpAt: localDateTime(lead.nextFollowUpAt), assignedToUserId: lead.assignedToUserId,
    });
    setFormOpen(true);
  }
  function closeForm() { setFormOpen(false); setEditing(null); }

  async function submitLead(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = { ...form, nextFollowUpAt: apiDate(form.nextFollowUpAt) };
      const response = await fetch("/api/leads", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { id: editing.id, ...payload } : payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setNotice(result.error ?? "Unable to save lead."); return; }
      setNotice(editing ? "Lead updated." : "Lead added and assigned.");
      closeForm();
      await load();
    } finally { setBusy(false); }
  }

  function beginActivity(lead: Lead, type: ActivityType = "call") {
    setSelected(lead);
    setActivity({
      activityType: type,
      outcome: "",
      note: "",
      status: type === "call" && lead.status === "new" ? "contacted" : lead.status,
      nextFollowUpAt: localDateTime(lead.nextFollowUpAt),
    });
  }
  async function submitActivity(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      const response = await fetch("/api/leads", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          action: "activity", leadId: selected.id, ...activity, nextFollowUpAt: apiDate(activity.nextFollowUpAt),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setNotice(result.error ?? "Unable to save activity."); return; }
      setNotice(`${activityLabel[activity.activityType]} logged. Follow-up reminder updated.`);
      setSelected(null);
      await load();
    } finally { setBusy(false); }
  }
  async function remove(lead: Lead) {
    if (!window.confirm(`Delete the lead for ${lead.contactName}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const response = await fetch("/api/leads", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: lead.id }) });
      const result = await response.json().catch(() => ({}));
      setNotice(response.ok ? "Lead deleted." : (result.error ?? "Unable to delete lead."));
      if (response.ok) { setSelected(null); await load(); }
    } finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Sales workspace</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900">Lead management</h2>
          <p className="mt-1 text-sm text-slate-500">{isAdmin ? "Manage every lead, assignment, call, and follow-up." : "Work your assigned leads and keep every follow-up on track."}</p>
        </div>
        <div className="flex flex-wrap gap-2"><button onClick={enableCallAlerts} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"><Clock3 className="size-4" /> Enable call alerts</button><button onClick={openCreate} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"><Plus className="size-4" /> Add lead</button></div>
      </div>

      {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss message"><X className="size-4" /></button></div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric value={leads.length} label={isAdmin ? "All leads" : "My leads"} icon={UserRound} tone="blue" />
        <Metric value={due.length} label="Calls due now" icon={Clock3} tone="amber" />
        <Metric value={leads.filter((lead) => lead.status === "qualified").length} label="Qualified" icon={CheckCircle2} tone="violet" />
        <Metric value={leads.filter((lead) => lead.status === "won").length} label="Won" icon={CheckCircle2} tone="emerald" />
      </div>

      {due.length > 0 && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5"><div className="flex items-center gap-2 text-sm font-bold text-amber-900"><Clock3 className="size-4" /> {due.length} follow-up{due.length === 1 ? "" : "s"} due</div><div className="mt-3 flex flex-wrap gap-2">{due.slice(0, 6).map((lead) => <button key={lead.id} onClick={() => beginActivity(lead)} className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100">Call {lead.contactName}</button>)}</div></section>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[1fr_180px_180px_auto]">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, company, phone, email…" className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-500" />
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as LeadStatus | "all")} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="all">All stages</option>{statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select>
          {isAdmin ? <select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="all">All owners</option>{activeEmployees.map((employee) => <option key={employee.userId} value={employee.userId}>{employee.name ?? employee.email}</option>)}</select> : <div />}
          <button onClick={load} disabled={loading} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh</button>
        </div>
        <div className="mt-5 divide-y divide-slate-100">
          {visible.map((lead) => <LeadRow key={lead.id} lead={lead} isAdmin={isAdmin} onCall={() => beginActivity(lead)} onOpen={() => setSelected(lead)} onEdit={() => openEdit(lead)} onDelete={() => remove(lead)} />)}
          {!loading && !visible.length && <p className="py-12 text-center text-sm text-slate-400">No leads match these filters. Add a lead to get started.</p>}
          {loading && <p className="py-12 text-center text-sm text-slate-400">Loading leads…</p>}
        </div>
      </section>

      {formOpen && <LeadForm form={form} setForm={setForm} editing={editing} isAdmin={isAdmin} employees={activeEmployees} busy={busy} onClose={closeForm} onSubmit={submitLead} />}
      {selected && <ActivityDrawer lead={selected} isAdmin={isAdmin} activity={activity} setActivity={setActivity} busy={busy} onClose={() => setSelected(null)} onSubmit={submitActivity} onEdit={() => { setSelected(null); openEdit(selected); }} onDelete={() => remove(selected)} />}
    </div>
  );
}

function Metric({ value, label, icon: Icon, tone }: { value: number; label: string; icon: typeof Clock3; tone: string }) {
  const tones: Record<string, string> = { blue: "bg-blue-50 text-blue-600", amber: "bg-amber-50 text-amber-600", violet: "bg-violet-50 text-violet-600", emerald: "bg-emerald-50 text-emerald-600" };
  return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className={`grid size-9 place-items-center rounded-xl ${tones[tone]}`}><Icon className="size-4" /></div><p className="mt-4 text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-sm text-slate-500">{label}</p></div>;
}

function LeadRow({ lead, isAdmin, onCall, onOpen, onEdit, onDelete }: { lead: Lead; isAdmin: boolean; onCall: () => void; onOpen: () => void; onEdit: () => void; onDelete: () => void }) {
  return <article className="grid gap-4 py-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(180px,.8fr)_minmax(150px,.7fr)_auto] lg:items-center"><button onClick={onOpen} className="min-w-0 text-left"><div className="flex flex-wrap items-center gap-2"><p className="truncate font-bold text-slate-900">{lead.contactName}</p><StatusBadge value={lead.status} /><PriorityBadge value={lead.priority} /></div><p className="mt-1 truncate text-sm text-slate-500">{lead.companyName || "Individual"}{lead.city ? ` · ${lead.city}` : ""}</p><p className="mt-1 text-xs text-slate-400">{lead.phone || lead.email || "No contact details"}</p></button><div><p className={`text-sm font-bold ${isDue(lead.nextFollowUpAt) && !["won", "lost"].includes(lead.status) ? "text-amber-700" : "text-slate-700"}`}>{displayDate(lead.nextFollowUpAt)}</p><p className="mt-1 text-xs text-slate-400">Next follow-up</p></div><div><p className="text-sm font-semibold text-slate-700">{isAdmin ? lead.assignedToName : `${lead.activities.length} activit${lead.activities.length === 1 ? "y" : "ies"}`}</p><p className="mt-1 text-xs text-slate-400">{isAdmin ? "Owner" : "Activity history"}</p></div><div className="flex flex-wrap gap-2"><button onClick={onCall} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700"><Phone className="size-3.5" /> Log call</button><button onClick={onEdit} aria-label={`Edit ${lead.contactName}`} className="grid size-10 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><Pencil className="size-4" /></button>{isAdmin && <button onClick={onDelete} aria-label={`Delete ${lead.contactName}`} className="grid size-10 place-items-center rounded-lg border border-rose-100 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button>}</div></article>;
}

function StatusBadge({ value }: { value: LeadStatus }) { const colors: Record<LeadStatus, string> = { new: "bg-slate-100 text-slate-700", contacted: "bg-blue-50 text-blue-700", qualified: "bg-violet-50 text-violet-700", proposal: "bg-amber-50 text-amber-700", won: "bg-emerald-50 text-emerald-700", lost: "bg-rose-50 text-rose-700" }; return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${colors[value]}`}>{value}</span>; }
function PriorityBadge({ value }: { value: string }) { return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${value === "high" ? "bg-rose-50 text-rose-700" : value === "low" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-700"}`}>{value}</span>; }

function LeadForm({ form, setForm, editing, isAdmin, employees, busy, onClose, onSubmit }: { form: typeof emptyLead; setForm: (value: typeof emptyLead) => void; editing: Lead | null; isAdmin: boolean; employees: TeamMember[]; busy: boolean; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  const field = (key: keyof typeof emptyLead, value: string) => setForm({ ...form, [key]: value });
  return <Modal title={editing ? "Edit lead" : "Add lead"} onClose={onClose}><form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2"><label className="field">Contact name *<input required value={form.contactName} onChange={(e) => field("contactName", e.target.value)} /></label><label className="field">Company<input value={form.companyName} onChange={(e) => field("companyName", e.target.value)} /></label><label className="field">Phone<input type="tel" value={form.phone} onChange={(e) => field("phone", e.target.value)} /></label><label className="field">Email<input type="email" value={form.email} onChange={(e) => field("email", e.target.value)} /></label><label className="field">City<input value={form.city} onChange={(e) => field("city", e.target.value)} /></label><label className="field">Source<input value={form.source} onChange={(e) => field("source", e.target.value)} placeholder="Referral, website, walk-in…" /></label><label className="field">Stage<select value={form.status} onChange={(e) => field("status", e.target.value)}>{statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select></label><label className="field">Priority<select value={form.priority} onChange={(e) => field("priority", e.target.value)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>{isAdmin && <label className="field sm:col-span-2">Assign to *<select required value={form.assignedToUserId} onChange={(e) => field("assignedToUserId", e.target.value)}><option value="">Choose employee</option>{employees.map((employee) => <option key={employee.userId} value={employee.userId}>{employee.name ?? employee.email}</option>)}</select></label>}<label className="field sm:col-span-2">Next call reminder<input type="datetime-local" value={form.nextFollowUpAt} onChange={(e) => field("nextFollowUpAt", e.target.value)} /><span className="mt-1 text-xs font-normal text-slate-400">The lead appears in the due-call queue at this time.</span></label><label className="field sm:col-span-2">Notes<textarea rows={3} value={form.notes} onChange={(e) => field("notes", e.target.value)} /></label><div className="flex justify-end gap-3 sm:col-span-2"><button type="button" onClick={onClose} className="button-secondary">Cancel</button><button disabled={busy} className="button-primary">{busy ? "Saving…" : editing ? "Save changes" : "Create lead"}</button></div></form></Modal>;
}

function ActivityDrawer({ lead, isAdmin, activity, setActivity, busy, onClose, onSubmit, onEdit, onDelete }: { lead: Lead; isAdmin: boolean; activity: { activityType: ActivityType; outcome: string; note: string; status: LeadStatus; nextFollowUpAt: string }; setActivity: (value: { activityType: ActivityType; outcome: string; note: string; status: LeadStatus; nextFollowUpAt: string }) => void; busy: boolean; onClose: () => void; onSubmit: (event: FormEvent) => void; onEdit: () => void; onDelete: () => void }) {
  const set = (key: keyof typeof activity, value: string) => setActivity({ ...activity, [key]: value } as typeof activity);
  return <Modal title={lead.contactName} onClose={onClose} wide><div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4"><StatusBadge value={lead.status} /><PriorityBadge value={lead.priority} /><span className="text-sm text-slate-500">{lead.companyName || "Individual"}</span><div className="ml-auto flex gap-2"><button onClick={onEdit} className="button-secondary inline-flex items-center gap-1"><Pencil className="size-3.5" /> Edit</button>{isAdmin && <button onClick={onDelete} className="button-danger"><Trash2 className="size-3.5" /> Delete</button>}</div></div><div className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2"><a href={lead.phone ? `tel:${lead.phone}` : undefined} className="inline-flex items-center gap-2 font-semibold text-blue-700"><Phone className="size-4" />{lead.phone || "No phone number"}</a><a href={lead.email ? `mailto:${lead.email}` : undefined} className="inline-flex items-center gap-2 font-semibold text-blue-700"><Mail className="size-4" />{lead.email || "No email address"}</a><p className="inline-flex items-center gap-2 text-slate-600"><CalendarDays className="size-4" />{displayDate(lead.nextFollowUpAt)}</p><p className="text-slate-500">Owner: {lead.assignedToName}</p></div>{lead.notes && <p className="mt-4 rounded-xl border border-slate-100 p-3 text-sm text-slate-600">{lead.notes}</p>}<form onSubmit={onSubmit} className="mt-5 rounded-2xl border border-blue-100 bg-blue-50 p-4"><p className="font-bold text-slate-900">Log interaction</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="field">Activity<select value={activity.activityType} onChange={(e) => set("activityType", e.target.value)}><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="follow_up">Follow-up</option><option value="note">Note</option></select></label><label className="field">Move to stage<select value={activity.status} onChange={(e) => set("status", e.target.value)}>{statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select></label><label className="field sm:col-span-2">Outcome<input value={activity.outcome} onChange={(e) => set("outcome", e.target.value)} placeholder="e.g. Interested, asked for proposal…" /></label><label className="field sm:col-span-2">Next call reminder<input type="datetime-local" value={activity.nextFollowUpAt} onChange={(e) => set("nextFollowUpAt", e.target.value)} /></label><label className="field sm:col-span-2">Notes<textarea rows={3} value={activity.note} onChange={(e) => set("note", e.target.value)} placeholder="What happened on this call?" /></label></div><div className="mt-4 flex justify-end"><button disabled={busy} className="button-primary">{busy ? "Saving…" : "Save activity & reminder"}</button></div></form><section className="mt-6"><p className="font-bold text-slate-900">Timeline</p><div className="mt-3 space-y-3">{lead.activities.map((item) => <article key={item.id} className="rounded-xl border border-slate-100 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-800">{item.activityType === "call" ? <Phone className="size-3.5" /> : item.activityType === "email" ? <Mail className="size-3.5" /> : item.activityType === "whatsapp" ? <MessageCircle className="size-3.5" /> : <StickyNote className="size-3.5" />}{activityLabel[item.activityType]}</span><time className="text-xs text-slate-400">{displayDate(item.createdAt)}</time></div>{item.outcome && <p className="mt-2 text-sm font-semibold text-slate-700">{item.outcome}</p>}{item.note && <p className="mt-1 text-sm text-slate-500">{item.note}</p>}<p className="mt-2 text-xs text-slate-400">by {item.userName}{item.nextFollowUpAt ? ` · Follow-up ${displayDate(item.nextFollowUpAt)}` : ""}</p></article>)}{!lead.activities.length && <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-400">No interactions logged yet.</p>}</div></section></Modal>;
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) { return <div className="fixed inset-0 z-50 grid place-items-end bg-slate-950/40 p-0 sm:place-items-center sm:p-6"><div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 ${wide ? "sm:max-w-3xl" : "sm:max-w-xl"}`}><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900">{title}</h2><button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="size-5" /></button></div>{children}</div></div>; }
