# Supabase setup for sign-up, Google sign-in and password reset

The app creates accounts, sends the verification code, signs people in with Google and
resets passwords through **Supabase Auth**. The emails come from Supabase, not from this project's backend, so
everything below is set in the Supabase dashboard. Menu names move around between
dashboard versions; the setting names stay the same.

Do these in order. Without step 1 and step 4 the screens work but no real user gets an email.

## 1. Email provider and confirmation (required)

Authentication > Sign In / Providers > Email:

- Email provider: **on**.
- **Confirm email: on.** If this is off, new accounts are signed in immediately with an
  unverified address and the code screen is skipped.

## 2. Password rules (required)

Same page. The app checks these rules too, but only Supabase enforces them: anyone can
call Supabase directly and skip the app.

- Minimum password length: **8**.
- Required characters: **lowercase, uppercase letters, digits and symbols**. Supabase has
  no option for "capital + number + symbol" alone, so a lowercase letter is required as
  well, and the app's checklist shows it.

## 3. Email templates (required)

The app's sign-up and "Forgot password?" screens ask the user to type a code, so these two
templates must contain `{{ .Token }}`. The default templates contain only a link, which
those screens cannot use. (The reset email also carries a link, for the dashboard's
"Send password recovery" button: see section 3a.)

Authentication > Email Templates:

**Confirm signup** - subject: `You are invited to try CTPAT Inspection`. This is the email a
new user gets after registering by email; make it read like an invitation.

```html
<h2>You are invited to try CTPAT Inspection</h2>
<p>Enter this code in the app to confirm your email address. Then sign in with the email
and password you chose:</p>
<p style="font-size: 28px; letter-spacing: 6px;"><strong>{{ .Token }}</strong></p>
<p>The code expires soon. If you did not create an account, ignore this email.</p>
```

**Reset password** - subject: `Reset your CTPAT Inspection password`

This one email serves both the app's "Forgot password?" screen (which asks for the code)
and the dashboard's **Send password recovery** button (where the user taps the link), so it
contains both. The link only works once section 3a is done.

```html
<h2>Reset your password</h2>
<p>On your phone, tap the button to open the app and choose a new password:</p>
<p><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:14px 24px;background:#0B5CD5;color:#ffffff;border-radius:10px;font-size:18px;font-weight:bold;text-decoration:none;">Choose a new password</a></p>
<p>If the app asked you for a code instead, enter this one:</p>
<p style="font-size: 28px; letter-spacing: 6px;"><strong>{{ .Token }}</strong></p>
<p>If you did not ask for this, ignore this email. Your password has not changed.</p>
```

How sign-up flows: the user registers, receives this email, enters the code in the app, and
is then taken to the sign-in screen (email already filled in) to sign in with their
credentials. Confirming does not sign them in by itself.

The code length (default 6) and lifetime are set under Authentication > Sign In /
Providers > Email ("Email OTP Length", "Email OTP Expiration"). The app expects the
length in `VERIFICATION_CODE_LENGTH` in `app/models/accountFields.ts`; change both
together. A shorter lifetime (10 to 15 minutes) is safer than the default hour.


## 3a. Links in emails: password recovery, magic link, invitation (required for those buttons)

Authentication > Users > (a user) > **Send password recovery**, **Send magic link** and
**Send invitation** email the user a link. Supabase sends every such link to the project's
**Site URL**, which starts as `http://localhost:3000`. That is why those links opened
localhost. The dashboard buttons cannot choose a different address, so the Site URL itself
must point at the app.

Authentication > URL Configuration:

- **Site URL**: `ctpatinspection://auth-callback`
- **Redirect URLs**: make sure `ctpatinspection://auth-callback` is in the list (section 3b
  adds it too).

What each link then does in the app:

| Dashboard button | Template | In the app |
| --- | --- | --- |
| Send password recovery | Reset password | Signs the user in and opens **Choose a new password**. The rest of the app stays closed until a new password is saved, even if the app is closed and reopened. Saving it emails the user and the administrator (section 3c). |
| Send magic link | Magic Link | Signs the user straight in. No password is asked or changed. |
| Send invitation | Invite user | Like recovery: the new user chooses their password first. |

An expired or already used link shows "This link has expired or was already used" with a
button back to the sign-in screen. Links expire after the "Email OTP Expiration" time
(section 3) and work once.

**Magic Link** template - subject: `Your CTPAT Inspection sign-in link`

```html
<h2>Sign in to CTPAT Inspection</h2>
<p>On your phone, tap the button to sign in. No password needed.</p>
<p><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:14px 24px;background:#0B5CD5;color:#ffffff;border-radius:10px;font-size:18px;font-weight:bold;text-decoration:none;">Sign in</a></p>
<p>The link works once and expires soon. If you did not ask for this, ignore this email.</p>
```

**Invite user** template - subject: `You are invited to CTPAT Inspection`

```html
<h2>You are invited to CTPAT Inspection</h2>
<p>Install the app, then on your phone tap the button to set your password:</p>
<p><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:14px 24px;background:#0B5CD5;color:#ffffff;border-radius:10px;font-size:18px;font-weight:bold;text-decoration:none;">Set my password</a></p>
```

Things to know:

- **Open the email on the phone that has the app.** On a computer the link cannot open the
  app. For a password reset, the code in the same email works with the app's "Forgot
  password?" screen instead.
- The link needs an app build made after this change (it is what reads the link). The
  `ctpatinspection` scheme is already in `app.json`, so no native change is needed.
