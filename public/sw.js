self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const message = event.notification.data?.FCM_MSG
  const requestedUrl = event.notification.data?.url || message?.data?.url || message?.fcmOptions?.link || '/'
  const resolvedUrl = new URL(requestedUrl, self.location.origin)
  const targetUrl = resolvedUrl.origin === self.location.origin ? resolvedUrl.href : self.location.origin + '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === targetUrl && 'focus' in client) return client.focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl)
    })
  )
})
self.importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js')
self.importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js')

firebase.initializeApp({
  apiKey: 'AIzaSyB022toISbmRbh7US248Goyegb5uAdj9Z0',
  authDomain: 'hypertrack-ems.firebaseapp.com',
  projectId: 'hypertrack-ems',
  storageBucket: 'hypertrack-ems.firebasestorage.app',
  messagingSenderId: '612716976559',
  appId: '1:612716976559:web:60adef3bd8daaf56c8375a',
})

firebase.messaging()
