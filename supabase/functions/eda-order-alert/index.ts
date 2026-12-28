// Sends two emails when a new order comes in: one to Ella, and one to the
// customer to say the request arrived. The order form calls this straight
// after an order is saved, and again once the photos are in.
//
// Anyone can call it, so it trusts nothing but the order number: the order is
// read from the database, it has to be less than an hour old, and each email
// goes out once per order. The customer's email only goes once all the photos
// have arrived, uses fixed wording, and no address gets more than three a day.
//
// It sends through the Resend account this Supabase project already uses for
// another app (the RESEND_API_KEY secret), from addresses at elladarcy.art, a
// domain verified in that account. To use a different key or sender, set
// EDA_RESEND_API_KEY, EDA_ALERT_FROM or EDA_CONFIRM_FROM; those win. It only
// reads the shared secret and never changes it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { alertEmail, confirmationEmail, ORDER_ID } from './message.js';

const PHOTO_BUCKET = 'eda-order-photos';
const CONFIRMATIONS_PER_ADDRESS_A_DAY = 3;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

// Newer projects name their keys; older ones have a single service key.
function secretKey(): string {
  try {
    const named = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
    if (named) return named;
  } catch { /* fall through to the older key */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return answer({ error: 'POST only' }, 405);

  const { id } = await request.json().catch(() => ({}));
  if (typeof id !== 'string' || !ORDER_ID.test(id)) return answer({ error: 'Not an order number' }, 400);

  const resendKey = Deno.env.get('EDA_RESEND_API_KEY') ?? Deno.env.get('RESEND_API_KEY');
  if (!resendKey) return answer({ sent: false, reason: 'not set up' });

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), { auth: { persistSession: false } });
  const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const aDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // Marks one of the two emails as sent, if it hasn't been. Marking and reading
  // happen in one step, so two calls at once can't both send.
  const claim = async (column: 'alerted_at' | 'confirmed_at') => {
    const { data, error } = await db.from('eda_orders')
      .update({ [column]: new Date().toISOString() })
      .eq('id', id).is(column, null).gt('created_at', anHourAgo)
      .select('id, name, email, size, pets, pet_names, needed_by, photo_count')
      .maybeSingle();
    if (error) console.error(`Could not mark ${column} for ${id}`, error);
    return data;
  };
  // Lets a later call try again.
  const release = (column: 'alerted_at' | 'confirmed_at') => db.from('eda_orders').update({ [column]: null }).eq('id', id);

  const send = async (what: string, email: Record<string, unknown>) => {
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify(email),
    }).catch((problem) => problem);
    if (!(sent instanceof Response) || !sent.ok) {
      console.error(`${what} for ${id} not sent`, sent instanceof Response ? `${sent.status} ${await sent.text()}` : sent);
      return false;
    }
    // Resend's id for the email, so that it can be looked up there if it doesn't arrive.
    const receipt = await sent.json().catch(() => ({}));
    console.log(`${what} for ${id} accepted by Resend as ${receipt?.id ?? 'unknown'}`);
    return true;
  };

  const { data: order, error } = await db.from('eda_orders')
    .select('email, photo_count, alerted_at, confirmed_at')
    .eq('id', id).gt('created_at', anHourAgo).maybeSingle();
  if (error) {
    console.error(error);
    return answer({ error: 'Could not read the order' }, 500);
  }
  if (!order) return answer({ sent: false, reason: 'not a new order' });

  // The customer's email first, so that Ella's can say whether it went.
  let customerTold = Boolean(order.confirmed_at);
  if (!customerTold) {
    const [photos, recent] = await Promise.all([
      db.storage.from(PHOTO_BUCKET).list(id),
      db.from('eda_orders').select('id', { count: 'exact', head: true })
        .ilike('email', order.email.replace(/[\\%_]/g, '\\$&')).not('confirmed_at', 'is', null).gt('confirmed_at', aDayAgo),
    ]);
    const photosIn = !photos.error && (photos.data?.length ?? 0) >= order.photo_count;
    const underLimit = !recent.error && (recent.count ?? 0) < CONFIRMATIONS_PER_ADDRESS_A_DAY;
    if (photosIn && !underLimit) console.log(`No customer email for ${id}: that address has had ${recent.count} today`);
    if (photosIn && underLimit) {
      const claimed = await claim('confirmed_at');
      if (claimed) {
        customerTold = await send('Customer email', confirmationEmail(claimed, {
          from: Deno.env.get('EDA_CONFIRM_FROM') ?? 'Ella’s Art <hello@elladarcy.art>',
        }));
        if (!customerTold) await release('confirmed_at');
      }
    }
  }

  let alerted = Boolean(order.alerted_at);
  if (!alerted) {
    const claimed = await claim('alerted_at');
    if (claimed) {
      alerted = await send('Order alert', alertEmail(claimed, {
        to: Deno.env.get('EDA_ALERT_TO') ?? 'orders@elladarcy.art',
        from: Deno.env.get('EDA_ALERT_FROM') ?? 'Ella’s Art orders <orders@elladarcy.art>',
        trackerUrl: Deno.env.get('EDA_TRACKER_URL') ?? 'https://elladarcy.art/orders/',
        customerTold,
      }));
      if (!alerted) await release('alerted_at');
    }
  }

  return answer({ alerted, customerTold });
});
