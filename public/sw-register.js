/*
 * Enregistrement du service worker (voir public/sw.js).
 *
 * Fichier séparé plutôt qu'un script inline dans index.html : la CSP de
 * production (`script-src 'self'`) bloque les scripts inline, ce qui
 * empêchait l'enregistrement du service worker et donc le chargement de
 * l'app hors ligne. Il reste un script classique (pas un module) pour
 * s'exécuter même si le bundle React plante.
 *
 * Ignoré en développement : le SW ne met en cache que la sortie build
 * (/assets/), qui n'existe pas avec `vite dev`.
 */
if ("serviceWorker" in navigator && location.hostname !== "localhost") {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function (error) {
      console.warn("[offline] Service worker registration failed:", error);
    });
  });
}
