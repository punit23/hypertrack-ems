"use client";

import { useState } from "react";
import { Check, LoaderCircle, Send, X } from "lucide-react";

export type LeaveRequest = {
  id: number;
  startDate: string;
  endDate: string;
  leaveType: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  adminComment: string | null;
  createdAt: string;
  employeeName?: string;
  employeeEmail?: string;
  employeeCode?: string;
  department?: string;
};

const badge = (status: LeaveRequest["status"]) =>
  status === "approved"
    ? "bg-emerald-100 text-emerald-700"
    : status === "declined"
      ? "bg-rose-100 text-rose-700"
      : "bg-amber-100 text-amber-700";

export function LeaveManagement({
  isAdmin,
  requests,
  onApply,
  onReview,
  busy,
  notice,
}: {
  isAdmin: boolean;
  requests: LeaveRequest[];
  onApply: (payload: {
    startDate: string;
    endDate: string;
    leaveType: string;
    reason: string;
  }) => Promise<boolean>;
  onReview: (
    id: number,
    status: "approved" | "declined",
    adminComment: string,
  ) => Promise<void>;
  busy: boolean;
  notice: string;
}) {
  const [form, setForm] = useState({
    startDate: "",
    endDate: "",
    leaveType: "Annual",
    reason: "",
  });
  const [comments, setComments] = useState<Record<number, string>>({});
  async function apply(event: React.FormEvent) {
    event.preventDefault();
    if (await onApply(form))
      setForm({ startDate: "", endDate: "", leaveType: "Annual", reason: "" });
  }
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
      {!isAdmin && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">
              Apply for leave
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Your request is sent to every super admin for review.
            </p>
          </div>
          <form onSubmit={apply} aria-busy={busy} className="grid gap-4">
            <fieldset disabled={busy} className="contents">
            <label className="text-sm font-semibold text-slate-700">
              Leave type
              <select
                value={form.leaveType}
                onChange={(e) =>
                  setForm({ ...form, leaveType: e.target.value })
                }
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"
              >
                <option>Annual</option>
                <option>Sick</option>
                <option>Casual</option>
                <option>Unpaid</option>
                <option>Other</option>
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-slate-700">
                From
                <input
                  required
                  type="date"
                  value={form.startDate}
                  onChange={(e) =>
                    setForm({ ...form, startDate: e.target.value })
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                />
              </label>
              <label className="text-sm font-semibold text-slate-700">
                To
                <input
                  required
                  min={form.startDate || undefined}
                  type="date"
                  value={form.endDate}
                  onChange={(e) =>
                    setForm({ ...form, endDate: e.target.value })
                  }
                  className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                />
              </label>
            </div>
            <label className="text-sm font-semibold text-slate-700">
              Reason
              <textarea
                value={form.reason}
                maxLength={1000}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Optional details for your approver"
                className="mt-2 min-h-24 w-full rounded-xl border border-slate-200 px-3 py-2.5"
              />
            </label>
            </fieldset>
            <button
              disabled={busy}
              aria-busy={busy}
              className="inline-flex w-fit items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-50"
            >
              {busy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Send className="size-4" />}
              {busy ? "Submitting…" : "Submit application"}
            </button>
            {busy && <p role="status" aria-live="polite" className="-mt-2 text-xs font-medium text-slate-500">Sending your leave application…</p>}
          </form>
        </section>
      )}
      <section
        className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${isAdmin ? "xl:col-span-2" : ""}`}
      >
        <div className="mb-5">
          <h2 className="text-lg font-bold text-slate-900">
            {isAdmin ? "Leave requests" : "My leave requests"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin
              ? "Approve or decline pending employee applications."
              : "Review the status of applications you have submitted."}
          </p>
        </div>
        {notice && (
          <p
            role="status"
            className="mb-4 rounded-xl bg-blue-50 px-4 py-3 text-sm font-medium text-blue-700"
          >
            {notice}
          </p>
        )}
        <div className="space-y-3">
          {requests.map((request) => (
            <article
              key={request.id}
              className="rounded-2xl border border-slate-100 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-800">
                    {isAdmin ? request.employeeName : request.leaveType}{" "}
                    {isAdmin && (
                      <span className="font-normal text-slate-500">
                        · {request.leaveType} leave
                      </span>
                    )}
                  </p>
                  {isAdmin && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {request.employeeCode} · {request.department} ·{" "}
                      {request.employeeEmail}
                    </p>
                  )}
                  <p className="mt-2 text-sm text-slate-600">
                    <span className="font-semibold">{request.startDate}</span>{" "}
                    to <span className="font-semibold">{request.endDate}</span>
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${badge(request.status)}`}
                >
                  {request.status}
                </span>
              </div>
              {request.reason && (
                <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
                  {request.reason}
                </p>
              )}
              {request.adminComment && (
                <p className="mt-2 text-sm text-slate-500">
                  <span className="font-semibold">Admin note:</span>{" "}
                  {request.adminComment}
                </p>
              )}
              {isAdmin && request.status === "pending" && (
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    disabled={busy}
                    value={comments[request.id] ?? ""}
                    maxLength={1000}
                    onChange={(e) =>
                      setComments({ ...comments, [request.id]: e.target.value })
                    }
                    placeholder="Optional note or decline reason"
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:cursor-wait disabled:bg-slate-50"
                  />
                  <button
                    disabled={busy}
                    onClick={() =>
                      onReview(
                        request.id,
                        "approved",
                        comments[request.id] ?? "",
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {busy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check className="size-4" />}
                    {busy ? "Updating…" : "Approve"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      onReview(
                        request.id,
                        "declined",
                        comments[request.id] ?? "",
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {busy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <X className="size-4" />}
                    {busy ? "Updating…" : "Decline"}
                  </button>
                </div>
              )}
            </article>
          ))}
          {!requests.length && (
            <p className="rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
              No leave requests yet.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
