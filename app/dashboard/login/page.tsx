import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import LoginForm from '@/components/dashboard/LoginForm'
import { isAdmin } from '@/lib/session'

export const metadata: Metadata = { title: 'Dashboard sign-in · Saarthi' }

export default async function Login() {
  if (await isAdmin()) redirect('/dashboard')
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-50 p-4">
      {process.env.DASHBOARD_PASSWORD ? <LoginForm /> : <p className="max-w-sm text-center">The dashboard is off. Set DASHBOARD_PASSWORD on the server to turn it on.</p>}
    </main>
  )
}
