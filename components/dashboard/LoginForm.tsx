'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export default function LoginForm() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }).catch(() => null)
    if (res?.ok) return router.replace('/dashboard')
    setError((await res?.json().catch(() => null))?.error ?? 'Could not sign in. Please try again.')
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-xl border border-neutral-200 bg-white p-6">
      <h1 className="text-lg font-semibold">Dashboard sign-in</h1>
      <p className="text-sm text-neutral-600">For the Alumnx team. It shows what people ask, so it is password-protected.</p>
      <label className="block text-sm">
        Password
        <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-base" />
      </label>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button disabled={busy || !password} className="w-full rounded-lg bg-wa-green py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  )
}
