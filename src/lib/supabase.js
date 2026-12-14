import { createClient } from "@supabase/supabase-js";
import { getOrCreateDeviceId } from "../utils/deviceId";

// עכשיו השמות תואמים בול למה שכתבת בקובץ ה-.env!
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY;

// The device ID identifies anonymous guests. It is attached to every request as
// the `x-device-id` header, which the row-level-security policies read via
// current_setting('request.headers') to scope guest writes to their own rows.
//
// The header is read per request, not once at startup: "switch guest" on the
// event page rotates the ID (rotateDeviceId), and a header fixed at load time
// would keep sending the previous guest's ID, so the new guest's writes would
// fail RLS until a reload.
const fetchWithDeviceId = (input, init = {}) => {
  const headers = new Headers(init.headers);
  headers.set("x-device-id", getOrCreateDeviceId());
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: {
    fetch: fetchWithDeviceId,
  },
});
