# PromptForge authentication deployment settings

PromptForge uses Supabase Auth with the PKCE flow. Email confirmation links must return to the app's callback route, not the Supabase dashboard URL or a local development server.

## Production values

- Canonical app URL: `https://promptforger-alpha.vercel.app`
- Callback URL: `https://promptforger-alpha.vercel.app/auth/callback`
- Vercel environment variable: `NEXT_PUBLIC_SITE_URL=https://promptforger-alpha.vercel.app` (Production target)

The app passes an explicit `emailRedirectTo` for signup and resend. The callback accepts both the PKCE `code` returned by Supabase's standard confirmation flow and `token_hash` links used by custom email templates. It validates the post-authentication path and never accepts an external `next` URL.

## Supabase Dashboard configuration

In Supabase Dashboard, open **Authentication → URL Configuration** for project `fxuyaarkwmhbyhtjrfor` and set:

1. **Site URL** to `https://promptforger-alpha.vercel.app`.
2. Add `https://promptforger-alpha.vercel.app/auth/callback` to **Redirect URLs**.
3. For Vercel preview deployments, add `https://*-victorikaraoha23-9911s-projects.vercel.app/auth/callback`.
4. For local development only, add `http://localhost:3000/auth/callback`.

Do not leave `http://localhost:3000` as the Site URL. Supabase uses Site URL as the fallback when a request does not provide an allowed redirect URL. Keep the production callback exact; use wildcards only for preview and local development.

## Confirmation email template

This app uses Supabase SSR with PKCE. In **Authentication → Email Templates → Confirm signup**, use the token-hash pattern and point it directly at the callback URL supplied by the app:

```html
<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">
  Confirm your email address
</a>
```

`RedirectTo` already contains `/auth/callback?next=/app`, because signup and resend pass that full URL as `emailRedirectTo`. Do not append another `/auth/callback` path. The callback verifies the token hash server-side, writes the session cookies, and then redirects to the validated internal destination.

The callback also accepts the PKCE `code` query parameter, so existing Supabase confirmation links using the built-in verification endpoint remain supported. For new templates, use the token-hash pattern above, which is the documented SSR/PKCE flow.

## Local development

Set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in `.env.local` only when intentionally testing the local app. Otherwise, use the production origin so email links opened on another device return to the deployed app.
