import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.geoattend.app',
  appName: 'HyperTrack EMS',
  webDir: 'android-web',
  server: {
    url: 'https://hypertrack-ems.vercel.app',
    cleartext: false,
    allowNavigation: ['hypertrack-ems.vercel.app'],
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#2563EB',
    },
  },
}

export default config
