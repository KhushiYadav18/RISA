import { createClient } from "@supabase/supabase-js";

// Server-side only (uses the service-role key). Never import this from a "use client" file.
// fetch is forced to no-store so edits show up immediately (Next.js caches fetch by default).
export function sb() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}
