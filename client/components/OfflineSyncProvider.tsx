import { useEffect, useRef } from "react";
import { runReconnectSync, hasAnyOfflineAccess } from "../lib/offline";
import { flushOutbox } from "../lib/offline/outbox";
import { flushScanQueue, getScanQueueLength } from "../lib/offline/scanQueue";
import { isChefLoggedIn } from "../lib/authService";
import { sleep } from "../lib/network";

/**
 * Synchronisation hors ligne — monté une fois à la racine (App.tsx).
 *
 * Rôle :
 *  - rafraîchir le cache de la liste des rapports au retour du réseau ;
 *  - rejouer la file d'attente des documents créés hors ligne ;
 *  - réagir à `online`, au retour de visibilité de l'onglet et à un
 *    intervalle de secours (certains navigateurs mobiles n'émettent pas
 *    `online` de façon fiable).
 *
 * Un verrou empêche deux passages simultanés. Aucune boucle infinie : le
 * prochain passage n'est planifié qu'en cas d'éléments encore en attente, et
 * avec un délai croissant.
 */
export default function OfflineSyncProvider() {
  const syncInFlight = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let disposed = false;

    const scheduleRetry = (pending: number, attempt: number) => {
      if (disposed || pending === 0) return;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      const delay = Math.min(120_000, 15_000 * 2 ** Math.min(attempt, 3));
      retryTimer.current = setTimeout(() => void run(), delay);
    };

    async function run() {
      if (syncInFlight.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;

      const eligible = (await isChefLoggedIn()) || (await hasAnyOfflineAccess());
      if (!eligible) return;

      syncInFlight.current = true;
      try {
        // D'abord les écritures en attente (elles portent les données du chef),
        // puis le rafraîchissement du cache de lecture.
        const stats = await flushOutbox();
        await flushScanQueue();
        const scanPending = await getScanQueueLength();
        await runReconnectSync();
        scheduleRetry(stats.pending + scanPending, 0);
      } catch (error) {
        console.warn("[offline] sync failed:", error instanceof Error ? error.message : error);
        scheduleRetry(1, 1);
      } finally {
        syncInFlight.current = false;
      }
    }

    const handleOnline = () => void run();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void run();
    };

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibility);

    // Démarrage : laisse l'application finir de monter avant de solliciter
    // le réseau (et évite une rafale au chargement à froid).
    void sleep(1_500).then(() => void run());

    // Filet de sécurité pour les navigateurs qui ne signalent pas `online`.
    const interval = setInterval(() => {
      if (typeof navigator === "undefined" || navigator.onLine) void run();
    }, 5 * 60_000);

    return () => {
      disposed = true;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return null;
}
