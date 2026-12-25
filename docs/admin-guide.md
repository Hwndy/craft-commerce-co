# Admin guide

A plain-English guide to running the ALL LIFE website day to day. This
covers the admin area at `/admin` — not the one-off setup steps (inviting
your account, turning on two-factor authentication for the first time,
wiring up publishing), which are in `docs/admin-setup.md` instead.

## 1. Signing in

Go to `/admin/login` on your phone or laptop and enter the email and
password you set when you accepted your invite.

[Screenshot: the sign-in screen]

If you've set up two-factor authentication (see the next section), you'll
be asked for a 6-digit code from your authenticator app straight after.

[Screenshot: the 6-digit code screen]

Forgotten your password? Select **Forgot password?** on the sign-in screen
and follow the link that's emailed to you.

## 2. Two-factor authentication

Two-factor authentication (sometimes called "2FA" or "MFA") adds a second
step to signing in — a 6-digit code from an app on your phone, alongside
your password — so a stolen password alone can't get into the admin area.

The first time, select **Two-factor authentication** (in the sidebar on a
laptop, or in the top bar on a phone) and follow the on-screen steps:

1. Install an authenticator app if you don't already have one (Google
   Authenticator and 1Password both work).
2. Scan the QR code shown on screen with that app — or, if you can't scan
   it, type the short code shown underneath into the app by hand.
3. Type the 6-digit code the app now shows you back into the website to
   finish setting it up.

[Screenshot: the QR code and 6-digit code entry screen]

From then on, every sign-in asks for a fresh 6-digit code from the same
app.

## 3. Products

Go to **Products** to see every belt in your catalogue.

[Screenshot: the products list]

- **Add a new one**: select **New product**, fill in the name, price and
  description, and select **Save**. You'll then be taken to that product's
  own page to add its pictures and video.
- **Add pictures or a turntable video**: once a product has been saved,
  scroll down to **Poster picture**, **Gallery pictures** and **Turntable
  video** to choose files from your phone or computer. Each one uploads
  and shows its progress; you'll see "Done" once it's finished.
- **Publish it**: a product needs a poster picture before you can turn on
  **Published** — until then it's saved but not visible on the site. The
  poster and the **Published** switch only take effect once you select
  **Save** — turning the switch on by itself doesn't publish it.
- **Reorder**: use the up/down arrows next to a product to move it earlier
  or later in the list.
- **Mark as available, made to order, or sold**, and **on sale**: these are
  on the product's own page.
- **Delete**: on the product's own page, select **Delete** and confirm.
  This can't be undone.

[Screenshot: a single product's edit screen, with pictures attached]

## 4. Photos

Go to **Photos** to manage your photo sets (groups of pictures, such as a
behind-the-scenes shoot).

[Screenshot: the photo sets list]

- **Add a new set**: select **New photo set**, give it a title, and save.
  Then upload the pictures that belong to it.
- **Reorder photos within a set**, and **edit a photo's caption or date**,
  from the set's own page.
- **Publish or unpublish a set** to show or hide it on the site — this only
  takes effect once you select **Save** on the set's own page.

The film itself (the short video visitors watch when they first arrive) is
shown here too, but read-only — replacing it needs a developer's help, so
get in touch if you need a new one uploaded.

## 5. Pages

Go to **Pages** to edit the Contact page's wording, and the search-result
title and description for the home page.

[Screenshot: the pages list]

Select **Contact** to change the text shown on the Contact part of the
site, plus its own search-result title and description. A live preview
below the form shows roughly how it'll look as you type. Select **Save**
when you're happy.

The search-result title and description fields can be saved on both
Contact and Home, but they don't appear in search results yet — that
wiring is planned for a later phase, so treat them as a draft for now
rather than something live.

[Screenshot: the Contact page editor with its live preview]

## 6. Layout

Go to **Layout** to see every item on the board (the pannable, zoomable
view visitors explore) and nudge its position, size or rotation with exact
numbers.

[Screenshot: the layout screen]

**Auto layout** regenerates a tidy ring-and-spiral arrangement automatically
if things get messy. There's no drag-and-drop here — everything is typed
numbers — and nothing on the public site reads these numbers yet, so a
change here doesn't show up on the board at all for now; ask if you're not
sure whether that's changed for a particular item.

## 7. Enquiries

Go to **Enquiries** to see messages visitors have sent through the Shop's
enquiry form.

[Screenshot: the enquiries inbox]

- Unread messages are shown in bold with a dot next to the name. Select a
  message to read it in full, including which product (if any) it's about.
- **Mark read / Mark unread** toggles that state from the list or the
  message's own screen.
- Use the **status** dropdown next to a message (e.g. "New", "Actioned") to
  keep track of where you are with it.
- **Export CSV** downloads every enquiry as a spreadsheet file you can open
  in Excel, Numbers or Google Sheets. It's greyed out for a moment if
  another change is still saving, so the download always matches what's on
  screen.

## 8. Publishing changes

Whatever section you're in, the **Publish changes** button in the top bar
rebuilds the public site with whatever you've already saved — it doesn't
hold your edits for you, and it doesn't save anything itself. A product,
photo set or page you haven't saved yet stays unsaved; pressing this
button won't save it. The reverse is also worth knowing: selecting
**Save** on a published product, a published photo set, or the Contact
page updates what visitors see straight away, before you've pressed
**Publish changes** at all — so only save any of those once you're happy
for visitors to see the change.

[Screenshot: the "Publish changes" button and status line]

The text next to the button tells you what's happening: "Not published
yet", "Site updating" for a few minutes after you publish, or "Last
published [time]" once it's done. That records that a publish was
requested at that time, not a confirmation that the rebuild itself
finished successfully — if the site doesn't look updated a few minutes
after "Last published" changes, get in touch rather than assuming
something's wrong with this screen. You can only publish once a minute,
so a second press right after the first won't do anything extra — just
wait a moment and try again if you need to.

## 9. Signing out

Select **Sign out** (sidebar on a laptop, top bar on a phone) when you're
done, especially on a shared or public device.
