# Ella’s Art

A one-page site for ordering pet portraits, linked from Instagram, plus a private order tracker.

- `/` gallery, prices and order form
- `/orders/` private tracker: orders, photos, status, deposit and balance
- `/guide/` how orders work, written for Ella. Nothing links to it and search engines skip it, but anyone with the address
  can open it. When a button or step in `/orders/` changes, update it and its pictures in `public/guide/`
- `/privacy/` what is collected and why

The site is hosted on Firebase Hosting. Orders, photos and the tracker's sign-in are in the shared Supabase project
"Family Quiz", where everything belonging to this site starts with `eda_` or `eda-`.

## Database

The tables, photo storage and access rules are in `supabase/migrations`. Other apps keep their own migrations in the
same Supabase project, so apply new files here one at a time. Don't run `supabase db push` or `db reset` from this repository.

Customers can send an order but never read one. Only users listed in `eda_admins` can open `/orders/`. To add someone:

1. In Supabase, **Authentication > Users > Add user**, with an email and a password.
2. In the SQL editor, run this with their email:

       insert into public.eda_admins (user_id) select id from auth.users where email = 'name@example.com';

## Deploys

For deploys, create a service account key with the *Firebase Admin* and *Service Usage Consumer* roles and save the
whole JSON file as a repository Actions secret named `FIREBASE_SERVICE_ACCOUNT`. Never commit the file: this repository is public.

Every push to `main` is tested and then deployed by GitHub Actions. Browsers check for a new version of each page every
time it is opened (`no-cache` in `firebase.json`), because the files an old page points to are gone after a deploy.

## Changing the site

Prices, sizes, Instagram handle, gallery and "orders closed" are all in `src/config.js`. Pictures go in `public/gallery/`.
`preview: true` puts a preview banner on the site and asks search engines to skip it. It is off now.

## Logo and look

The look is "Sketchbook": dotted paper, pencil yellow `#F7C331`, graphite `#26262B`, eraser pink `#F49FB0`, headings in Shantell Sans and text in DM Sans. The logo files are in `brand/` as SVG, with the lettering already turned into shapes, so they look the same on any computer.

## Orders and invoices

Each order in `/orders/` is a timeline of steps with one main button for the step it is on: check the photo and details,
confirm the price, get the deposit, paint, ask for the balance, get the balance, post. The step is worked out in
`src/steps.js` from what is saved on the order and its invoice. "More options" on an order goes back a step, changes the
invoice, or cancels or deletes the order.

The page can be added to a phone's home screen (`public/orders/app.webmanifest`, for `/orders/` only). It has no service
worker on purpose, so nothing about customers is stored for offline use and an update can't leave old files behind. On a phone, a banner shows how to add it (`src/install.js`).

- One numbered invoice (EA-1001 onwards) covers the whole order. It asks for the deposit, then the balance, and becomes
  the receipt once both are paid. With a deposit of 0 it asks for one payment, before painting.
- The artist shares or downloads the PDF and emails it herself. Nothing is sent automatically.
- Her legal name, address and bank details go in "Your details for invoices" at the bottom of `/orders/`. They are kept
  in the database and must never be added to this repository, which is public.
- Invoices stay under "All invoices" when an order is deleted, because tax records have to be kept.
- They show no VAT. If she registers for VAT, the invoices need changing first.

The fonts in `src/fonts` are DM Sans and Shantell Sans (SIL Open Font License), as whole files that a PDF can embed.

## New order emails

When an order comes in, the order form calls the `eda-order-alert` function in Supabase (its code is in
`supabase/functions/eda-order-alert/`). It sends two emails, both in the site's look, with a plain-text copy for email
apps that want one:

- **To Ella**, at orders@elladarcy.art: the order number, pet names and size, with a button that opens `/orders/`. It
  leaves out the customer's name, email and address.
- **To the customer**, from hello@elladarcy.art: a short "your request has arrived" note with their order number. It
  promises nothing about price or date. Ella confirms those herself.

The customer's email goes to whatever address was typed into a public form, so it is kept tight: the wording is fixed,
what the customer typed is cut down to plain words (no links or numbers), it goes once per order and only after all the
photos have arrived, and one address gets at most three a day. If it can't be sent, the order and Ella's email still go
through, and Ella's email says whether the customer was told.

Both go through [Resend](https://resend.com), using the account this Supabase project already has for another app: the
`RESEND_API_KEY` secret. elladarcy.art is verified in that account. The function only reads that secret. If Resend
refuses an email, the reason is in the function's logs in Supabase. The picture at the top of the emails is
`public/email-header.png`, served from the site.

Optional secrets, set under Edge Functions, then Secrets (never in this repository): `EDA_ALERT_TO` (who gets Ella's
email), `EDA_ALERT_FROM` and `EDA_CONFIRM_FROM` (who each email is from), `EDA_TRACKER_URL` (the link in Ella's email)
and `EDA_RESEND_API_KEY` (a separate key just for this).

## Customers' photos

The privacy page says pet photos are deleted three months after an order is finished. When an order has been "Posted" or
"Cancelled" for three months, its card in `/orders/` shows a reminder with a **Delete photos** button. Deleting an order
also deletes its photos.

## Taking payment

Customers pay from the payment details on their invoice: half as a deposit, the rest once they have seen the finished
portrait. The site itself takes no payments. The artist presses "Deposit received" and "Balance received" in the tracker when the money arrives.

Card payments are optional and not set up. To add them, create a payment link (for example a
[Stripe payment link](https://dashboard.stripe.com/payment-links)) for each deposit amount and paste it into `depositLinks`
in `src/config.js`: the customer then gets a button to pay the deposit straight after ordering, with the order number
passed along as the client reference ID. A link can also be put on a single invoice, which shows it as a button.

## Good to know

- There is no email when an order arrives. The tracker refreshes once a minute while it is open.
- At most 50 orders a day are accepted, so junk orders can't fill the shared project.
- Photos can be uploaded for an hour after an order is placed. Delete finished orders to free up space.

## Working on the code

    npm install
    npm run dev    # uses the real Supabase project, so delete any test orders
    npm test       # checks access rules, invoices and PDFs, without touching the real project
