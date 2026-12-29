import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { ensureUser, withinLimit } from './db/store'

const USER_COOKIE = 'saarthi_user'
const ADMIN_COOKIE = 'saarthi_admin'
const YEAR = 60 * 60 * 24 * 365
const ADMIN_HOURS = 12

function secret(): string {
  const value = process.env.SESSION_SECRET?.trim()
  if (value) return value
  if (process.env.VERCEL) throw new Error('SESSION_SECRET is not set')
  return 'local-development-only'
}

const mac = (value: string) => createHmac('sha256', secret()).update(value).digest('base64url')

export function safeEqual(a: string, b: string): boolean {
  // Hashing first gives equal lengths, which timingSafeEqual needs.
  return timingSafeEqual(Buffer.from(mac(a)), Buffer.from(mac(b)))
}

export const sign = (value: string) => `${value}.${mac(value)}`

export function unsign(signed: string | undefined): string | null {
  const dot = signed?.lastIndexOf('.') ?? -1
  if (!signed || dot < 0) return null
  const value = signed.slice(0, dot)
  return safeEqual(signed.slice(dot + 1), mac(value)) ? value : null
}

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: Boolean(process.env.VERCEL),
  path: '/',
  maxAge,
})

export async function currentUser(): Promise<string | null> {
  return unsign((await cookies()).get(USER_COOKIE)?.value)
}

/** Visitors get a private, signed id on first use, so there is nothing to sign up for. */
export async function getOrCreateUser(): Promise<string> {
  const userId = (await currentUser()) ?? randomUUID()
  await ensureUser(userId)
  ;(await cookies()).set(USER_COOKIE, sign(userId), cookieOptions(YEAR))
  return userId
}

export async function forgetUser(): Promise<void> {
  ;(await cookies()).delete(USER_COOKIE)
}

export async function isAdmin(): Promise<boolean> {
  const expires = unsign((await cookies()).get(ADMIN_COOKIE)?.value)?.replace(/^admin:/, '')
  return Number(expires) > Date.now()
}

export async function signInAdmin(password: string): Promise<boolean> {
  const expected = process.env.DASHBOARD_PASSWORD?.trim()
  if (!expected || !safeEqual(password, expected)) return false
  const expires = Date.now() + ADMIN_HOURS * 3_600_000
  ;(await cookies()).set(ADMIN_COOKIE, sign(`admin:${expires}`), cookieOptions(ADMIN_HOURS * 3600))
  return true
}

/** Limits by network address, stored as a hash so raw addresses are never saved. */
export async function allowRequest(headers: Headers, action: string, rules: [limit: number, seconds: number][]): Promise<boolean> {
  const ip = headers.get('x-forwarded-for')?.split(',')[0].trim() || headers.get('x-real-ip') || 'unknown'
  const who = mac(ip).slice(0, 22)
  for (const [limit, seconds] of rules) {
    if (!(await withinLimit(`${action}:${seconds}:${who}`, limit, seconds))) return false
  }
  return true
}
