#!/usr/bin/env node
/**
 * Issue #28: checks the simulated payment on a hosted API, end to end.
 *
 *   node scripts/check-hosted-payment.mjs https://skillloop.justfortesting.ovh
 *   API_URL=https://skillloop.justfortesting.ovh node scripts/check-hosted-payment.mjs
 *
 * The URL may end in /api/v1 or not. Plain Node 24 (built-in fetch), no packages,
 * no secrets: it registers a fresh throwaway member (random email and phone)
 * and relies on AUTO_VERIFY_EMAIL=true on the server, because buying needs a
 * verified email. It leaves that test member and its 2 payments on the server.
 *
 * Checks:
 *   1. paid   → payment PAID, wallet + the package's points, exactly one PURCHASE entry
 *   2. repeat → 409 on a second Pay, no second credit
 *   3. failed → payment FAILED, wallet unchanged, no PURCHASE entry
 *
 * Prints a Markdown summary to paste on the issue; exits 1 if anything failed.
 */

const input = process.argv[2] ?? process.env.API_URL;
if (!input) {
  console.error(
    'Usage: node scripts/check-hosted-payment.mjs <base URL>   (or set API_URL)',
  );
  process.exit(2);
}
const root = input.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
const api = `${root}/api/v1`;

const results = [];
let failed = false;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed = true;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`,
  );
  return ok;
}

/** Stops the run: a step the next checks depend on did not work. */
function stop(message) {
  console.error(`\nSTOPPED: ${message}`);
  printSummary(message);
  process.exit(1);
}

async function call(method, path, { token, body, redirect } = {}) {
  const url = path.startsWith('http') ? path : `${api}${path}`;
  const res = await fetch(url, {
    method,
    redirect: redirect ?? 'follow',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // HTML or empty body: keep json null
  }
  return { status: res.status, json, headers: res.headers };
}

const errorOf = (res) =>
  res.json?.error
    ? `${res.json.error.code}: ${res.json.error.message}`
    : `HTTP ${res.status}`;

function printSummary(stoppedBecause) {
  const passed = results.filter((r) => r.ok).length;
  const verdict = failed || stoppedBecause ? 'FAIL' : 'PASS';
  const lines = [
    '',
    '---- paste below on issue #28 ----',
    '',
    `**Hosted check of the simulated payment: ${verdict}** (${passed}/${results.length} checks passed)`,
    '',
    `- API: \`${api}\``,
    `- Run at: ${new Date().toISOString()}`,
    '- Method: `scripts/check-hosted-payment.mjs` (fresh test member, auto-verified on registration)',
    '',
    ...results.map(
      (r) =>
        `- ${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? `: ${r.detail}` : ''}`,
    ),
    ...(stoppedBecause ? ['', `Stopped early: ${stoppedBecause}`] : []),
    '',
    '---- end ----',
  ];
  console.log(lines.join('\n'));
}

async function wallet(token) {
  const res = await call('GET', '/wallet', { token });
  if (res.status !== 200) stop(`GET /wallet answered ${errorOf(res)}`);
  return res.json.pointsAvailable;
}

async function purchasesFor(token, paymentId) {
  const res = await call(
    'GET',
    '/wallet/transactions?type=PURCHASE&pageSize=50',
    { token },
  );
  if (res.status !== 200)
    stop(`GET /wallet/transactions answered ${errorOf(res)}`);
  return res.json.data.filter((t) => t.paymentId === paymentId);
}

/** Creates a payment and returns its id and the simulated checkout path (on this API). */
async function startPayment(token, pkg) {
  const res = await call('POST', '/payments', {
    token,
    body: { packageId: pkg.id, acceptTerms: true },
  });
  if (res.status !== 201) stop(`POST /payments answered ${errorOf(res)}`);
  const { payment, checkoutUrl } = res.json;
  const checkout = new URL(checkoutUrl);
  const reference = checkout.pathname.split('/').pop();
  return {
    id: payment.id,
    checkoutUrl,
    checkoutOrigin: checkout.origin,
    payPath: `/payments/simulated-checkout/${reference}`,
  };
}

const press = (payment, action) =>
  call('POST', `${payment.payPath}/${action}`, { redirect: 'manual' });

