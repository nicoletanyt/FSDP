# FSDP

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, React Router
- **Backend:** Supabase Cloud — PostgreSQL, Auth, and Deno Edge Functions
- **Payments:** Stripe hosted Checkout (test mode)
- **Hosting:** Vercel (frontend)
- **Package manager:** npm

## Brand & theme

The Aikido Shinju-Kai palette lives in `src/index.css`:

| Token | Hex | Usage |
| --- | --- | --- |
| `--brand-blue` | `#2c3f67` | Primary actions, links, focus rings |
| `--brand-red` | `#e62128` | Accents, destructive actions |
| `--brand-grey` | `#352b29` | Body text and warm neutrals |

Semantic shadcn tokens (`--primary`, `--destructive`, `--foreground`, ...) map
onto these colours, with a warm-grey dark theme. Prefer semantic utilities such
as `bg-primary` and `text-muted-foreground` in components; use `bg-brand-*`
only where the exact brand colour is required. For red text use
`text-brand-red-ink`, which switches to a lighter red in dark mode to keep
contrast accessible.

Dark mode follows the system preference, can be toggled from the header, and is
persisted in `localStorage`. The emblem is served from `public/logo.png` and is
used in the header and as the favicon.

## Setup

Requires Node.js 22.12+ or 24+. Edge Function checks and tests also require Deno.

```sh
npm install
cp .env.example .env
npm run dev
```

