# AC LMS Staff: release guide (Google Play and App Store)

The values below come from the repos as they are today:
- App name `AC LMS Staff`, slug `aclmsapp`, version `0.1.0`.
- EAS owner `xdonie11`, project ID `7953e00a-bfca-4616-b413-0f46f2be4520`.
- Android package and iOS bundle ID: `com.ambercashph.lmsstaff`.
- Server per build: store (`production` profile) → `https://lms.ambercashph.com`; testing (`development` / `preview`) → `https://lmsv2.ambercashph.com`.

Store rules change often, so check each console's current wording as you go. This guide covers the order of the steps and what to have ready.

---

## 0. Pick the distribution route first

This is a staff-only app: only AmberCash LOs and BMs can sign in. A public store listing works, but it isn't the best fit. Anyone could install the app, the reviewers have to sign in, and the listing is public.

| Route | Android | iOS | Good for |
|---|---|---|---|
| Public listing | Play production track | App Store, public | Not needed for staff only |
| **Private (recommended)** | **Managed Google Play private app** (needs Android Enterprise / an EMM, or Google Workspace) **or Play closed testing** with an email list | **Unlisted app** (link only; still App Store reviewed) or **Custom App via Apple Business Manager** | Staff-only apps |
| No store | Signed APK from EAS, installed directly | Not practical (Ad Hoc builds are limited to 100 registered devices per device type) | Field tests now |

**Recommendation:**
- **Android:** start with **Play closed testing**, where staff join by Google account email. It gets Play updates and Play App Signing without a public listing. If the company later manages phones with Android Enterprise, publish it as a **private app** through Managed Google Play instead.
- **iOS:** ask Apple for **Unlisted App Distribution** (a form after the first approved submission). It is the simplest option. Use **Custom App via Apple Business Manager** only if you manage iPhones through ABM.
- **Use organization accounts, not personal ones.** The listing then shows "AmberCash", and it survives staff changes. This needs a **D-U-N-S number** (step 1.1).

> Google rule for personal Play accounts created after Nov 2023: before a production release, the app must run a closed test with at least 12 testers for 14 days. An organization account avoids this. A closed-testing-only route never needs production anyway.

---

## 1. Accounts (one time)

### 1.1 D-U-N-S number (organizations, both stores)
Look it up or request it free through Apple's D-U-N-S lookup page (developer.apple.com, enroll as an organization) or at dnb.com. It can take up to about 2 weeks. The legal name and address must match the business registration (DTI/SEC).

### 1.2 Google Play Console
1. Go to play.google.com/console, sign up with a company Google account (not a personal Gmail), and choose **Organization**.
2. Pay the one-time fee (USD 25), then verify your identity and organization (D-U-N-S, website, phone, documents).
3. Set up the payments profile and developer contact details. A **public developer email and website are required**, even for testing tracks.

### 1.3 Apple Developer Program
1. Create a company Apple ID with 2FA on.
2. Enroll at developer.apple.com/programs as an **Organization**: D-U-N-S, legal entity, a website on the company domain, and authority to sign. The fee is USD 99 per year.
3. Note the **Team ID** (Membership page, 10 characters). Passkeys need it (section 4).
4. Optional: Apple Business Manager (business.apple.com), if you choose Custom App.

### 1.4 Expo / EAS
- Already set up: owner `xdonie11` and the project ID above. For an org-owned app, create an Expo **organization** (for example `ambercash`), transfer the project to it, and update `owner` in `app.json`.
- Install the CLI: `npm i -g eas-cli`, then `eas login`.

---

## 2. Identifiers, server and permissions (done in the code)

**Package name and bundle ID: `com.ambercashph.lmsstaff`** (both platforms), set in `app.json`. It can never change after the first store upload.

Effects of the change from `com.xdonie11.aclmsapp`:
- APKs built before the change install as a **separate app** and won't update into the new one. Before uninstalling the old app, **sync any unsent offline entries** (Unsent entries screen).
- Passkeys made in the old app don't carry over: they belonged to the old app's signing and ID. Staff add a new passkey in Profile.
- `STAFF_APP_ANDROID_PACKAGE` must be `com.ambercashph.lmsstaff` (section 4.1).

**Server per build.** `app.config.js` picks the server from `APP_ENV`, which each build profile sets in `eas.json`:

| Profile | APP_ENV | API | Passkey domain (iOS) |
|---|---|---|---|
| `production` (store) | production | `https://lms.ambercashph.com/api` | `webcredentials:lms.ambercashph.com` |
| `preview`, `development`, local runs | staging | `https://lmsv2.ambercashph.com/api` | `webcredentials:lmsv2.ambercashph.com` |