// ---------------------------------------------------------------- run

console.log(`Checking ${api}\n`);

// 0. The server runs the full backend.
const health = await call('GET', '/health').catch((e) =>
  stop(`cannot reach ${api}: ${e.message}`),
);
if (health.status !== 200 || health.json?.status !== 'ok') {
  stop(
    `GET /health answered ${errorOf(health)}: the server is not running the new backend yet`,
  );
}

// 1. A fresh member, verified at registration (AUTO_VERIFY_EMAIL=true).
const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const email = `qa-payment-${suffix}@example.com`;
const password = `Qa-${Math.random().toString(36).slice(2, 10)}9`;
const registered = await call('POST', '/auth/register', {
  body: {
    fullName: 'QA payment check',
    email,
    phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    password,
    passwordConfirmation: password,
  },
});
if (registered.status !== 201)
  stop(`POST /auth/register answered ${errorOf(registered)}`);
if (registered.json.user.emailVerified !== true) {
  stop(
    'the new account came back unverified. Set AUTO_VERIFY_EMAIL=true on the server and restart ' +
      '(buying points needs a verified email), then run this again.',
  );
}
const token = registered.json.tokens.accessToken;
console.log(
  `Test member: ${email} (verified, ${registered.json.user.pointsAvailable} points)\n`,
);

// 2. The package to buy: the first one shown.
const packages = await call('GET', '/point-packages');
if (packages.status !== 200 || !packages.json?.data?.length) {
  stop(`GET /point-packages answered ${errorOf(packages)} or no package`);
}
const pkg = packages.json.data[0];
console.log(
  `Package: ${pkg.nameEn} (${pkg.points} points, ${(pkg.priceCents / 100).toFixed(2)} ${pkg.currency})\n`,
);

// 3. Paid.
const before = await wallet(token);
const paid = await startPayment(token, pkg);
check(
  'checkoutUrl points to this API (server API_URL is right)',
  paid.checkoutOrigin === new URL(root).origin,
  paid.checkoutUrl,
);
const pay = await press(paid, 'pay');
check(
  'Pay answers 303 (back to the site)',
  pay.status === 303,
  `got ${pay.status}`,
);
const paidRow = await call('GET', `/payments/${paid.id}`, { token });
check(
  'the payment is PAID',
  paidRow.json?.status === 'PAID',
  `status ${paidRow.json?.status ?? errorOf(paidRow)}`,
);
const afterPay = await wallet(token);
check(
  `the wallet went up by exactly ${pkg.points} points`,
  afterPay === before + pkg.points,
  `${before} → ${afterPay}`,
);
let entries = await purchasesFor(token, paid.id);
check(
  'exactly one PURCHASE entry for this payment',
  entries.length === 1 && entries[0].availableChange === pkg.points,
  `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`,
);

// 4. Repeated Pay.
const again = await press(paid, 'pay');
check(
  'a repeated Pay answers 409 INVALID_STATE_TRANSITION',
  again.status === 409 &&
    again.json?.error?.code === 'INVALID_STATE_TRANSITION',
  errorOf(again),
);
const afterRepeat = await wallet(token);
entries = await purchasesFor(token, paid.id);
check(
  'no second credit after the repeat',
  afterRepeat === afterPay && entries.length === 1,
  `wallet ${afterRepeat}, ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`,
);

// 5. Failed.
const failedPayment = await startPayment(token, pkg);
const fail = await press(failedPayment, 'fail');
check(
  'Fail answers 303 (back to the site)',
  fail.status === 303,
  `got ${fail.status}`,
);
const failedRow = await call('GET', `/payments/${failedPayment.id}`, { token });
check(
  'the failed payment is FAILED',
  failedRow.json?.status === 'FAILED',
  `status ${failedRow.json?.status ?? errorOf(failedRow)}`,
);
const afterFail = await wallet(token);
check(
  'the wallet is unchanged after the failure',
  afterFail === afterRepeat,
  `${afterRepeat} → ${afterFail}`,
);
check(
  'no PURCHASE entry for the failed payment',
  (await purchasesFor(token, failedPayment.id)).length === 0,
);

printSummary();
process.exit(failed ? 1 : 0);
