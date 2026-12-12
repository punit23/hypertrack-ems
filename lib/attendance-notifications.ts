'use client'

import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { formatDateKey, isWorkingDayKey } from '@/lib/holidays'
import { buildLocalDateTime, DEFAULT_WORK_END_TIME, DEFAULT_WORK_START_TIME, formatWorkTime12h } from '@/lib/work-schedule'
import { registerPushDevice } from '@/lib/push-client'

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported'

export type ReminderStatus = {
  permission: NotificationPermissionState
  missedCheckIn: boolean
  missedCheckOut: boolean
  isWorkingDay: boolean
}

const CHANNEL_ID = 'attendance-reminders'
const REMINDER_ID_MIN = 1000
const REMINDER_ID_MAX = 2999
let webPushRegistrationAttempted = false

function storageKey(kind: 'checkin' | 'checkout', dateKey: string, scheduleTime: string) {
  return `frontcrewtrack_reminder_${kind}_${dateKey}_${scheduleTime}`
}

function wasNotified(kind: 'checkin' | 'checkout', dateKey: string, scheduleTime: string): boolean {
  try {
    return window.localStorage.getItem(storageKey(kind, dateKey, scheduleTime)) === '1'
  } catch {
    return false
  }
}

function markNotified(kind: 'checkin' | 'checkout', dateKey: string, scheduleTime: string) {
  try {
    window.localStorage.setItem(storageKey(kind, dateKey, scheduleTime), '1')
  } catch {
    // Ignore storage errors in private browsing modes.
  }
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    const existing = await navigator.serviceWorker.getRegistration('/sw.js')
    if (existing) return existing
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    return null
  }
}

async function ensureNativeChannel() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return
  await LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: 'Attendance reminders',
    description: 'Check-in and check-out reminders for your scheduled shift.',
    importance: 4,
    visibility: 1,
    vibration: true,
  }).catch(() => undefined)
}

/** Read current notification permission across web and native Capacitor apps. */
export async function getAttendanceNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported'
  if (Capacitor.isNativePlatform()) {
    try {
      const status = await LocalNotifications.checkPermissions()
      if (status.display === 'granted') return 'granted'
      if (status.display === 'denied') return 'denied'
      return 'default'
    } catch {
      return 'unsupported'
    }
  }
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}

/** Request notification permission and initialize the delivery channel / service worker. */
export async function requestAttendanceNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported'
  if (Capacitor.isNativePlatform()) {
    try {
      await ensureNativeChannel()
      const status = await LocalNotifications.requestPermissions()
      if (status.display === 'granted') {
        await registerPushDevice()
        return 'granted'
      }
      if (status.display === 'denied') return 'denied'
      return 'default'
    } catch {
      return 'unsupported'
    }
  }
  if (!('Notification' in window)) return 'unsupported'
  await ensureServiceWorkerRegistration()
  const result = await Notification.requestPermission()
  if (result === 'granted') await registerPushDevice()
  return result
}

async function showWebNotification(title: string, body: string, tag: string) {
  const registration = await ensureServiceWorkerRegistration()
  if (registration) {
    await registration.showNotification(title, {
      body,
      tag,
      icon: '/icon-light-32x32.png',
      badge: '/icon-light-32x32.png',
    })
    return
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body, tag })
  }
}

function upcomingWorkingDates(fromDate: Date, count: number): string[] {
  const keys: string[] = []
  const cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 12)
  for (let offset = 0; offset < 21 && keys.length < count; offset += 1) {
    const key = formatDateKey(cursor)
    if (isWorkingDayKey(key)) keys.push(key)
    cursor.setDate(cursor.getDate() + 1)
  }
  return keys
}