`EXPO_PUBLIC_API_BASE_URL` still overrides the API address, for local testing only.

**Microphone permission removed.** It was added by the image picker plugin: set `microphonePermission: false`, and `RECORD_AUDIO` is in `android.blockedPermissions`. The final permissions are camera (from the image picker), biometrics and photos.

**iOS permission text** is in `app.json` → `ios.infoPlist`: camera, photo library and Face ID. It also sets `ITSAppUsesNonExemptEncryption: false`, the usual answer when the app only uses standard OS, HTTPS and SQLCipher encryption. Confirm it against Apple's export-compliance questions.

## 3. Builds and signing (EAS)

### 3.1 eas.json
Each profile already sets `APP_ENV` (section 2). Add the submit settings when you have them:

```json
{
  "cli": { "version": ">= 24.7.0", "appVersionSource": "remote" },
  "build": {
    "development": { "developmentClient": true, "distribution": "internal", "env": { "APP_ENV": "staging" } },
    "preview":     { "distribution": "internal", "env": { "APP_ENV": "staging" } },
    "production":  { "autoIncrement": true, "env": { "APP_ENV": "production" } }
  },
  "submit": {
    "production": {
      "android": { "serviceAccountKeyPath": "./play-service-account.json", "track": "internal", "releaseStatus": "draft" },
      "ios": { "ascAppId": "<App Store Connect app id>" }
    }
  }
}
```
Never commit `play-service-account.json`; add it to `.gitignore`. You can also upload it to EAS credentials instead.

### 3.2 Android signing
1. Run `eas credentials -p android` and let EAS create the **upload keystore**, or reuse the one from your APK builds.
2. **Back it up now:** run `eas credentials` → Android → Download keystore, and store it with its passwords in a password manager plus one offline copy. Losing it means you can't update the app until Google resets the upload key.
3. Play uses **Play App Signing**: Google re-signs the app with its own **app signing key**. Passkeys need the SHA-256 of **that** key (section 4.1). The upload key's SHA-256 alone isn't enough.

### 3.3 iOS signing
`eas build -p ios` asks for your Apple login and creates the distribution certificate and provisioning profile. When it asks about **Associated Domains**, say yes, so `webcredentials:` is enabled on the App ID.

### 3.4 Build
```
eas build -p android --profile production   # .aab for Play
eas build -p ios --profile production       # .ipa for App Store Connect
```
Every build includes the native modules (SQLCipher, passkeys, file system), so Expo Go can't run this app.

---

## 4. Environment variables

### 4.1 LMS server (production and lmsv2)
Already in use, needed by the app:

| Variable | Value | Note |
|---|---|---|
| `HASURA_URL`, `HASURA_ADMIN_SECRET` | existing | the graph provider |
| `STAFF_JWT_SECRET` | existing | staff tokens (required at boot) |
| `CLIENT_JWT_SECRET` | existing | client app (required at boot) |
| `NEXT_PUBLIC_API_URL` | existing | |
| `NEXT_PUBLIC_LOAN_ENGINE` | `shared` | shared loan engine (already set on lmsv2) |
| `NEXT_PUBLIC_LOR_ENGINE` | `shared` | shared LOR engine used by the app's LOR (confirm it is set) |
| `NEXT_PUBLIC_TRANSACTION_API_VERSION` | `v2` | the app uses the v2 transaction APIs |
| `NEXT_PUBLIC_WEBAUTHN_RP_ID` | `lmsv2.ambercashph.com` (staging) / `lms.ambercashph.com` (production) | passkeys and web biometrics; **must be the domain the app talks to** |
| `NEXT_PUBLIC_WEBAUTHN_ORIGIN` | `https://<same domain>` | |

New, for passkeys:

| Variable | Value |
|---|---|
| `STAFF_APP_ANDROID_PACKAGE` | `com.ambercashph.lmsstaff` |
| `STAFF_APP_ANDROID_SHA256` | comma list of SHA-256 fingerprints `AA:BB:...`: **Play app signing key**, plus the upload/EAS key (for internal APKs) |
| `STAFF_APP_ANDROID_ORIGINS` | the same fingerprints as `android:apk-key-hash:<base64url>`, comma separated |
| `STAFF_APP_IOS_APP_IDS` | `<TeamID>.com.ambercashph.lmsstaff` |