Fill in the root `.env` using `.env.example`. Use your Supabase Cloud project
credentials. Only `VITE_` variables are exposed to the browser; never prefix
server secrets with `VITE_`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend locally |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run check:functions` | Type-check Edge Functions |
| `npm run test:functions` | Run Edge Function tests, including NFC authorization |
| `npm run test:auth-db` | Run offline PostgreSQL role/RLS tests |
| `npm run test:auth-seed` | Test the administrator seed without cloud access |
| `npm run test:membership-db` | Run offline PostgreSQL tests for membership sign-up and activation |
| `npm run seed:admin` | Create the development administrator using root `.env` |
| `npm run seed:instructor-calendar -- --instructor-email EMAIL` | Add marked calendar test classes and event rosters for an existing instructor, in the current Singapore week |
| `npm run seed:grading-sessions -- --yes` | **Delete every grading session** and create three upcoming ones (this week and next) with examiner panels |
| `npx shadcn@latest add <component>` | Add a shadcn/ui component |

## Authentication

- Students: `/signup`, `/login`, and `/dashboard`.
- Student signup signs in immediately and redirects to `/dashboard`, without
  email confirmation.
- New passwords require at least 8 characters, a letter, and a number. Existing accounts
  keep their current passwords. Email/password fields start empty on reload.
- Staff: `/staff/login`; instructor dashboard: `/instructor`; administrator
  dashboard: `/admin`, including instructor account creation.
- Instructor passwords are generated server-side and sent in a plain-text login
  email (staff login URL, email username, password) through EmailJS. The admin
  page shows only that the account was created; it does not display the password
  or email-delivery status. EmailJS acceptance is not a delivery guarantee. If
  sending fails, the account still exists: do not create it again. An account
  created with a non-deliverable email needs an authorized Auth password reset
  before its owner can sign in. The password is not saved to browser storage.
- After the instructor-availability migration is applied, trusted instructor
  profile creation also inserts a linked `public.instructors` row (`user_id`
  references the account). Existing unlinked instructors can open their calendar;
  their first successful availability save creates the missing linked row.
- Sessions persist automatically. Roles come from `public.users`; browser clients
  cannot write profiles or assign privileged roles. Passwords stay in Supabase Auth.

## Instructor calendar test records

To populate an existing instructor's calendar with marked test classes for the
current Monday–Sunday week in Singapore time:

```sh
npm run seed:instructor-calendar -- --instructor-email INSTRUCTOR_EMAIL --dry-run
npm run seed:instructor-calendar -- --instructor-email INSTRUCTOR_EMAIL
```

The script uses the root `.env` Supabase URL and server-only service-role key.
It reuses existing active centres, class types and students, and inserts only
`[Calendar Test]` events, matching `classes` rows and `event_students` rosters.
Past sessions cover present/late/absent/excused/unmarked attendance; future
attendance is unmarked, and Sunday has an empty roster. Times avoid the
instructor's existing timed events and availability.

Use `--week-of YYYY-MM-DD` to select a particular week. Repeating the seed for
the same instructor/week uses the same UUIDs, preserves existing fixture rows
and recorded attendance/notes, and fills missing subtype/roster batches. To remove
only that instructor/week's marked fixtures (with cascading class/roster cleanup):

```sh
npm run seed:instructor-calendar -- --instructor-email INSTRUCTOR_EMAIL --week-of YYYY-MM-DD --remove
```

This is a development data script rather than a schema migration. It does not
create students, centres, instructors, grading events or application records.

To reset grading sessions for development, preview first and then run:

```sh
npm run seed:grading-sessions
npm run seed:grading-sessions -- --yes
```

Without `--yes`, the script only prints what it would delete and create.
`--yes` **deletes every grading session**, along with its applications,
checkout attempts, rosters, grading batches, reviews, technique sign-offs and
panels. It then creates three official gradings in the current or next
Monday–Sunday Singapore week: an adult session this Saturday, then a children's
session and an adult session next week, skipping dates that have already
passed. Each session targets every grade on its track. Every instructor marked
as an examiner who has an instructor login sits on each panel, and the chief examiner rotates between
sessions. The new sessions have no candidates. Use `--today YYYY-MM-DD` to plan
from another date.

The deletes run one request at a time, starting with dependent rows. If one
fails, the database is left with fewer rows but no broken references, and
rerunning the script finishes the reset.

## Administrator console

Administrators sign in at `/staff/login` and land on `/admin`. The console uses a
top navigation bar with **Monitor** and **Grading** menus, an **Instructors**
link, and theme, notification, and profile controls. The logo returns to
`/admin`; students and instructors keep the public home page. Sign out is on
`/admin/profile` rather than in the shared header.

| Route | Purpose |
| --- | --- |
| `/admin` | Overview of attendance, declining students, and the grading pipeline |
| `/admin/centres` | Centre directory: search and filter students; open a full student profile |
| `/admin/calendar` | View sessions, create sessions (including external sessions), and mark rosters present, late, absent, or excused |
| `/admin/calendar/records` | Review and export attendance history |
| `/admin/calendar/monitoring` | Flag declining attendance, notify students, and track follow-up |
| `/admin/grading/eligibility` | Automatic eligibility checks and invitations |
| `/admin/grading/opportunities` | Live adult and children’s grading schedule and reporting times |
| `/admin/grading/applications` | Read-only view and CSV export of submitted applications |
| `/admin/grading/rules` | Scheduling rules per track (session size, day hours, lunch, changeover) and session length per grade transition |
| `/admin/notifications` | Review EmailJS grading invitation requests |
| `/admin/instructors` | Teaching team and instructor account creation |
| `/admin/profile` | Administrator account details and sign out |

The console uses deterministic mock data from `src/lib/admin/mock-data.ts`
through an in-memory provider. Attendance, sessions, and follow-up changes
reset on reload. The official grading schedule, reporting times, grading
eligibility, applications, and invitation history use persisted Supabase data.
Instructor account creation uses the `create-instructor` Edge Function.
Grading invitation preview and confirmation
use persisted eligibility and the `send-grading-invitation` Edge Function;
the Notifications page shows EmailJS request status (accepted/failed, not
individual delivery). Mock student emails in the browser do not replace the
unique addresses in `public.students`.

Grading results, belt promotions, and application approvals are intentionally
out of scope. Applications are displayed read-only for administrators.

After approving the target cloud database changes, apply the migration:

```sh
npx supabase@latest link --project-ref YOUR_PROJECT_REF
npx supabase@latest db push --linked
npx supabase@latest functions deploy create-instructor --project-ref YOUR_PROJECT_REF --use-api
npx supabase@latest secrets set AUTH_ALLOWED_ORIGINS=http://localhost:5173 --project-ref YOUR_PROJECT_REF
```

Enable email/password sign-ins and signups in Supabase Auth, and turn off
**Confirm email** in the Email provider settings for immediate signup sessions.
`AUTH_ALLOWED_ORIGINS` adds development origins for instructor creation without
changing Stripe's existing `APP_URL`.

For a development administrator, set `SUPABASE_SERVICE_ROLE_KEY`,
`ADMIN_SEED_EMAIL`, and `ADMIN_SEED_PASSWORD` (8–128 characters, including a letter and number) in the
root `.env`, then run `npm run seed:admin` against the intended development
project. The script confirms the account and assigns the administrator role. It
does not reset passwords or elevate existing non-administrators. Keep seed
credentials local; do not upload them to Vercel or function secrets.

## Deployment

### Instructor chatbot — OpenRouter

DojoGPT is available only inside authenticated instructor routes. It uses the
`instructor-chat` Edge Function, not a browser-to-OpenRouter connection. Its
read-only tools cover student search, profile/attendance summaries, past session
history, the current instructor's assigned schedule and permitted part-time
availability, a class roster with attendance (own classes only), grading
readiness and endorsement status, the instructor's examiner panels and their
candidates, and students with a streak of consecutive absences (taught in the
last 90 days, via the `instructor_follow_up_students` RPC). Students and
administrators cannot call this function. An unlinked instructor can still ask
student questions, but their timeline is unavailable.

**Confirmed actions.** DojoGPT can *propose* two changes: endorsing an eligible
student for their next grade, and marking one student present or absent in a
class the instructor teaches that has not ended. The function re-checks
eligibility, roster membership, ownership and read-only entries, then returns a
proposal only; it never writes. The chat shows a card with **Confirm** and
**Dismiss**, and confirming runs the same `InstructorApi` write
(`endorseStudent` / `saveAttendance`) and server-side checks as the regular
controls, with the instructor's own session. At most three proposals are
returned per reply. Replies also show **Related pages** chips (student,
calendar and grading routes only, validated client-side).

The chat offers four instructor starter topics (today's classes, absences from
the last class, students needing follow-up, and examiner gradings) and related
follow-up questions (this week, attendance, session history, grading readiness) after
replies. Full question chips use an outlined, theme-aware style
and sit directly beneath the greeting or latest assistant answer, before its
timestamp. The greeting is local UI only; it does not invoke the model or become
database context. Selected chips show a natural question in the transcript while
the request retains the topic's pagination and student-identity guidance.
These are shortcuts into the same model/database workflow, not static
FAQ answers; free-form questions remain available. Student-specific prompts ask
for a name or membership number when the conversation has no identified student.

Assistant replies render a restricted Markdown subset (emphasis, paragraphs,
lists, code and scrollable tables). Raw HTML and images are disabled; model-made
links are shown as plain text. Source links and source/query summaries are not
displayed. The model prompt prefers stacked schedules and readable Singapore
dates and times, and omits internal UUIDs and technical query details.
An explicit source-footer filter runs on both the server and the Markdown
renderer, so visible source annotations do not depend on model compliance alone.
Deploy the updated `instructor-chat` function to apply these prompt changes.

Use **Expand chat** to open a larger, focus-trapped modal and **Minimize chat**
to return to the floating panel. Messages, unfinished drafts and pending replies
are preserved. Escape or dismissing the modal returns to the floating panel;
the Close chat button hides the chat entirely.

Create an API key at <https://openrouter.ai/settings/keys>. Choose a model that
supports **tool calling** from
<https://openrouter.ai/models?supported_parameters=tools> and use its full ID
(for example `nvidia/nemotron-3-ultra-550b-a55b:free`). Free `:free` models are
rate limited and their availability changes, so `OPENROUTER_MODEL` may be a
comma-separated list of up to three models; OpenRouter then falls back to the
next one when a model is unavailable. Put `OPENROUTER_API_KEY` and
`OPENROUTER_MODEL` in the root `.env`
for local function development, and add both as **server-only Edge Function
secrets** in your Supabase project dashboard. Never use a `VITE_` prefix or put
the API key in Vercel's frontend configuration. `APP_URL` must be your frontend
origin; `AUTH_ALLOWED_ORIGINS` may add development origins.

DojoGPT checks every question with a small guard model before the main model
runs. Questions unrelated to classes, students, attendance, grading or
availability (for example arithmetic or writing requests) get a fixed reply that
suggests a starter question, and no database lookup happens. Set
`OPENROUTER_GUARD_MODEL` to choose the guard model. If the guard cannot give a
clear verdict, the chat returns a retryable error rather than answering. Each
instructor also has a rolling daily allowance (`INSTRUCTOR_CHAT_DAILY_LIMIT`,
default 200), and every request is written to the `instructor_chat_log` audit
table, which stores outcomes and counts but never message text.

After configuring secrets, deploy the backend separately from the frontend:

```sh
npx supabase@latest functions deploy instructor-chat --project-ref YOUR_PROJECT_REF --use-api
```

Apply migrations `20261113130000_instructor_follow_up_students.sql` (the
follow-up tool) and `20261117120000_instructor_chat_schedule.sql` (the
instructor-only, pre-paginated chat schedule). The existing instructor directory, attendance summary/history,
calendar, event report, endorsement and grading panel RPCs must already be deployed. Do not blindly run
`db push` against a project whose migration history differs from this checkout.
For local testing, serve the function with the Supabase CLI against a local
stack and configure the frontend's Supabase URL/key for that stack.

Database reads carry the caller's JWT and retain RLS; the chatbot never uses a
service-role key, writes records (confirmed actions are performed by the
browser), or executes model-generated SQL. Only
allowlisted fields reach OpenRouter. Medical alerts, contact details, date of birth,
private addresses and free-text assessment notes are excluded. Relevant student
records **are processed by OpenRouter and the selected model provider**; free models
may log prompts for training, so review your organisation's privacy
requirements before enabling this on real student data. Chat history stays in
memory and resets on account changes, sign-out, new conversation or reload.

Each reply is bounded to 90 seconds, six model rounds and ten tool calls;
queries return 20-row pages and date ranges are limited to 62 days in Singapore
time. The function has a best-effort **per-isolate**, per-account six-message
minute limit and concurrent-reply guard, not a deployment-wide quota. Configure
provider usage limits or an authenticated gateway for a hard spending/rate cap.

Verification:

```sh
node --test tests/instructor-chat.test.mjs
node --test tests/instructor-chat-schedule-db.test.mjs
node --test tests/chat-markdown.test.mjs
node --test tests/chat-output.test.mjs
npm run check:functions
npm run test:functions
# With Vite and geckodriver running (no cloud calls):
node --test tests/mobile-responsive/chatbot.test.mjs
```

### NFC attendance (separate from QR check-in)

On a supported Android Chrome device, open `/instructor/nfc_checkin` from the
instructor navbar. Tap **Start scanning** to grant Web NFC permission the first
time; subsequent visits auto-start if permission is already granted. Keep the
page visible and phone unlocked, then tap successive tags without navigating.
**Stop scanning** stops the foreground reader. Web NFC needs enabled NFC hardware,
a secure context (HTTPS or localhost), and a supported browser. If Web NFC is
unavailable or scanning fails, a new text-record tag cannot open a check-in
page on its own. Existing URL chips can still open
`/instructor/nfc_checkin?tag=...` as before. This route is separate from
`/instructor/check-in`, the existing QR scanner. Tags contain random bearer
tokens; `public.student_nfc_tags` stores only SHA-256 hashes under the composite
`(student_id, tag_id)` key with a unique `tag_id`. Deleting a tag row immediately
invalidates its token. Only the server-side function can look up tags or mark
attendance. The instructor must have a linked teaching record assigned to the
student's booked class today (Singapore time).

A scan marks attendance from 10 minutes before class start through class end.
Outside the window it shows the next class's start time or **Absent** for the
latest ended class without writing an absence. Existing recorded attendance
remains marked. Green **Attendance Marked** feedback lasts two seconds, matching
the QR scanner. The frontend is not deployed automatically with the function.

The migration `supabase/migrations/20261106132832_student_nfc_attendance.sql`
and `nfc-check-in` function are deployed to the current test project. Run
`node --test tests/nfc-db.test.mjs` and `npm run test:functions` before subsequent
changes. The cloud project contains migrations missing from this checkout, so
do **not** blindly run `db push`. Keep `verify_jwt = false` as configured;
the handler verifies the instructor's JWT and role itself.

To write a tag, set `SUPABASE_SERVICE_ROLE_KEY` **only** in the local root `.env`:

```sh
node --env-file=.env scripts/nfc-tags.mjs issue SK-1006
node --env-file=.env scripts/nfc-tags.mjs revoke SK-1006 TAG_TOKEN
node --env-file=.env scripts/nfc-tags.mjs revoke-all SK-1006
```

Write exactly the printed 64-character token as a **single NDEF text record**
(not a URL/URI record); remove any old URL record when rewriting a tag. The
foreground reader accepts text tokens and, temporarily, existing same-origin
URI records at `/instructor/nfc_checkin` with one valid `tag` parameter. The
instructor station starts in NFC mode (automatically if permission was already
granted; otherwise tap **Start NFC scanning** once). Use **Start camera** to
switch to QR; use **Start NFC scanning** to return to NFC. The readers do not
alternate automatically. Legacy URL tags may still open a browser whenever NFC
is inactive. Android may show “New tag collected” for text tags during a manual
switch or while NFC is off. Test the new tags on an actual Android phone: OS handling
and timing cannot be verified by automated tests. The token is a credential;
do not share it or commit it. Issuing another tag does **not** revoke existing
tags. Use `revoke-all` if the missing tag's token is unknown. For temporary
LAN-only phone testing, the function also permits exactly
`http://192.168.1.13:5173`; this is insecure and must be removed after testing.