async function syncNativeReminders(params: {
  workStartTime: string
  workEndTime: string
  hasCheckedInToday: boolean
  hasCheckedOutToday: boolean
  now: Date
}) {
  await ensureNativeChannel()
  const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] }))
  const reminderIds = pending.notifications
    .filter((item) => item.id >= REMINDER_ID_MIN && item.id <= REMINDER_ID_MAX)
    .map((item) => ({ id: item.id }))
  if (reminderIds.length) {
    await LocalNotifications.cancel({ notifications: reminderIds }).catch(() => undefined)
  }

  const todayKey = formatDateKey(params.now)
  const workingKeys = upcomingWorkingDates(params.now, 7)
  const notifications: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = []

  workingKeys.forEach((dateKey, index) => {
    const isToday = dateKey === todayKey
    const startAt = buildLocalDateTime(dateKey, params.workStartTime)
    const endAt = buildLocalDateTime(dateKey, params.workEndTime)

    if (!isToday || !params.hasCheckedInToday) {
      let fireAt: Date | null = null
      if (startAt.getTime() > params.now.getTime()) {
        fireAt = startAt
      } else if (isToday && !params.hasCheckedInToday && !wasNotified('checkin', todayKey, params.workStartTime)) {
        fireAt = new Date(params.now.getTime() + 1500)
        markNotified('checkin', todayKey, params.workStartTime)
      }
      if (fireAt) {
        notifications.push({
          id: 1000 + index,
          title: isToday && startAt.getTime() <= params.now.getTime() ? 'Missed check-in reminder' : 'Check-in reminder',
          body: `Your shift starts at ${formatWorkTime12h(params.workStartTime)}. Please mark your check-in in FrontCrewTrack.`,
          channelId: CHANNEL_ID,
          schedule: { at: fireAt, allowWhileIdle: true },
        })
      }
    }

    if (!isToday || !params.hasCheckedOutToday) {
      let fireAt: Date | null = null
      if (endAt.getTime() > params.now.getTime()) {
        fireAt = endAt
      } else if (isToday && params.hasCheckedInToday && !params.hasCheckedOutToday && !wasNotified('checkout', todayKey, params.workEndTime)) {
        fireAt = new Date(params.now.getTime() + 2000)
        markNotified('checkout', todayKey, params.workEndTime)
      }
      if (fireAt) {
        notifications.push({
          id: 2000 + index,
          title: isToday && endAt.getTime() <= params.now.getTime() ? 'Missed check-out reminder' : 'Check-out reminder',
          body: `Your shift ends at ${formatWorkTime12h(params.workEndTime)}. Remember to mark your check-out in FrontCrewTrack.`,
          channelId: CHANNEL_ID,
          schedule: { at: fireAt, allowWhileIdle: true },
        })
      }
    }
  })

  if (notifications.length) {
    await LocalNotifications.schedule({ notifications }).catch(() => undefined)
  }
}

/**
 * Evaluate missed check-in/check-out status and trigger or schedule push notifications
 * for both web browsers (Service Worker / Notification API) and Capacitor Android.
 */
export async function syncAttendanceReminders(params: {
  workStartTime?: string | null
  workEndTime?: string | null
  hasCheckedInToday: boolean
  hasCheckedOutToday: boolean
  nowMs?: number
}): Promise<ReminderStatus> {
  const workStartTime = params.workStartTime || DEFAULT_WORK_START_TIME
  const workEndTime = params.workEndTime || DEFAULT_WORK_END_TIME
  const now = new Date(params.nowMs ?? Date.now())
  const todayKey = formatDateKey(now)
  const isWorkingDay = isWorkingDayKey(todayKey)

  const startAt = buildLocalDateTime(todayKey, workStartTime)
  const endAt = buildLocalDateTime(todayKey, workEndTime)
  const missedCheckIn = isWorkingDay && !params.hasCheckedInToday && now.getTime() >= startAt.getTime()
  const missedCheckOut = isWorkingDay && params.hasCheckedInToday && !params.hasCheckedOutToday && now.getTime() >= endAt.getTime()

  const permission = await getAttendanceNotificationPermission()
  if (permission === 'granted') {
    // A prior permission grant survives page reloads, but the FCM foreground
    // listener does not. Reconnect it once per loaded web app.
    if (!Capacitor.isNativePlatform() && !webPushRegistrationAttempted) {
      webPushRegistrationAttempted = true
      await registerPushDevice()
    }
    if (Capacitor.isNativePlatform()) {
      await syncNativeReminders({
        workStartTime,
        workEndTime,
        hasCheckedInToday: params.hasCheckedInToday,
        hasCheckedOutToday: params.hasCheckedOutToday,
        now,
      })
    } else {
      if (missedCheckIn && !wasNotified('checkin', todayKey, workStartTime)) {
        markNotified('checkin', todayKey, workStartTime)
        await showWebNotification(
          'Missed check-in reminder',
          `Your shift started at ${formatWorkTime12h(workStartTime)}. Please mark your check-in in FrontCrewTrack.`,
          `frontcrewtrack-checkin-${todayKey}`
        ).catch(() => undefined)
      }
      if (missedCheckOut && !wasNotified('checkout', todayKey, workEndTime)) {
        markNotified('checkout', todayKey, workEndTime)
        await showWebNotification(
          'Missed check-out reminder',
          `Your shift ended at ${formatWorkTime12h(workEndTime)}. Remember to mark your check-out in FrontCrewTrack.`,
          `frontcrewtrack-checkout-${todayKey}`
        ).catch(() => undefined)
      }
    }
  }

  return { permission, missedCheckIn, missedCheckOut, isWorkingDay }
}
