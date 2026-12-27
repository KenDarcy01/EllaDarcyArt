# Ella Darcy Art

A one-page site for ordering pet portraits, linked from Instagram, plus a private order tracker.

- `/` gallery, prices and order form
- `/orders/` private tracker: orders, photos, status, deposit and balance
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

Every push to `main` is tested and then deployed by GitHub Actions.

## Changing the site

Prices, sizes, Instagram handle, gallery and "orders closed" are all in `src/config.js`. Pictures go in `public/gallery/`.
Set `preview: false` when the placeholders are gone.

## Logo and look

The look is "Sketchbook": dotted paper, pencil yellow `#F7C331`, graphite `#26262B`, eraser pink `#F49FB0`, headings in Shantell Sans and text in DM Sans. The logo files are in `brand/` as SVG, with the lettering already turned into shapes, so they look the same on any computer.

## Taking payment

Create one [Stripe payment link](https://dashboard.stripe.com/payment-links) for each deposit amount and paste it into
`depositLinks` in `src/config.js`. After ordering, the customer gets a button to pay the deposit. The order number is
passed to Stripe as the client reference ID, so payments can be matched to orders. Where there is no link, the customer
is told a payment link will follow. Tick "Deposit paid" and "Balance paid" in the tracker by hand.

## Good to know

- There is no email when an order arrives. The tracker refreshes once a minute while it is open.
- At most 50 orders a day are accepted, so junk orders can't fill the shared project.
- Photos can be uploaded for an hour after an order is placed. Delete finished orders to free up space.

## Working on the code

    npm install
    npm run dev    # uses the real Supabase project, so delete any test orders
    npm test       # checks who can read and write orders, without touching the real project
