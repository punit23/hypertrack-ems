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

const firebaseWebConfig = {
  apiKey: 'AIzaSyB0UglgHBCcEIQZII2u09pw7p2hvbV0mdU',
  authDomain: 'frontcrewems.firebaseapp.com',
  projectId: 'frontcrewems',
  storageBucket: 'frontcrewems.firebasestorage.app',
  messagingSenderId: '974022227854',
  appId: '1:974022227854:web:86f31d4bf40db47f2156df',
}

if (!firebaseWebConfig.apiKey.startsWith('REPLACE_WITH_') && !firebaseWebConfig.appId.startsWith('REPLACE_WITH_')) {
  firebase.initializeApp(firebaseWebConfig)
  firebase.messaging()
}