- Some mail apps show a "Open with CTPAT Inspection?" prompt the first time; that is the
  phone asking permission to leave the browser.
- If the dashboard refuses `ctpatinspection://auth-callback` as the Site URL, keep the Site
  URL as it is and write the link in each template by hand instead of `{{ .ConfirmationURL }}`
  (replace `<project-ref>`, and use `type=magiclink` / `type=invite` in the other templates):
  `https://<project-ref>.supabase.co/auth/v1/verify?token={{ .TokenHash }}&type=recovery&redirect_to=ctpatinspection://auth-callback`

## 3c. "Password changed" emails

Whenever a user saves a new password (from a recovery link, an invitation, or the app's
"Forgot password?" code), the app asks the backend to email:

- **the user**: a security notice ("If you did not do this, reset your password").
- **the administrator**: "The user ... changed their password", sent to the address in the
  backend's `ADMIN_NOTIFY_EMAIL` environment variable. Set it on Render (Environment tab).
  Leave it empty to notify only the user.

These emails go through the backend's own mail settings (`EMAIL_PROVIDER`, `SMTP_*`), not
through Supabase. The notice is best effort: if the mail fails, the password is still
changed.

## 3b. Google sign-in (switched off until you set it up)

**Off by default.** The app hides "Continue with Google" and everything about it until a build
is made with the setting `EXPO_PUBLIC_GOOGLE_SIGN_IN=true`. Nothing here is needed to run the
app with email sign-up only. When Google Cloud and Supabase are ready:

1. Do the steps below.
2. In `ctpat-inspection/eas.json`, add `"EXPO_PUBLIC_GOOGLE_SIGN_IN": "true"` to the `env` block
   of the build profile you use.
3. Build again. The button appears on the sign-in and sign-up screens.

On iPhone, Apple's App Review rule 4.8 asks for an equivalent login option (such as Sign in
with Apple) when an app offers Google, so decide how to handle that before an iOS release.

The steps:

"Continue with Google" appears on the sign-in and sign-up screens. It opens Google in the
phone's browser and returns to the app. It needs a Google OAuth client and two Supabase
settings. No Android fingerprint or iOS client is needed, because Supabase does the
Google step itself.

1. Google Cloud Console > APIs & Services > **OAuth consent screen**: choose External,
   set the app name and a support email, and add the scopes `openid`, `email` and
   `profile`. While the app is in "Testing" only the test users you list can sign in:
   publish it before real users try it.
2. Google Cloud Console > APIs & Services > Credentials > **Create credentials > OAuth
   client ID**, type **Web application**. Under "Authorized redirect URIs" add
   `https://<your-project-ref>.supabase.co/auth/v1/callback`. Copy the client ID and secret.
3. Supabase > Authentication > Sign In / Providers > **Google**: turn it on and paste the
   client ID and secret.
4. Supabase > Authentication > URL Configuration > **Redirect URLs**: add
   `ctpatinspection://auth-callback`. Without this Supabase refuses to send the user back
   to the app. (To try it in Expo Go, also add `exp://**`.)

A Google user needs no email code (Google has verified the address) and no password. Their
account is created the first time they use the button. Because of that, **anyone with a
Google account can register**; see section 5.

## 4. Custom SMTP (required for real users)

Supabase's built-in email sender only delivers to **members of your Supabase
organization** and is heavily rate limited. It is meant for testing. Until a custom
SMTP server is configured, a driver who signs up will never receive a code.

Authentication > Emails > SMTP Settings (or Settings > Auth > SMTP): enable custom SMTP
with the host, port, username, password and sender address of a mail service (a
transactional email provider, or your company's mail system). Supabase connects to it
itself, so this works from any Render plan.

Use a sender address on a domain you control and add the provider's SPF and DKIM DNS
records, or the codes land in spam.

After enabling it, review Authentication > Rate Limits: the default allows few emails
per hour.

## 5. Before opening sign-up to the public

Anyone with the app can now create an account, and the backend accepts every verified
Supabase user. Decide who may register:

- Restrict to your own staff: turn sign-ups off and create users by invitation from
  Authentication > Users.
- Or keep it open and add a CAPTCHA (Authentication > Bot and Abuse Protection) and
  per-user limits in the backend.

If only certain people may register, a Supabase "before user created" auth hook can allow
only approved emails or domains (check that your plan includes hooks); it covers both
email and Google sign-ups.

For email sign-ups the name and truck number are saved in the account's user metadata. Google
users have the name Google gives, and no truck number. The user can edit
that metadata, so treat it as a label and never as proof of identity or permission.

## Testing the real flow

1. Add your own email address as a member of the Supabase organization (works even
   before custom SMTP).
2. Create an account in the app with that address.
3. Read the code from the email, enter it, and confirm you land on the home screen.
4. Use "Forgot password?" with the same address and set a new password.
5. Try an address that has no account: the app must show the same screens, and no
   email arrives.
6. In the dashboard, Authentication > Users > your user > **Send password recovery**. Open
   the email on the phone, tap the button: the app opens on "Choose a new password". Save
   one; you and `ADMIN_NOTIFY_EMAIL` each get a "password changed" email.
7. **Send magic link** to the same user and tap it on the phone: you land on the home screen.
8. Tap the same magic link again: the app says it has expired or was already used.
9. Tap "Continue with Google" on a phone with a build that has the app's `ctpatinspection`
   link scheme (an EAS build, not the browser): choose an account and confirm you land on
   the home screen. Closing Google's window must return to the sign-in screen quietly.
