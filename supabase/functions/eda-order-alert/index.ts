// Emails Ella when a new order comes in. The order form calls this straight
// after an order is saved.
//
// Anyone can call it, so it trusts nothing but the order number: the order is
// read from the database, it has to be less than an hour old, and each order
// is announced once.
//
// It sends through the Resend account this Supabase project already uses for
// another app (the RESEND_API_KEY secret), from orders@elladarcy.art, a domain
// verified in that account. To use a different key or sender, set
// EDA_RESEND_API_KEY or EDA_ALERT_FROM; those win. It only reads the shared
// secret and never changes it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { alertEmail, ORDER_ID } from './message.js';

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
  const from = Deno.env.get('EDA_ALERT_FROM') ?? 'Ella’s Art orders <orders@elladarcy.art>';
  if (!resendKey) return answer({ sent: false, reason: 'not set up' });

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), { auth: { persistSession: false } });
  const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  // Marking the order and reading it happen in one step, so two calls at once can't both send.
  const { data: order, error } = await db.from('eda_orders')
    .update({ alerted_at: new Date().toISOString() })
    .eq('id', id).is('alerted_at', null).gt('created_at', anHourAgo)
    .select('id, size, pets, pet_names, needed_by')
    .maybeSingle();
  if (error) {
    console.error(error);
    return answer({ error: 'Could not read the order' }, 500);
  }
  if (!order) return answer({ sent: false, reason: 'already sent, or not a new order' });

  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}` },
    body: JSON.stringify(alertEmail(order, {
      to: Deno.env.get('EDA_ALERT_TO') ?? 'orders@elladarcy.art',
      from,
      trackerUrl: Deno.env.get('EDA_TRACKER_URL') ?? 'https://elladarcy.art/orders/',
    })),
  }).catch((problem) => problem);
  if (!(sent instanceof Response) || !sent.ok) {
    console.error('Email not sent', sent instanceof Response ? `${sent.status} ${await sent.text()}` : sent);
    // Let a later call try again.
    await db.from('eda_orders').update({ alerted_at: null }).eq('id', id);
    return answer({ error: 'The email service did not take the email' }, 502);
  }
  // Resend's id for the email, so that it can be looked up there if it doesn't arrive.
  const receipt = await sent.json().catch(() => ({}));
  console.log(`Order alert for ${order.id} accepted by Resend as ${receipt?.id ?? 'unknown'}`);
  return answer({ sent: true });
});
