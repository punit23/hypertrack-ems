'use client'

import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { FirebaseMessaging } from '@capacitor-firebase/messaging'
import { registerFirebaseWebPush } from '@/lib/firebase'

let tokenListenerInstalled = false
let nativeNotificationListenersInstalled = false
let channelsInitialized = false

async function saveDeviceToken(token: string, platform: 'web' | 'android') {
  const response = await fetch('/api/notifications/device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, platform }),
  })
  if (!response.ok) throw new Error(`Device-token registration failed (${response.status})`)
}

/** Ensure Android notification channels exist before FCM or scheduled reminders arrive. */
export async function ensureAndroidNotificationChannels() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android' || channelsInitialized) return
  channelsInitialized = true
  await Promise.all([
    LocalNotifications.createChannel({
      id: 'attendance-reminders',
      name: 'Attendance reminders',
      description: 'Check-in and check-out reminders for your scheduled shift.',
      importance: 4,
      visibility: 1,
      vibration: true,
    }),
    LocalNotifications.createChannel({
      id: 'lead-reminders',
      name: 'Lead & call reminders',
      description: 'New lead assignments and scheduled follow-up call reminders.',
      importance: 4,
      visibility: 1,
      vibration: true,
    }),
  ]).catch(() => {
    channelsInitialized = false
  })
}

function handleNotificationRoute(url: unknown) {
  if (typeof window === 'undefined' || typeof url !== 'string' || !url.startsWith('/')) return
  try {
    const target = new URL(url, window.location.origin)
    if (target.origin !== window.location.origin) return
    const targetModule = target.searchParams.get('module')
    if (targetModule) {
      window.dispatchEvent(new CustomEvent('frontcrew:navigate', { detail: { module: targetModule } }))
      return
    }
    window.location.href = target.pathname + target.search
  } catch {
    // Ignore malformed notification URLs.
  }
}

async function installNativeNotificationListeners() {
  if (!Capacitor.isNativePlatform() || nativeNotificationListenersInstalled) return
  nativeNotificationListenersInstalled = true

  await ensureAndroidNotificationChannels()

  await FirebaseMessaging.addListener('notificationReceived', async (event) => {
    const title = event.notification?.title ?? 'FrontCrewEMS'
    const body = event.notification?.body ?? ''
    const data = event.notification?.data as Record<string, unknown> | undefined
    const url = typeof data?.url === 'string' ? data.url : '/?module=leads'
    const channelId = url.includes('module=leads') ? 'lead-reminders' : 'attendance-reminders'
    const id = 4000 + Math.floor(Date.now() % 900_000)
    await LocalNotifications.schedule({
      notifications: [
        {
          id,
          title,
          body,
          channelId,
          extra: { url },
          schedule: { at: new Date(Date.now() + 250), allowWhileIdle: true },
        },
      ],
    }).catch(() => undefined)
  }).catch(() => undefined)

  await FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
    const data = event.notification?.data as Record<string, unknown> | undefined
    handleNotificationRoute(data?.url)
  }).catch(() => undefined)

  await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const extra = event.notification?.extra as Record<string, unknown> | undefined
    handleNotificationRoute(extra?.url)
  }).catch(() => undefined)
}

/** Ask for permission, register this device with FCM, and attach it to the signed-in user. */
export async function registerPushDevice(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      await installNativeNotificationListeners()
      const permission = await FirebaseMessaging.requestPermissions()
      if (permission.receive !== 'granted') return false

      const { token } = await FirebaseMessaging.getToken()
      await saveDeviceToken(token, 'android')
      if (!tokenListenerInstalled) {
        tokenListenerInstalled = true
        await FirebaseMessaging.addListener('tokenReceived', ({ token: refreshedToken }) => saveDeviceToken(refreshedToken, 'android'))
      }
      return true
    }

    const token = await registerFirebaseWebPush()
    if (!token) return false
    await saveDeviceToken(token, 'web')
    return true
  } catch (error) {
    console.error('[push] device registration failed', error)
    return false
  }
}

/** Register FCM automatically on startup when notification permission is already granted. */
export async function syncPushRegistrationIfPermitted(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  try {
    if (Capacitor.isNativePlatform()) {
      await installNativeNotificationListeners()
      const permission = await FirebaseMessaging.checkPermissions()
      if (permission.receive !== 'granted') return false
      return registerPushDevice()
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      return registerPushDevice()
    }
    return false
  } catch {
    return false
  }
}
