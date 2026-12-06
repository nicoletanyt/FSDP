import assert from 'node:assert/strict'
import { resolveCreditPass } from '../_shared/credit-passes.ts'
import { handleRequest as checkout } from '../create-credit-checkout/handler.ts'
import { handleRequest as webhook } from '../stripe-webhook/handler.ts'
import { cryptoProvider, getStripe } from '../_shared/stripe.ts'

const userId = '00000000-0000-4000-8000-000000000011'

Deno.test('credit pass catalogue resolves prices and applies the student discount server-side', () => {
  assert.equal(resolveCreditPass('adult-10', 'adult')?.amountCents, 27000)
  assert.equal(resolveCreditPass('adult-10', 'student')?.amountCents, 13500)
  assert.equal(resolveCreditPass('adult-10', 'senior')?.amountCents, 27000)
  assert.equal(resolveCreditPass('adult-1y', 'adult')?.unlimited, true)
  assert.equal(resolveCreditPass('junior-1m', 'junior')?.amountCents, 15000)
  assert.equal(resolveCreditPass('junior-1m', 'adult'), null)
  assert.equal(resolveCreditPass('unknown-pass', 'adult'), null)
  assert.equal(resolveCreditPass({} as unknown, 'adult'), null)
})

Deno.test('credit checkout rejects unauthorized requests before calling Stripe', async () => {
  const before = Deno.env.get('APP_URL')
  const originalFetch = globalThis.fetch
  let calls = 0
  Deno.env.set('APP_URL', 'http://localhost:5173')
  globalThis.fetch = () => { calls++; throw new Error('External request must not occur') }
  try {
    const preflight = await checkout(new Request('http://localhost', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173' } }))
    assert.equal(preflight.status, 204)
    assert.ok(preflight.headers.get('access-control-allow-headers')?.includes('idempotency-key'))
    assert.equal((await checkout(new Request('http://localhost', { method: 'POST', headers: { origin: 'https://attacker.test' } }))).status, 403)
    assert.equal((await checkout(new Request('http://localhost', { method: 'POST', headers: { origin: 'http://localhost:5173' }, body: '{}' }))).status, 403)
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = originalFetch
    if (before === undefined) Deno.env.delete('APP_URL')
    else Deno.env.set('APP_URL', before)
  }
})

Deno.test('credit checkout uses the server price, ignores client amounts and sets webhook metadata', async () => {
  const environment: Record<string, string> = {
    APP_URL: 'http://localhost:5173',
    STRIPE_SECRET_KEY: 'sk_test_unit_test_only',
    STRIPE_WEBHOOK_SECRET: 'whsec_unit_test_only',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'unit_test_anon',
    SUPABASE_SERVICE_ROLE_KEY: 'unit_test_service_role',
  }
  const original = new Map(Object.keys(environment).map((name) => [name, Deno.env.get(name)]))
  const originalFetch = globalThis.fetch
  for (const [name, value] of Object.entries(environment)) Deno.env.set(name, value)

  const stripeCalls: { path: string; key: string | null; body: string }[] = []
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)

    if (url.pathname === '/auth/v1/user') {
      return Response.json({
        id: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'student@example.test',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      })
    }

    if (url.pathname === '/rest/v1/users') {
      assert.equal(url.searchParams.get('select'), 'role')
      return Response.json({ role: 'student' })
    }

    if (url.pathname === '/rest/v1/credit_accounts') {
      return Response.json([{ membership_type: 'student' }])
    }

    if (url.hostname === 'api.stripe.com' && url.pathname === '/v1/checkout/sessions') {
      stripeCalls.push({
        path: url.pathname,
        key: request.headers.get('idempotency-key'),
        body: await request.text(),
      })
      return Response.json({
        id: 'cs_test_credit',
        object: 'checkout.session',
        url: 'https://checkout.stripe.com/c/pay/credit',
      })
    }

    throw new Error(`Unexpected external request: ${request.url}`)
  }

  try {
    const response = await checkout(new Request('http://localhost/functions/v1/create-credit-checkout', {
      method: 'POST',
      headers: {
        origin: environment.APP_URL,
        authorization: 'Bearer unit_test_jwt',
        'content-type': 'application/json',
        'idempotency-key': '00000000-0000-4000-8000-000000000002',
      },
      // Attack fields are ignored: the pass id resolves the price.
      body: JSON.stringify({
        passId: 'adult-10',
        membershipType: 'student',
        amount: 1,
        priceId: 'price_attacker',
        credits: 9999,
      }),
    }))

    assert.equal(response.status, 200)
    assert.equal((await response.json()).url, 'https://checkout.stripe.com/c/pay/credit')
    assert.equal(stripeCalls.length, 1)
    assert.equal(stripeCalls[0].key, 'credit-checkout-00000000-0000-4000-8000-000000000002')

    const body = new URLSearchParams(stripeCalls[0].body)
    assert.equal(body.get('mode'), 'payment')
    assert.equal(body.get('line_items[0][price_data][currency]'), 'sgd')
    assert.equal(body.get('line_items[0][price_data][unit_amount]'), '13500')
    assert.equal(body.get('line_items[0][quantity]'), '1')
    assert.equal(body.get('client_reference_id'), userId)
    assert.equal(body.get('metadata[credit_pass]'), 'true')
    assert.equal(body.get('metadata[credit_pass_id]'), 'adult-10')
    assert.equal(body.get('metadata[credit_pass_credits]'), '10')
    assert.equal(body.get('metadata[credit_pass_unlimited]'), 'false')
    assert.equal(body.get('metadata[credit_membership_type]'), 'student')
    assert.equal(body.get('metadata[credit_user_id]'), userId)
    assert.equal(
      body.get('success_url'),
      `${environment.APP_URL}/dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    )
    assert.equal(body.get('cancel_url'), `${environment.APP_URL}/student/credits?checkout=cancel`)
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of original) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})

Deno.test('verified credit webhook grants the pass once and rejects amount mismatches', async () => {
  const environment: Record<string, string> = {
    STRIPE_SECRET_KEY: 'sk_test_unit_test_only',
    STRIPE_WEBHOOK_SECRET: 'whsec_unit_test_only',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'unit_test_service_role',
    EMAILJS_SERVICE_ID: 'service_test', EMAILJS_EDITABLE_TEMPLATE_ID: 'template_test', EMAILJS_PUBLIC_KEY: 'public_test',
  }
  const original = new Map(Object.keys(environment).map((name) => [name, Deno.env.get(name)]))
  const originalFetch = globalThis.fetch
  for (const [name, value] of Object.entries(environment)) Deno.env.set(name, value)

  let finalized = 0
  let amount = 13500
  let receiptEmails = 0
  const reserved = new Set<string>()
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)

    if (url.pathname === '/v1/checkout/sessions/cs_test_credit') {
      return Response.json({
        id: 'cs_test_credit',
        object: 'checkout.session',
        mode: 'payment',
        payment_status: 'paid',
        amount_total: amount,
        currency: 'sgd',
        client_reference_id: userId,
        metadata: {
          credit_pass: 'true',
          credit_pass_id: 'adult-10',
          credit_pass_title: '10 Session Pass',
          credit_pass_credits: '10',
          credit_pass_unlimited: 'false',
          credit_membership_type: 'student',
          credit_user_id: userId,
        },
      })
    }

    if (url.pathname === '/rest/v1/rpc/finalize_credit_checkout') {
      finalized++
      const payload = await request.json()
      assert.deepEqual(payload, {
        auth_user: userId,
        stripe_session: 'cs_test_credit',
        pass_id: 'adult-10',
        pass_title: '10 Session Pass',
        credits: 10,
        unlimited: false,
        membership_type: 'student',
        paid_amount: 13500,
        paid_currency: 'sgd',
        purchased_at: '2026-11-15T00:00:00.000Z',
      })
      return Response.json(null)
    }
    if (url.pathname === '/rest/v1/credit_purchases') return Response.json([{
      stripe_session_id: 'cs_test_credit', user_id: userId, pass_title: '10 Session Pass', credits: 10,
      unlimited: false, amount_cents: 13500, currency: 'sgd', created_at: '2026-11-15T00:00:00Z',
    }])
    if (url.pathname === '/rest/v1/users') return Response.json([{ email: 'buyer@example.test', first_name: 'Ari', last_name: 'Lee' }])
    if (url.pathname === '/rest/v1/credit_accounts') return Response.json([{ credits: 20, unlimited: false }])
    if (url.pathname === '/rest/v1/student_email_sends' && request.method === 'POST') {
      const { send_key } = await request.json()
      if (reserved.has(send_key)) return Response.json([])
      reserved.add(send_key)
      return Response.json([{ send_key }])
    }
    if (url.pathname === '/rest/v1/student_email_sends' && request.method === 'PATCH') return new Response(null, { status: 204 })
    if (url.hostname === 'api.emailjs.com') {
      const payload = await request.json()
      assert.equal(payload.template_params.to_email, 'suroul29@gmail.com')
      assert.equal(payload.template_params.bcc_emails, 'buyer@example.test')
      assert.match(payload.template_params.email_body, /S\$135\.00/)
      receiptEmails++
      return new Response('OK')
    }

    throw new Error(`Unexpected external request: ${request.url}`)
  }

  async function signedEvent() {
    const body = JSON.stringify({
      id: 'evt_credit',
      created: Date.parse('2026-11-15T00:00:00Z') / 1000,
      object: 'event',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: 'cs_test_credit',
          mode: 'payment',
          payment_status: 'paid',
          metadata: { credit_pass: 'true', credit_user_id: userId },
        },
      },
    })
    const signature = await getStripe().webhooks.generateTestHeaderStringAsync({
      payload: body,
      secret: environment.STRIPE_WEBHOOK_SECRET,
      cryptoProvider,
    })
    return new Request('http://localhost/functions/v1/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature },
      body,
    })
  }

  try {
    amount = 1
    assert.equal((await webhook(await signedEvent())).status, 400)
    assert.equal(finalized, 0)

    amount = 13500
    assert.equal((await webhook(await signedEvent())).status, 200)
    assert.equal((await webhook(await signedEvent())).status, 200)
    assert.equal(finalized, 2) // The purchase row deduplicates grants in the database.
    assert.equal(receiptEmails, 1)
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of original) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})

Deno.test('seasonal offer is reserved before Stripe, priced on the server and bound to its session', async () => {
  const offer = '00000000-0000-4000-8000-000000000070'
  const key = '00000000-0000-4000-8000-000000000071'
  const environment: Record<string, string> = {
    APP_URL: 'http://localhost:5173',
    STRIPE_SECRET_KEY: 'sk_test_unit_test_only',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'unit_test_anon',
    SUPABASE_SERVICE_ROLE_KEY: 'unit_test_service_role',
  }
  const old = new Map(Object.keys(environment).map(name => [name, Deno.env.get(name)]))
  const originalFetch = globalThis.fetch
  for (const [name, value] of Object.entries(environment)) Deno.env.set(name, value)
  const calls: string[] = []
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    calls.push(url.pathname)
    if (url.pathname === '/auth/v1/user') return Response.json({
      id: userId, aud: 'authenticated', role: 'authenticated', email: 'student@example.test',
      app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
    })
    if (url.pathname === '/rest/v1/users') return Response.json({ role: 'student' })
    if (url.pathname === '/rest/v1/credit_accounts') return Response.json([{ membership_type: 'adult' }])
    if (url.pathname === '/rest/v1/rpc/reserve_student_promotion') {
      assert.deepEqual(await req.json(), { auth_user: userId, offer, pass: 'adult-25', checkout: key })
      return Response.json(10)
    }
    if (url.pathname === '/v1/checkout/sessions') {
      const body = new URLSearchParams(await req.text())
      assert.equal(body.get('line_items[0][price_data][unit_amount]'), '54000')
      assert.equal(body.get('metadata[credit_promotion_id]'), offer)
      assert.equal(body.get('metadata[credit_promotion_checkout]'), key)
      return Response.json({ id: 'cs_test_offer', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/offer' })
    }
    if (url.pathname === '/rest/v1/rpc/bind_student_promotion') {
      assert.deepEqual(await req.json(), { auth_user: userId, offer, checkout: key, stripe_session: 'cs_test_offer' })
      return Response.json(null)
    }
    throw new Error(`Unexpected external request: ${req.url}`)
  }
  try {
    const response = await checkout(new Request('http://localhost/functions/v1/create-credit-checkout', {
      method: 'POST',
      headers: { origin: environment.APP_URL, authorization: 'Bearer unit_test_jwt',
        'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ passId: 'adult-25', membershipType: 'student', promotionId: offer, amount: 1 }),
    }))
    assert.equal(response.status, 200)
    assert.deepEqual(calls.slice(-3), [
      '/rest/v1/rpc/reserve_student_promotion', '/v1/checkout/sessions', '/rest/v1/rpc/bind_student_promotion',
    ])
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of old) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})

Deno.test('offer webhook rejects altered amounts and redeems only the paid reserved session', async () => {
  const offer = '00000000-0000-4000-8000-000000000070'
  const key = '00000000-0000-4000-8000-000000000071'
  const environment: Record<string, string> = {
    STRIPE_SECRET_KEY: 'sk_test_unit_test_only',
    STRIPE_WEBHOOK_SECRET: 'whsec_unit_test_only',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'unit_test_service_role',
  }
  const old = new Map(Object.keys(environment).map(name => [name, Deno.env.get(name)]))
  const originalFetch = globalThis.fetch
  for (const [name, value] of Object.entries(environment)) Deno.env.set(name, value)
  let paid = 1
  let grants = 0
  let redeems = 0
  const metadata = {
    credit_pass: 'true', credit_pass_id: 'adult-25', credit_pass_title: '25 Session Pass',
    credit_pass_credits: '25', credit_pass_unlimited: 'false', credit_membership_type: 'adult',
    credit_user_id: userId, credit_promotion_id: offer, credit_promotion_checkout: key,
    credit_promotion_percent: '10', credit_promotion_base_cents: '60000',
  }
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    if (url.pathname === '/v1/checkout/sessions/cs_test_offer') return Response.json({
      id: 'cs_test_offer', object: 'checkout.session', mode: 'payment',
      payment_status: 'paid', amount_total: paid, currency: 'sgd',
      client_reference_id: userId, metadata,
    })
    if (url.pathname === '/rest/v1/student_promotions') return Response.json({ pass_id: 'adult-25', discount_percent: 10 })
    if (url.pathname === '/rest/v1/student_promotion_uses') return Response.json({
      checkout_key: key, stripe_session_id: 'cs_test_offer', status: 'reserved',
    })
    if (url.pathname === '/rest/v1/rpc/finalize_credit_checkout') { grants++; return Response.json(null) }
    if (url.pathname === '/rest/v1/rpc/redeem_student_promotion') {
      redeems++
      const body = await req.json()
      assert.equal(body.paid_amount, 54000)
      assert.equal(body.stripe_session, 'cs_test_offer')
      return Response.json(null)
    }
    // Best-effort receipt is deliberately not configured in this test.
    if (url.pathname === '/rest/v1/credit_purchases') return Response.json([])
    if (url.pathname === '/rest/v1/student_email_sends') return Response.json([])
    throw new Error(`Unexpected external request: ${req.url}`)
  }
  async function signed(type: string) {
    const body = JSON.stringify({
      id: 'evt_offer', created: Date.parse('2026-11-15T00:00:00Z') / 1000,
      object: 'event', type, livemode: false,
      data: { object: { id: 'cs_test_offer', mode: 'payment', payment_status: 'paid', metadata } },
    })
    const signature = await getStripe().webhooks.generateTestHeaderStringAsync({
      payload: body, secret: environment.STRIPE_WEBHOOK_SECRET, cryptoProvider,
    })
    return new Request('http://localhost/functions/v1/stripe-webhook', {
      method: 'POST', headers: { 'stripe-signature': signature }, body,
    })
  }
  try {
    assert.equal((await webhook(await signed('checkout.session.completed'))).status, 400)
    assert.equal(grants, 0)
    paid = 54000
    const success = await webhook(await signed('checkout.session.completed'))
    assert.equal(success.status, 200, await success.text())
    assert.equal(grants, 1)
    assert.equal(redeems, 1)
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of old) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})

Deno.test('expired offer checkout releases its reservation without granting credits', async () => {
  const environment: Record<string, string> = {
    STRIPE_SECRET_KEY: 'sk_test_unit_test_only',
    STRIPE_WEBHOOK_SECRET: 'whsec_unit_test_only',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'unit_test_service_role',
  }
  const old = new Map(Object.keys(environment).map(name => [name, Deno.env.get(name)]))
  const originalFetch = globalThis.fetch
  for (const [name, value] of Object.entries(environment)) Deno.env.set(name, value)
  let released = false
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init)
    if (new URL(req.url).pathname === '/rest/v1/rpc/release_student_promotion') {
      const data = await req.json()
      assert.equal(data.stripe_session, 'cs_expired_offer')
      assert.equal(data.auth_user, userId)
      released = true
      return Response.json(null)
    }
    throw new Error(`Unexpected external request: ${req.url}`)
  }
  try {
    const body = JSON.stringify({
      id: 'evt_expired_offer', created: Date.now() / 1000, object: 'event',
      type: 'checkout.session.expired', livemode: false,
      data: { object: { id: 'cs_expired_offer', metadata: {
        credit_user_id: userId, credit_promotion_id: '00000000-0000-4000-8000-000000000070',
        credit_promotion_checkout: '00000000-0000-4000-8000-000000000071',
      } } },
    })
    const signature = await getStripe().webhooks.generateTestHeaderStringAsync({
      payload: body, secret: environment.STRIPE_WEBHOOK_SECRET, cryptoProvider,
    })
    const response = await webhook(new Request('http://localhost/functions/v1/stripe-webhook', {
      method: 'POST', headers: { 'stripe-signature': signature }, body,
    }))
    assert.equal(response.status, 200)
    assert.equal(released, true)
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of old) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})
