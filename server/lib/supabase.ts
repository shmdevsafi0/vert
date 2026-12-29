import "dotenv/config";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import WebSocket from "ws";
import { createStubClient } from "./supabaseStub";
import { isLoadTestStubEnabled } from "./env";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const REQUEST_TIMEOUT_MS = 5_000;

const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
      : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

let cachedClient: SupabaseClient | null = null;
let cachedStub: SupabaseClient | null = null;

export function getServerSupabase() {
  // Chemin de test de charge : jamais actif sans SUPABASE_STUB=1 explicite.
  if (isLoadTestStubEnabled()) {
    if (!cachedStub) cachedStub = createStubClient();
    return cachedStub;
  }

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing server Supabase configuration");
  }

  // Un seul client par instance : recréer un client (et son pool de
  // connexions) à chaque requête était inutile.
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: fetchWithTimeout,
        // Aucune clé service role dans les journaux d'erreurs du SDK.
        headers: { "X-Client-Info": "qada-chefs-api" },
      },
      realtime: {
        transport: WebSocket as any,
      },
    });
  }

  return cachedClient;
}
