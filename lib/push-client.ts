'use client'

import { Capacitor } from '@capacitor/core'
import { FirebaseMessaging } from '@capacitor-firebase/messaging'
import { registerFirebaseWebPush } from '@/lib/firebase'

let tokenListenerInstalled = false

async function saveDeviceToken(token: string, platform: 'web' | 'android') {
  const response = await fetch('/api/notifications/device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, platform }),
  })
  if (!response.ok) throw new Error(`Device-token registration failed (${response.status})`)
}

/** Ask for permission, register this device with FCM, and attach it to the signed-in user. */
export async function registerPushDevice(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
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
