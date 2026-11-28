import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'

const customProductionUrl = 'https://hypertrack-ems.vercel.app'

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() || process.env.AUTH_SECRET?.trim()

  return betterAuth({
    database: pool,
    ...(secret ? { secret } : {}),
    baseURL:
      process.env.BETTER_AUTH_URL ??
      (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : process.env.NODE_ENV === 'production'
              ? customProductionUrl
              : process.env.V0_RUNTIME_URL),
    emailAndPassword: { enabled: true, autoSignIn: true },
    trustedOrigins: [
      ...(process.env.NODE_ENV === 'development'
        ? [
            'http://localhost:3000',
            ...(['V0_RUNTIME_URL', 'V0_DEV_APP_URL', 'V0_BUILD_URL', 'V0_SANDBOX_URL']
              .map((key) => process.env[key])
              .filter(Boolean) as string[]),
          ]
        : []),
      ...(process.env.NODE_ENV === 'production'
        ? [
            customProductionUrl,
            ...(process.env.BETTER_AUTH_URL ? [new URL(process.env.BETTER_AUTH_URL).origin] : []),
            ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
            ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`] : []),
          ]
        : []),
    ],
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    ...(process.env.NODE_ENV === 'development' ? { advanced: { defaultCookieAttributes: { sameSite: 'none' as const, secure: true } } } : {}),
  })
}

type AuthInstance = ReturnType<typeof createAuth>

let authInstance: AuthInstance | null = null

/** Lazily initialize Better Auth at request time so Next.js build workers do not evaluate secrets during static generation. */
export function getAuth(): AuthInstance {
  if (!authInstance) {
    authInstance = createAuth()
  }
  return authInstance
}

export const auth = new Proxy({} as AuthInstance, {
  get(_target, prop) {
    const instance = getAuth()
    const value = Reflect.get(instance, prop, instance)
    return typeof value === 'function' ? value.bind(instance) : value
  },
})
