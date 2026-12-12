'use client'

import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { getAttendanceNotificationPermission } from '@/lib/attendance-notifications'
import { ensureAndroidNotificationChannels } from '@/lib/push-client'

const LEAD_CHANNEL_ID = 'lead-reminders'
const LEAD_REMINDER_ID_MIN = 3000
const LEAD_REMINDER_ID_MAX = 3999
const OPEN_STAGES = new Set(['new', 'contacted', 'qualified', 'proposal'])

export type LeadReminderCandidate = {
  id: number
  contactName: string
  companyName?: string | null
  status: string
  nextFollowUpAt: string | null
}

function leadStorageKey(leadId: number, followUpIso: string) {
  return `frontcrew_lead_due_${leadId}_${followUpIso}`
}

function wasLeadNotified(leadId: number, followUpIso: string) {
  try {
    return window.localStorage.getItem(leadStorageKey(leadId, followUpIso)) === '1'
  } catch {
    return false
  }
}

function markLeadNotified(leadId: number, followUpIso: string) {
  try {
    window.localStorage.setItem(leadStorageKey(leadId, followUpIso), '1')
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

async function showWebLeadReminder(title: string, body: string, tag: string) {
  if ('serviceWorker' in navigator) {
    try {
      const registration =
        (await navigator.serviceWorker.getRegistration('/sw.js')) ??
        (await navigator.serviceWorker.register('/sw.js', { scope: '/' }))
      await registration.showNotification(title, {
        body,
        tag,
        icon: '/icon-light-32x32.png',
        badge: '/icon-light-32x32.png',
        data: { url: '/?module=leads' },
      })
      return
    } catch {
      // Fall back to standard Notification API below.
    }
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, tag })
  }
}

/**
 * Schedule native Android local call reminders for upcoming follow-ups and
 * surface due reminders on web browsers when notification permission is granted.
 */
export async function syncLeadReminders(leads: LeadReminderCandidate[], nowMs = Date.now()) {
  const permission = await getAttendanceNotificationPermission()
  if (permission !== 'granted') return permission

  const activeWithFollowUp = leads
    .filter((lead) => OPEN_STAGES.has(lead.status) && lead.nextFollowUpAt)
    .map((lead) => ({ ...lead, followUpMs: new Date(lead.nextFollowUpAt!).getTime() }))
    .filter((lead) => !Number.isNaN(lead.followUpMs))
    .sort((a, b) => a.followUpMs - b.followUpMs)

  if (Capacitor.isNativePlatform()) {
    await ensureAndroidNotificationChannels()
    const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] }))
    const existingIds = pending.notifications
      .filter((item) => item.id >= LEAD_REMINDER_ID_MIN && item.id <= LEAD_REMINDER_ID_MAX)
      .map((item) => ({ id: item.id }))
    if (existingIds.length) {
      await LocalNotifications.cancel({ notifications: existingIds }).catch(() => undefined)
    }

    const notifications: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = []
    let nextId = LEAD_REMINDER_ID_MIN

    for (const lead of activeWithFollowUp) {
      if (nextId > LEAD_REMINDER_ID_MAX) break
      const body = `Call ${lead.contactName}${lead.companyName ? ` (${lead.companyName})` : ''}.`

      if (lead.followUpMs > nowMs) {
        notifications.push({
          id: nextId++,
          title: 'Lead call reminder',
          body,
          channelId: LEAD_CHANNEL_ID,
          extra: { url: '/?module=leads', leadId: lead.id },
          schedule: { at: new Date(lead.followUpMs), allowWhileIdle: true },
        })
      } else if (nowMs - lead.followUpMs <= 2 * 60 * 60_000 && !wasLeadNotified(lead.id, lead.nextFollowUpAt!)) {
        markLeadNotified(lead.id, lead.nextFollowUpAt!)
        notifications.push({
          id: nextId++,
          title: 'Lead follow-up due',
          body,
          channelId: LEAD_CHANNEL_ID,
          extra: { url: '/?module=leads', leadId: lead.id },
          schedule: { at: new Date(nowMs + 1500), allowWhileIdle: true },
        })
      }
    }

    if (notifications.length) {
      await LocalNotifications.schedule({ notifications }).catch(() => undefined)
    }
    return permission
  }

  for (const lead of activeWithFollowUp) {
    if (lead.followUpMs <= nowMs && nowMs - lead.followUpMs <= 12 * 60 * 60_000 && !wasLeadNotified(lead.id, lead.nextFollowUpAt!)) {
      markLeadNotified(lead.id, lead.nextFollowUpAt!)
      await showWebLeadReminder(
        'Lead follow-up due',
        `Call ${lead.contactName}${lead.companyName ? ` (${lead.companyName})` : ''}.`,
        `frontcrew-lead-${lead.id}-${lead.nextFollowUpAt}`,
      ).catch(() => undefined)
    }
  }

  return permission
}
