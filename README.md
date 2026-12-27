# Ella Darcy Art

A one-page site for ordering pet portraits, linked from Instagram, plus a private order tracker.

- `/` gallery, prices and order form
- `/orders/` private tracker: orders, photos, status, deposit and balance
- `/privacy/` what is collected and why

It runs on Firebase's free Spark plan: Hosting, Firestore and Google sign-in. Customers' photos are shrunk
in their browser and kept in Firestore, because Cloud Storage needs the paid Blaze plan.

## First-time setup

In the [Firebase console](https://console.firebase.google.com/project/elladarcyart/overview):

1. **Firestore Database > Create database.** Choose production mode and a European location. The location can't be changed later.
2. **Authentication > Sign-in method.** Turn on Google.
3. **Project settings > General > Your apps.** Add a web app and tick the box to set up Firebase Hosting.
4. **Firestore > Data.** Create a collection called `admins`. For each person who may see orders, add a document whose
   ID is their Google email address in lower case. The document can be otherwise empty.

For deploys, create a service account key with the *Firebase Admin* and *Service Usage Consumer* roles and save the
whole JSON file as a repository Actions secret named `FIREBASE_SERVICE_ACCOUNT`. Never commit the file: this repository is public.

Every push to `main` is tested and then deployed by GitHub Actions.

## Changing the site

Prices, sizes, Instagram handle, gallery and "orders closed" are all in `src/config.js`. Pictures go in `public/gallery/`.
Set `preview: false` when the placeholders are gone.

If you use your own domain, add it under **Authentication > Settings > Authorized domains** or sign-in to `/orders/` will fail.

## Taking payment

Create one [Stripe payment link](https://dashboard.stripe.com/payment-links) for each deposit amount and paste it into
`depositLinks` in `src/config.js`. After ordering, the customer gets a button to pay the deposit. The order number is
passed to Stripe as the client reference ID, so payments can be matched to orders. Where there is no link, the customer
is told a payment link will follow. Tick "Deposit paid" and "Balance paid" in the tracker by hand.

## Good to know

- There is no email when an order arrives. Check `/orders/`, which updates by itself while open.
- The free plan stores 1 GiB. An order takes up to 5 MB, so delete finished orders you no longer need.
- To limit junk orders, turn on Firebase App Check.

## Working on the code

    npm install
    npm run emulators   # local Firestore and sign-in, needs Java 25
    npm run dev         # in a second terminal
    npm test            # checks who can read and write orders
