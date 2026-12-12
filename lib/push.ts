import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getMessaging } from 'firebase-admin/messaging'
import { eq, inArray } from 'drizzle-orm'
import { db, ensurePushSubscriptionsTable } from '@/lib/db'
import { pushSubscriptions } from '@/lib/db/schema'

type PushMessage = {
  title: string
  body: string
  url?: string
  channelId?: 'attendance-reminders' | 'lead-reminders'
}

function getFirebaseAdminApp() {
  if (getApps().length) return getApps()[0]

  const rawCredentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  if (!rawCredentials) return null

  try {
    const credentials = JSON.parse(rawCredentials)
    return initializeApp({ credential: cert(credentials) })
  } catch {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON')
    return null
  }
}

/** Deliver an FCM notification to every active device registered by a user. */
export async function sendPushToUser(userId: string, message: PushMessage): Promise<number> {
  const app = getFirebaseAdminApp()
  if (!app) {
    console.warn('[push] Firebase service account is not configured — notification was not sent')
    return 0
  }

  await ensurePushSubscriptionsTable()
  const subscriptions = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))
  const tokens = subscriptions.map((subscription) => subscription.token)
  if (!tokens.length) return 0

  const result = await getMessaging(app).sendEachForMulticast({
    tokens,
    notification: { title: message.title, body: message.body },
    data: message.url ? { url: message.url } : undefined,
    android: { priority: 'high', notification: { channelId: message.channelId ?? 'attendance-reminders' } },
    webpush: { fcmOptions: message.url ? { link: message.url } : undefined },
  })

  const invalidTokens = result.responses.flatMap((response, index) => {
    const code = response.error?.code
    return code === 'messaging/registration-token-not-registered' ||
      code === 'messaging/invalid-registration-token' ||
      code === 'messaging/mismatched-credential'
      ? [tokens[index]]
      : []
  })
  if (invalidTokens.length) {
    await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.token, invalidTokens))
  }

  return result.successCount
}
