import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.FrontCrew.FrontCrewEMS',
  appName: 'FrontCrewEMS',
  webDir: 'android-web',
  server: {
    url: 'https://frontcrewems.vercel.app',
    cleartext: false,
    allowNavigation: ['frontcrewems.vercel.app'],
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#2563EB',
    },
  },
}

export default config