### Frontend — Vercel

For initial setup, log in, link the project, and add the public variables:

```sh
npx vercel@latest login
npx vercel@latest link
npx vercel@latest env add VITE_SUPABASE_URL --environment production
npx vercel@latest env add VITE_SUPABASE_PUBLISHABLE_KEY --environment production
npx vercel@latest env add VITE_STRIPE_PUBLISHABLE_KEY --environment production
```

Build and deploy:

```sh
npm run build
npx vercel@latest deploy --prod
```

### Edge Functions — Supabase Cloud

Instructor provisioning requires `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`,
and `EMAILJS_PUBLIC_KEY` before an account can be created. The EmailJS template
must have To `{{to_email}}`, Subject `{{email_subject}}`, and a **plain-text**
body `{{email_body}}` (no BCC field). `create-instructor` creates the account
once, then makes one email attempt; if the provider rejects it or the outcome
is uncertain, the account still exists and must not be created again. Apply
`20261112114518_instructor_account_email_template.sql`
before deploying the updated function. Administrators can then edit the
**Instructor account creation** subject and body on `/admin/email-templates`.
Keep `{{first_name}}`, `{{login_url}}`, `{{email}}`, and `{{password}}` in the body;
the function resolves them only when creating an account. This saved copy is
separate from the EmailJS transport template. A missing or invalid saved
template blocks account creation. Never log or persist the generated password.

