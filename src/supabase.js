import { createClient } from '@supabase/supabase-js';

// Both values are public by design. What they can do is limited by the access
// rules in supabase/migrations.
export const supabase = createClient(
  'https://fpgrghfzlpfxoshlamjo.supabase.co',
  'sb_publishable_NPOaC0P4Yx5KfJ2f7NHKtQ_oK317wRY',
);

export const PHOTO_BUCKET = 'eda-order-photos';
export const photoPath = (orderId, index) => `${orderId}/${index}.jpg`;
