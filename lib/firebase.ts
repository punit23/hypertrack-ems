import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics'

let foregroundMessageListenerInstalled = false

const firebaseConfig = {
  apiKey: 'AIzaSyB022toISbmRbh7US248Goyegb5uAdj9Z0',
  authDomain: 'hypertrack-ems.firebaseapp.com',
  projectId: 'hypertrack-ems',
  storageBucket: 'hypertrack-ems.firebasestorage.app',
  messagingSenderId: '612716976559',
  appId: '1:612716976559:web:60adef3bd8daaf56c8375a',
  measurementId: 'G-53MS08WZLB',
}

const webPushVapidKey = 'BC8WOg0eE1diUBJXdgLNb6-u2alTOQmVjLAQc7mqQ7nwn5aXdqYdZy7E73Kpy94GvLP7Yss_cBIgm11KRGf5q-c'

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig)

/** Initialize Google Analytics only where it is supported (the browser). */
export async function initializeFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined' || !(await isSupported())) return null

  return getAnalytics(firebaseApp)
}

/** Register the web app with FCM and return its device token. */
export async function registerFirebaseWebPush(): Promise<string | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null

  const { getMessaging, getToken, isSupported, onMessage } = await import('firebase/messaging')
  if (!(await isSupported())) return null

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  const messaging = getMessaging(firebaseApp)

  // FCM only displays notification payloads automatically while the app is in
  // the background. Surface foreground messages through the same service worker.
  if (!foregroundMessageListenerInstalled) {
    foregroundMessageListenerInstalled = true
    onMessage(messaging, (payload) => {
      const title = payload.notification?.title ?? 'FrontCrewTrack'
      const body = payload.notification?.body ?? ''
      const url = payload.data?.url ?? '/'
      registration.showNotification(title, {
        body,
        icon: '/icon-light-32x32.png',
        badge: '/icon-light-32x32.png',
        data: { url },
      }).catch((error) => console.error('[push] could not display foreground notification', error))
    })
  }

  return getToken(messaging, {
    vapidKey: webPushVapidKey,
    serviceWorkerRegistration: registration,
  })
}
