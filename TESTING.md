# Testing aclmsapp locally against lmsv2 (staging)

The app talks to the lms API. Two parts of what it uses are new and only exist on the lms
branch `claude/project-thread-tlqjhc` (not yet on lmsv2):

- staff login, refresh and logout: `POST /api/mobile/staff/auth/{login,refresh,logout}`
- the `staff_refresh_tokens` table (migration 007)

The collection screens use the v2 endpoints lmsv2 already has.

So there are two ways to test. Pick one.

| | Option A: lmsv2 runs the branch | Option B: lms branch on your Mac |
|---|---|---|
| Needs | the lms branch deployed to lmsv2 | lms running locally, pointed at staging Hasura |
| App points at | `https://lmsv2.ambercashph.com/api` (the default) | `http://<your-mac-ip>:3000/api` |

## 1. Database (both options, staging only)

1. Run these on the **staging** Postgres:
   - `lms/database/mobile-migrations/007_staff_refresh_tokens_schema.sql` (staff login)
   - `lms/database/mobile-migrations/008_request_receipts_schema.sql` (saves that are safe to resend)
2. In the staging Hasura console: Data > public > **Track** `staff_refresh_tokens` and `request_receipts`.
   lms calls Hasura with the admin secret, so no extra role permissions are needed.

## 2a. Option A: deploy the branch to lmsv2

1. Push `claude/project-thread-tlqjhc` and deploy it to lmsv2 the way you normally deploy staging.
2. Check: `curl -X POST https://lmsv2.ambercashph.com/api/mobile/staff/auth/login -H 'Content-Type: application/json' -d '{}'`
   should answer with a JSON login error, not a 404 page.

## 2b. Option B: run the lms branch locally

```bash
cd ../lms
git checkout claude/project-thread-tlqjhc
npm install
```

Point `lms/.env` at **staging** (`HASURA_URL`, `HASURA_ADMIN_SECRET` from lmsv2, never production), then:

```bash
npx next dev -H 0.0.0.0 -p 3000
```

`-H 0.0.0.0` lets a phone on the same Wi-Fi reach it. Find your Mac's address with
`ipconfig getifaddr en0`.

## 3. Run the app

```bash
cd aclmsapp
npm install
```

Option B only: create `aclmsapp/.env.local` (git-ignored) with

```
EXPO_PUBLIC_API_BASE_URL=http://<your-mac-ip>:3000/api
```

Then start Expo:

```bash
npx expo start
```

- **Phone:** install Expo Go, connect to the same Wi-Fi as the Mac, scan the QR code.
- **iOS Simulator:** press `i` (needs Xcode). With Option B you can use `http://localhost:3000/api`.
- **Android emulator:** press `a`. With Option B use `http://10.0.2.2:3000/api`.

After changing `.env.local`, restart with `npx expo start -c` to clear the cache.

## 4. What to try

Use a **Loan Officer** account (and a Branch Manager account) on staging.

1. Log in. Only Branch Managers and Loan Officers can sign in. Accounts that must change
   their password are sent to the website.
2. **Collection tab:** the group summary for today. A BM picks a Loan Officer first. Use the
   arrows to see other dates.
3. Tap a group to open its **collection sheet**. Compare it with the same group on the
   lmsv2 website: slots, balances, targets and totals should match.
4. Enter Actual, MCBU or CSF amounts and pick remarks. Wrong entries show the same messages as
   the web. **Save draft**, then open the group on the website and check the draft is there.
5. **Submit**, then check the website shows the same result as a web submit.
6. Pull down to reload. Close the app and reopen it: you should stay logged in (refresh token).
7. Log out, and check you're back at the login screen.

What the app can't do yet: "For Close/Offset" remarks and MCBU withdrawals. The app tells
staff to use the website for those and changes nothing.

Entries are refused on weekends and holidays, in locked branches, and before 8 AM LMS time,
as on the web. Test on a weekday after 8 AM (Manila time).

## 5. Transaction logs

Every save from the app is written to lms `audit_logs` like a web save, plus
`metadata.client` = `{ app: "aclmsapp", version, device, requestId }`. To see app entries:

```sql
select timestamp, "userName", action, description, metadata->'client' as client
from audit_logs where metadata->'client'->>'app' = 'aclmsapp' order by timestamp desc limit 50;
```

Each save carries one request id. If the app gets no answer (signal lost) and the user taps
again, it resends with the same id and lms returns the first answer instead of posting twice
(`request_receipts` table).

## 6. When lms changes the collection rules

The sheet's logic is a copy of `lms/src/lib/lor-engine` and its helpers. After changing them
in lms, run `npm run sync:lms` in aclmsapp and commit the result. Don't edit `src/lib` here.

## Troubleshooting

- **Network error on login:** the phone can't reach the API. With Option B, check the IP,
  that both devices are on the same Wi-Fi, and that macOS's firewall allows `node`.
- **404 on login:** the server doesn't have the branch yet (Option A not deployed).
- **500 on login mentioning `staff_refresh_tokens`:** step 1 (migration plus Hasura tracking) isn't done.
- **"The date has changed since you opened this sheet":** the LMS date rolled over. Pull down to reload.

## Loans, approvals and CI (added 2026-12-11)

These need the lms branch `claude/project-thread-tlqjhc` (with its uncommitted changes committed) on the server the app points at:

- **New loan application** (Loans tab): uses lms `src/lib/loan-engine` (synced into `src/lib/loan-engine`) and `/api/v2/transactions/loans/save`, which now keeps the first answer for a resend (`request_receipts`, migration 008).
- **Approve loans** (Branch Manager, Loans tab: tap applications, then Approve): opens lms `/mobile/approve-loans` in a web view. It is the web's own approval code: disbursement photo, approving officer, staff biometric, client face verification.
- **CI investigation** (Loans tab): opens lms `/mobile/ci-investigation` in a web view (the web page itself).

To test on a phone against a local lms, `EXPO_PUBLIC_API_BASE_URL=http://<your-mac-ip>:3000/api`; the web views use the same address without `/api`.

Known risk: the staff biometric step of the approval uses a browser passkey (WebAuthn), which may not work inside an app web view.

To sync uncommitted lms changes: `LMS_REF=worktree npm run sync:lms`.