Getting the fingerprints:
- **Play app signing key:** Play Console → your app → Test and release → **App integrity** → App signing → "App signing key certificate" → SHA-256.
- **EAS upload key:** run `eas credentials -p android` and the SHA-256 is printed. Also in Play Console under "Upload key certificate".
- Convert each `AA:BB:...` to the origin form:
  ```
  node -e "const h=process.argv[1].replace(/:/g,'');console.log('android:apk-key-hash:'+Buffer.from(h,'hex').toString('base64url'))" AA:BB:...
  ```

Check after deploying:
- `https://<domain>/.well-known/assetlinks.json` lists the package and the fingerprints.
- `https://<domain>/.well-known/apple-app-site-association` lists `TeamID.bundle`. Apple's CDN may take time to pick this up.
- Android caches assetlinks for up to 24 hours. Reinstall the app to force a fresh fetch.

Optional: the `MOBILE_APP_*` version variables exist for the **client** app only. The staff app has no forced-update check yet.

### 4.2 App / EAS side
There are no secrets in the app. The only setting is `APP_ENV`, already in `eas.json`: `production` builds use lms.ambercashph.com, and everything else uses lmsv2.

**Each server needs its own passkey settings:**
- **lmsv2:** `NEXT_PUBLIC_WEBAUTHN_RP_ID=lmsv2.ambercashph.com`, with the **EAS upload key** fingerprint, because testing APKs aren't Play-signed.
- **lms (production):** `NEXT_PUBLIC_WEBAUTHN_RP_ID=lms.ambercashph.com`, with the **Play app signing** fingerprint, plus the upload key if you ever install EAS-signed builds against production.
- Both servers use `STAFF_APP_ANDROID_PACKAGE=com.ambercashph.lmsstaff` and `STAFF_APP_IOS_APP_IDS=<TeamID>.com.ambercashph.lmsstaff`.

## 5. Database migrations (mobile), in order

Folder: `lms/database/mobile-migrations/`. Run each file **once, in number order**, on the target database (staging first, then production). Then **track the new tables in Hasura** (Console → Data → the schema → "Track" next to each untracked table, or `hasura metadata apply` if you keep metadata in git). Also check the role permissions match the other mobile tables (the server uses the admin secret).

| # | File | Creates or changes | Track in Hasura |
|---|---|---|---|
| 001 | client_accounts_schema | `client_accounts` | yes |
| 002 | client_refresh_tokens_schema | `client_refresh_tokens` | yes |
| 003 | client_enroll_attempts_schema | `client_enroll_attempts` | yes |
| 004 | settings_sms_settings_updates | settings columns | reload metadata |
| 005 | password_login | password-login columns | reload metadata |
| 006 | password_temporary_flag | `client_accounts.password_is_temporary` | reload metadata |
| 007 | staff_refresh_tokens_schema | `staff_refresh_tokens` (staff app sign-in) | yes |
| 008 | request_receipts_schema | `request_receipts` (no double posts) | yes |
| 009 | lo_offline_locks_schema | `lo_offline_locks` (offline mode lock) | yes (done on lmsv2) |
| 010 | offline_conflicts_schema | `offline_conflicts` (refused offline saves) | yes |
| 011 | staff_passkeys_schema | `staff_passkeys` | yes |

lmsv2 already has 001–010, per your earlier runs. Run **011** there now. Production needs every one it doesn't have yet. To check which tables exist, run `\dt` in psql or look in the Hasura console.

The core LMS migrations (`postgre-migrations/`, up to 021) follow the LMS's own release process. Make sure production is on the same set as lmsv2 before pointing the app at it.

---

## 6. Production deploy order

1. Database: back up, then run the mobile migrations (section 5) and track the tables.
2. LMS: set the environment variables (section 4.1), deploy the committed lms branch, and check that `/.well-known/assetlinks.json` responds.
3. Smoke-test on production with a test LO and BM account. Use an internal APK built against production: run `APP_ENV=production eas build -p android --profile preview`, or add a `preview-prod` profile with `APP_ENV=production`.
   - sign in, plus a passkey;
   - LOR save and revert;
   - offline save, then sync;
   - loan approval;
   - LAF.
4. Build the store binaries (section 3.4).
5. Submit (section 8).
6. After approval, add the Play app signing SHA-256 to `STAFF_APP_ANDROID_*` if it isn't there yet, and redeploy lms. Passkeys on Play-installed builds depend on this.

