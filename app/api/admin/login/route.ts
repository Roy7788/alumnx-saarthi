import { z } from 'zod'
import { fail } from '@/lib/http'
import { allowRequest, signInAdmin } from '@/lib/session'

const bodySchema = z.object({ password: z.string().min(1).max(200) })

export async function POST(request: Request) {
  if (!(await allowRequest(request.headers, 'login', [[8, 600]]))) return fail(429, 'Too many attempts. Please wait 10 minutes.')
  const body = bodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success || !(await signInAdmin(body.data.password))) return fail(401, 'That password is not correct.')
  return Response.json({ ok: true })
}
