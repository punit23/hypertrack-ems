/** The initial platform owner always retains super-admin access. */
export const DEFAULT_SUPER_ADMIN_EMAILS = ['superadmin@mailinator.com'] as const

export function getBootstrapSuperAdminEmails() {
  const configuredEmails = (process.env.SUPER_ADMIN_EMAILS ?? process.env.SUPER_ADMIN_EMAIL ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)

  return [...new Set([...DEFAULT_SUPER_ADMIN_EMAILS, ...configuredEmails])]
}