**Rollback:**
- **App:** Play lets you halt a staged rollout. You can't downgrade users, so publish a fixed build with a higher version. The App Store works the same way: remove the build from sale or submit a fix. Old APKs keep working against the server.
- **LMS:** redeploy the previous build.
- **Migrations:** they only add tables or columns, so leaving them in place is safe. Don't drop them.
- **Offline data:** a phone with unsent entries keeps them through app updates. The outbox lives in the app's own encrypted database, which survives updates. Uninstalling deletes it, so tell staff not to uninstall with unsent entries.

---

## 7. Store listing and forms

### 7.1 Assets
- App icon:
  - Play: 512×512 PNG.
  - iOS: 1024×1024, from `assets/expo.icon` / `icon.png`, with no transparency.
- Play feature graphic: 1024×500.
- Screenshots:
  - Play: phone, at least 2.
  - iOS: 6.9" and 6.5" iPhone (and iPad only if you ship tablet support; otherwise set `ios.supportsTablet: false`).
  - Use test data only, never real client names, photos or IDs.
- Short and full description, category **Business** (or Finance), contact email, website.

### 7.2 Privacy policy (required by both stores)
Host it on the company site. It should say:
- **Data collected:** staff account (name, email, branch); client loan data entered by staff; photos (loan forms, IDs, guarantors, selfies, disbursement); face images and face templates for client verification; device name; app actions for audit.
- **Purpose:** loan servicing by AmberCash staff only.
- **Storage:** sent over HTTPS to AmberCash servers. Offline entries are kept on the phone in an encrypted database until sent, and are wiped on sign-out.
- **Biometrics:** fingerprint and Face ID unlock and passkeys use the phone's own sensor. LMS never receives the fingerprint or face from them; it only gets a public key. Client face verification images are processed for identity checks.
- **Sharing:** not sold, not used for ads. Retention and deletion contact.
- Philippine **Data Privacy Act (RA 10173)** wording and a DPO contact.