Replace `YOUR_PROJECT_REF` with your Supabase project reference. Configure
`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_FEE_ID`,
`STRIPE_GRADING_FEE_ID`, `APP_URL`, `AUTH_ALLOWED_ORIGINS`,
`EMAILJS_SERVICE_ID`, `EMAILJS_PUBLIC_KEY`, and `EMAILJS_EDITABLE_TEMPLATE_ID` in
**Edge Functions → Secrets**, using the root `.env` as the source. If EmailJS
private-key authorization is enabled, also set `EMAILJS_PRIVATE_KEY`. Keep the
existing `EMAILJS_TEMPLATE_ID` until the new template is ready and the updated
function is deployed. **Configure the editable EmailJS template described below
before deploying the updated invitation function.** Supabase supplies the
function's built-in `SUPABASE_*` credentials.

```sh
npx supabase@latest login
npx supabase@latest functions deploy create-checkout-session --project-ref YOUR_PROJECT_REF --use-api
npx supabase@latest functions deploy stripe-webhook --project-ref YOUR_PROJECT_REF --use-api
npx supabase@latest functions deploy send-grading-invitation --project-ref YOUR_PROJECT_REF --use-api
npx supabase@latest functions deploy create-grading-checkout --project-ref YOUR_PROJECT_REF --use-api
npx supabase@latest functions deploy create-credit-checkout --project-ref YOUR_PROJECT_REF --use-api
```

