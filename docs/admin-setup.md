# Admin setup (owner/developer steps outside the codebase)

This covers the Supabase dashboard steps needed to get the owner a working
admin account. Nothing here can be scripted from inside this repo — the
dashboard changes and the owner's own email/password/MFA steps have to
happen for real.

## 1. Disable public sign-ups

Supabase dashboard → **Authentication** → **Providers** → **Email** →
turn off **"Allow new users to sign up"**. This repo's own client code never
exposes a sign-up form (`/admin/login` only ever calls `signInWithPassword`),
but disabling it at the project level closes the Auth API itself, not just
the UI — belt and braces.

## 2. Invite the owner

Supabase dashboard → **Authentication** → **Users** → **Invite user** →
enter the owner's real email (`docs/decisions.md`'s "Owner questions that
block work" table — this is one of the inputs still needed). This sends a
real invite email with a link to set a password; the owner has to click it
and set their own password before the next step can find their account.

## 3. Grant the admin role

Once the owner has accepted the invite and set a password, from a machine
with `.env.local` set to the **real** project's `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` (never committed — `.env.local` is git-ignored):

```bash
npx tsx scripts/make-admin.ts owner@example.com
```

This sets `app_metadata.role = 'admin'` on their auth user — the same JWT
claim every RLS policy since Phase 1 (`public.is_admin()`) already checks.
Re-running it is harmless (it checks and no-ops if the role is already set).

## 4. Enable MFA for the owner

Once the owner can sign in at `/admin/login`, the login screen's own MFA
enrollment prompt (T2) walks them through adding a TOTP authenticator app.
This has to happen from their own signed-in session — nothing here can do
it for them.

## 5. Publish webhook (T10)

The admin's **Publish changes** button (top bar of every admin section)
inserts a row into `public.site_publishes` (migration 0016,
`docs/decisions.md` D-103). A Supabase Database Webhook turns that insert
into a call to Vercel's deploy hook, so the site rebuilds.

Until prerendering lands in Phase 5, the public site reads published
content from Supabase live, so edits already show without a rebuild. Set
this up anyway so publishing works the day prerendering ships.

One exception: **Layout** edits (the numeric x/y/size overrides and Auto
layout) don't show on the public site at all yet, with or without a
rebuild, because none of today's regions read that saved geometry
(`docs/decisions.md` D-96).

**Keep the deploy hook URL secret.** Anyone who has it can start builds on
the Vercel project. It goes only into the webhook config in the Supabase
dashboard: never into this repo, `.env.example`, a `VITE_` variable or a
chat message.

1. **Create the deploy hook in Vercel.** Project → **Settings** → **Git** →
   **Deploy Hooks** → name it `supabase-publish`, branch `main` → **Create
   Hook**, then copy the URL.
2. **Create the webhook in Supabase.** Dashboard → **Database** →
   **Webhooks** (on newer dashboards, **Integrations** → **Database
   Webhooks**) → **Create a new hook**:
   - Name: `publish-site`
   - Table: `site_publishes`
   - Events: **Insert** only
   - Type: **HTTP Request**, method **POST**
   - URL: the deploy hook URL from step 1
   - Leave the default `Content-type: application/json` header; Vercel
     ignores the body.
3. **Check it.** Sign in to `/admin`, press **Publish changes**, and watch a
   new deployment start under the Vercel project's **Deployments** tab
   within a few seconds. Supabase → **Database** → **Webhooks** shows each
   call and its response code if it doesn't.

Notes:

- A second publish within one minute of the last is refused by the
  database (the admin shows "published less than a minute ago"), so a
  double tap can't queue two builds.
- "Site updating" shows for five minutes after a publish. The admin can't
  see Vercel's real build status (that would need a Vercel API token in
  the browser), so it's a fixed window, not a live reading.
- To rotate the hook (for example if the URL leaks), delete it in Vercel,
  create a new one and paste the new URL into the same Supabase webhook.
- Production uses its own deploy hook and webhook (Phase 5 launch
  checklist).