### 7.3 Google Play Data safety (Play Console → App content)
- Collected and shared off-device: **Personal info** (name, email, phone, address, government ID numbers), **Photos**, **Financial info** (loan amounts), **App activity** (audit actions), **Device IDs** only if you count the device name.
- Encrypted in transit: **yes**. Can users request deletion: give a contact. No ads, no data sold.
- Also fill in: App access (reviewer login, section 7.5), Ads (none), Content rating questionnaire, Target audience (18+ / business), Financial features declaration (the app is a loan-servicing tool, it doesn't lend to the public in-app), and Government ID / sensitive permissions justifications.

### 7.4 App Store privacy (App Store Connect → App Privacy)
- Data **linked to the user**: Name, Email, Phone, Physical address, Photos, Other financial info, Sensitive info (government ID).
- Usage: App Functionality. No tracking. Note in Review Information that face data is for client identity verification.

### 7.5 Reviewer access (both stores)
Reviewers must be able to sign in.
1. Create a **demo LO account** on production, or a **demo branch** with fake clients and groups only.
2. Give its email and password in Play "App access" and in App Store "Sign-in information".
3. Explain that the app is for AmberCash staff, list what to tap, and say that offline mode and the camera steps need a group with test data.
4. Never give a real staff account. Disable the demo account after approval, or keep it limited to the demo branch.

---

## 8. Testing tracks and submission

### Android
1. In Play Console, create the app: name, default language, App vs Game = App, Free.
2. Finish the App content forms (section 7.3) and the store listing.
3. **Internal testing** (up to 100 testers, almost instant): run `eas submit -p android --profile production`, or upload the `.aab` by hand the first time. Note: the very first upload must be manual through the console unless the API service account is set up.
4. Service account for `eas submit`: Google Cloud → create a service account → JSON key → Play Console **Users and permissions** → invite it with release rights.
5. **Closed testing** (recommended home for this app): create a track, add tester emails or a Google Group, and send the opt-in link to staff.
6. Production / private app: only if you choose it (section 0).

### iOS
1. In App Store Connect, go to My Apps → **+** and use the bundle ID from section 2.
2. Run `eas submit -p ios --profile production`, which uploads to App Store Connect.
3. **TestFlight:**
   - Internal testers (your team, no review) or external testers (light review, up to 10,000).
   - Builds expire after 90 days.
4. Submit for review with the privacy answers, reviewer login and screenshots.
5. After approval, request **Unlisted App Distribution** (Apple's form), or choose **Custom App** (ABM) under Pricing and Availability.

---

## 8a. Inviting testers

### Android: Google Play testing tracks
1. **Internal testing** (fastest; up to 100 testers; available minutes after upload, with no full review):
   1. Go to Play Console → your app → Test and release → **Testing → Internal testing** → **Testers** tab.
   2. Create an **email list** (Google account emails, e.g. the staff's Gmail or company Google accounts), or add a **Google Group** address, so you manage members in the group.
   3. Save, then copy the **"Join on the web" / opt-in link**. Send it to testers.
   4. Each tester opens the link on the phone, signed in with the listed Google account, taps **Become a tester**, then installs from the Play Store link on the same page.
2. **Closed testing** (recommended long-term home for this staff app):
   1. Testing → **Closed testing** → create a track (e.g. "Staff").
   2. Under **Testers**, add email lists or Google Groups, set the **feedback email**, and save.
   3. Promote a release from internal, or upload one to this track. The first closed release goes through **Google review**, which can take a few days.
   4. Share the **opt-in link** the same way. Testers can leave via the same link.
   5. Countries/regions: include the Philippines.
3. **Rules to know:**
   - A tester must use the **exact Google account** on the list, and it must be the active Play account on the phone. Work profiles may need it added there.
   - **Personal** developer accounts created after Nov 2023 must run a closed test with **at least 12 testers opted in for 14 days in a row** before they can apply for **production**. This doesn't stop internal or closed testing itself. **Organization** accounts are exempt.
   - Updates: upload a new release to the same track, and testers get it through Play like any app update.

### iOS: TestFlight
1. Upload a build (`eas submit -p ios`) and wait for "Ready to Submit" / processing in App Store Connect → your app → **TestFlight**. Answer **export compliance**. The `infoPlist` key already says no non-exempt encryption.
2. **Internal testers** (up to 100; no review; instant):
   1. Add them first under **Users and Access** as team members, with any role that has access to the app.
   2. TestFlight → **Internal Testing** → **+** create a group → add the users → enable the build (or turn on automatic distribution).
   3. They get an email invite and install with the **TestFlight** app.
3. **External testers** (up to 10,000; for staff who aren't App Store Connect users):
   1. TestFlight → **External Testing** → **+** create a group (e.g. "Staff").
   2. Add the build and fill in **Test Information**: what to test, feedback email, and the **demo sign-in** (section 7.5).
   3. The **first build of each version goes through Beta App Review**, usually about a day.
   4. Invite by **email** (Add Testers), or turn on a **Public Link**. Anyone with the link can join, so set a tester limit, or prefer email for staff only.
   5. Testers install TestFlight, open the invite or link, and tap **Install**.
4. **Rules to know:**
   - Each TestFlight build **expires after 90 days**.
   - Testers need **iOS 15 or newer** for passkeys (the app's minimum may be higher).
   - New builds of the same version reach external testers without another full review, in most cases.

## 9. Updates and versioning
- `eas.json` uses `appVersionSource: remote` with `autoIncrement`, so EAS raises the Android versionCode and iOS buildNumber on every production build.
- Raise `expo.version` in `app.json` (e.g. 0.1.0 → 1.0.0 at launch, then 1.0.1, …) for each store release. That is the version users see.
- Any change to native modules or `app.json` plugins needs a new store build.
- JS-only changes could ship over the air with EAS Update. `expo-updates` isn't installed, so today every change goes through a store build. That's simpler to reason about for a finance app.
- Before each release:
  - run the tests (app `npm test`; lms `npx jest __tests__/mobile-staff __tests__/loan-engine __tests__/lor-engine --watchAll=false`);
  - then `npm run sync:lms`, so the shared engines match the deployed lms.

---

## 10. Checklist
- [ ] D-U-N-S, Play Console (org), Apple Developer (org), Team ID noted
- [x] Package / bundle ID `com.ambercashph.lmsstaff`, microphone removed, iOS permission strings (done in code)
- [x] Server per build: production → lms, testing → lmsv2 (app.config.js + eas.json)
- [ ] Staff with the old APK: sync unsent entries, then install the new app (old id = separate app)
- [ ] Keystore backed up
- [ ] Mobile migrations 001–011 on production, tables tracked
- [ ] lms env vars set, including `STAFF_APP_*`; assetlinks and AASA respond
- [ ] Privacy policy URL live; Data safety and App Privacy filled in
- [ ] Demo reviewer account on a demo branch
- [ ] Internal test → closed test (Play) and TestFlight → review → unlisted/custom
- [ ] Play app signing SHA-256 added to `STAFF_APP_ANDROID_*` after the first Play build
