import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics'

let foregroundMessageListenerInstalled = false

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? 'AIzaSyB0UglgHBCcEIQZII2u09pw7p2hvbV0mdU',
  authDomain: 'frontcrewems.firebaseapp.com',
  projectId: 'frontcrewems',
  storageBucket: 'frontcrewems.firebasestorage.app',
  messagingSenderId: '974022227854',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '1:974022227854:web:86f31d4bf40db47f2156df',
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ?? 'G-F7FBGL9KKL',
}

const webPushVapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ?? 'BCqTU-EtW256t8jeA65W9u_1NhNV7Y3knmCD9tXV_2_TglOB_uKiz2laVbceIlO3OcZbrWC9YRB2_nzbC7W49tU'

const hasFirebaseWebConfig =
  !firebaseConfig.apiKey.startsWith('REPLACE_WITH_') &&
  !firebaseConfig.appId.startsWith('REPLACE_WITH_')

export const firebaseApp = hasFirebaseWebConfig
  ? (getApps().length ? getApp() : initializeApp(firebaseConfig))
  : null

/** Initialize Google Analytics only where it is supported (the browser). */
export async function initializeFirebaseAnalytics(): Promise<Analytics | null> {
  if (!firebaseApp || !firebaseConfig.measurementId || typeof window === 'undefined' || !(await isSupported())) return null

  return getAnalytics(firebaseApp)
}

/** Register the web app with FCM and return its device token. */
export async function registerFirebaseWebPush(): Promise<string | null> {
  if (
    !firebaseApp ||
    webPushVapidKey.startsWith('REPLACE_WITH_') ||
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return null
  }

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
