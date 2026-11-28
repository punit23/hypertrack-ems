import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.geoattend.app',
  appName: 'HyperTrackEMS',
  webDir: 'android-web',
  server: {
    url: 'https://hypertrack-attendance.vercel.app',
    cleartext: false,
    allowNavigation: ['hypertrack-attendance.vercel.app'],
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#2563EB',
    },
  },
}

export default config