Set `APP_URL` to the frontend origin for Checkout redirects and CORS. Configure
Stripe's test-mode webhook destination as
`https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook` for
`checkout.session.completed` and `checkout.session.async_payment_succeeded`.
Store its signing secret as `STRIPE_WEBHOOK_SECRET` in Supabase.

Credit purchases use `credit_accounts` (balance) and `credit_purchases` (one
receipt per Stripe session). The verified webhook calls
`finalize_credit_checkout` to save the receipt and increment the balance in one
transaction. Re-delivering the same event cannot add credits twice. The student
dashboard reads the account from Supabase, and after Checkout it waits for that
session's receipt before showing payment confirmation. Deploy the frontend as
well as the functions; older dashboards use a browser-local credit balance.

`stripe-webhook` is shared by credit, membership, and grading payments. Preserve
all three branches when merging/deploying it: deploying an older branch can
acknowledge credit payments without topping up their accounts. Check
`Credit purchase finalized` in function logs and the corresponding receipt row;
the generic Stripe metadata flag `checkout_payment_verified` alone does not
prove credits were granted. For a verified paid checkout missing its receipt,
use Stripe's **Resend** event action after fixing the webhook; do not ask the
student to purchase again. Run `node --test tests/credit-checkout-db.test.mjs`
and the function tests before deployment.

