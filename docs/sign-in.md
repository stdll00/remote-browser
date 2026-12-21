# Sign in to Remote Browser

Use a private HTTPS address reachable from both devices. The proxy must preserve the
Host header and support WebSockets. Keep the gateway and browser debugging ports private.
All three methods grant full access to the same browser. Only approve trusted devices.

## Connect a display or Android WebView

1. Open the gateway on the display. Choose **Sign in with another device**, then **Show my code**.
2. Open the displayed address on a phone or computer. It ends in `/gate/approve`.
   Check the hostname before entering your password or choosing Google.
3. Enter the eight digits from your own screen and choose **Approve full access**.
   The display connects automatically. It needs first-party cookies and JavaScript.

The code expires in five minutes and can be approved once. Only the browser holding
the original secure pairing cookie can redeem it. An existing signed-in driver can
approve directly. A read-only session cannot approve. Requests are rate limited and
pending approvals live only in gateway memory. Restarting the gateway cancels them.
The two-screen flow was tested in separate Chromium contexts at 1280×800 and 390×780.
Echo Show Silk hardware compatibility remains unverified.

## Optional Google sign-in

In Google Cloud, create an OAuth client of type **Web application** and register
`https://browser.example.org/gate/google/callback` as the authorized redirect URI.
Replace the example hostname with the HTTPS hostname of your gateway. Configure
the consent screen and any test users required by Google.

Set all four values in the gateway environment or Compose `.env`.

```dotenv
MIRROR_PUBLIC_ORIGIN=https://browser.example.org
MIRROR_GOOGLE_CLIENT_ID=your-web-client-id
MIRROR_GOOGLE_CLIENT_SECRET=your-web-client-secret
MIRROR_GOOGLE_ALLOWED_EMAILS=owner@example.org
```

Use an origin without a trailing slash. Separate multiple owner email addresses
with commas. Keep the client secret on the gateway. Restart the gateway after
configuration changes. Leaving the three Google settings empty disables Google.
Partial configuration prevents startup. Keep a strong `MIRROR_ACCESS_PASSWORD`
as a fallback. Embedded browsers can block Google sign-in, so use the phone flow
with a regular browser on the phone.

The gateway exchanges an authorization code with PKCE, checks a single-use state
bound to the initiating browser, and reads the verified email from Google's UserInfo
endpoint. It requests only identity and email. It does not sign the remote page in
to Google or save Google tokens. An allowed address grants driver access, so review
the list when an address changes owners.

## Remove access

Sign-in cookies can last up to 60 days. Clear site data on a shared display when
finished. To revoke all existing access, rotate **both** `MIRROR_ACCESS_SECRET` and
`MIRROR_AUTH_SECRET` and restart the gateway. If both use temporary random defaults,
a restart suffices. Changing the password or email list alone does not revoke issued
cookies.
