import { getCurrentChef } from "../authService";
import { isDeviceTrusted } from "./deviceTrust";
import { hasFieldAccess } from "./teamAccess";

/**
 * Unifies the two independent offline trust mechanisms — personal
 * device trust (deviceTrust.ts, tied to a chef login) and the shared
 * field/team key (teamAccess.ts, anonymous) — behind one predicate.
 *
 * Both mechanisms grant the same offline capability: reading the
 * report cache from IndexedDB. Neither grants access to the online API
 * (that always requires the session JWT handled by client/lib/api.ts).
 */
export async function hasAnyOfflineAccess(): Promise<boolean> {
  const chef = await getCurrentChef();
  if (chef && (await isDeviceTrusted(String(chef.id)))) {
    return true;
  }
  return hasFieldAccess();
}