Membership payment confirmations and credit purchase receipts are sent
automatically by the verified Stripe webhook through EmailJS. Apply
`20261115120000_student_email_sends.sql` before deploying `stripe-webhook` and
`send-membership-email`. They use the existing `EMAILJS_SERVICE_ID`,
`EMAILJS_PUBLIC_KEY`, `EMAILJS_EDITABLE_TEMPLATE_ID` (and optional
`EMAILJS_PRIVATE_KEY`) with To `suroul29@gmail.com`, the student's address in
BCC, and dynamic `email_subject`/`email_body`. No browser or administrator send
action is required. `student_email_sends` reserves each message before sending;
accepted, failed, and uncertain (pending) sends are never automatically retried
because EmailJS may have accepted a request whose response was lost. Check the
send record and provider history before any manual replay. The migration also
marks already-paid membership and credit checkouts as `legacy` so old Stripe
events cannot trigger new EmailJS messages. The existing
administrator attendance notice and class booking email flows are unchanged.

Create a **new** EmailJS template (keep the old one unchanged) with To
`{{to_email}}`, BCC `{{bcc_emails}}`, Subject `{{email_subject}}`, and the body:

```html
<div style="white-space: pre-line; font-family: Arial, sans-serif; line-height: 1.6">{{email_body}}</div>
```

Set its template ID as `EMAILJS_EDITABLE_TEMPLATE_ID` in Supabase Edge Function
secrets **only after** configuring those fields, then deploy the updated
`send-grading-invitation` function. The new function fails closed without this
secret; preview and saving defaults still work. The server sets To to
`suroulomg@gmail.com`, BCC to deduplicated live eligible student addresses plus
`mq07110@gmail.com` once, and the link to the existing `/grading` route. The
admin editor stores one shared adult/children default. Its message keeps
`{{children_grading_date}}`, `{{children_application_close_date}}`,
`{{adult_grading_date}}`, and `{{adult_application_close_date}}`; the server
fills them from open grading windows. The saved default includes the literal
`https://fsdp-kappa.vercel.app/grading` link exactly once; preview and send
replace only the four date placeholders.
The All selection combines current open grading recipients (maximum 50 BCC
addresses including the dummy); it refuses, rather than truncates, larger lists.
Only a signed-in administrator can preview and explicitly confirm a request;
saving wording or deploying never sends an invitation. An accepted request does
not establish delivery to any recipient. Grading checkout uses the database's
`grade_requirements.fee_cents`, with the S$22 late fee quoted server-side; only
the verified Stripe webhook submits formal grading applications. The guest
Checkout price remains separate.

When `VITE_STRIPE_PUBLISHABLE_KEY` is a test key and the student has no eligible
session, **Proceed to Payment** offers a clearly labelled Stripe test checkout
for the next grade's base fee. The server independently resolves the signed-in
student's next grade and price, rejects live secret keys and verifies return
sessions against their owner. These preview sessions never create formal
applications, real-money payment records, membership activation or training records.
Preview checkout now saves the form to `grading_application_drafts` before
redirecting. The row contains the authenticated owner, student, current/target
grades, track, fee, request ID and Stripe session. Verified preview payments
atomically create a `grading_payment_receipts` record and move the request to
`pending_review`. The dashboard shows “payment confirmed — awaiting dojo review”,
not an unpaid draft. These receipts retain `livemode=false`; they are not counted
as real-money payments or accepted grading-event applications. A paid request
blocks another checkout for the same target grade. Legacy `preview_paid` flags
must be reconciled against Stripe before they can claim a saved receipt.
Saved drafts reload on `/grading`. Owners and administrators can read drafts;
only server code can write them. Apply
`20261113135904_grading_application_drafts.sql` and
`20261113144249_grading_payment_receipts.sql`, deploy both
`create-grading-checkout` and `stripe-webhook`, and rebuild the frontend with
the test publishable key. Never enter real card information in test mode.
