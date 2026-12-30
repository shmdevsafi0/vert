import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { restoreChefSession } from "../lib/sessionStore";
import { hasAnyOfflineAccess } from "../lib/offline";
import { hasFieldAccess } from "../lib/offline/teamAccess";

interface RequireAuthProps {
  children: ReactNode;
  allowOfflineAccess?: boolean;
  chefOnly?: boolean;
}

type GuardState = "checking" | "allowed" | "denied";

export default function RequireAuth({ children, allowOfflineAccess = false, chefOnly = false }: RequireAuthProps) {
  const location = useLocation();
  const [state, setState] = useState<GuardState>("checking");

  useEffect(() => {
    let cancelled = false;
    setState("checking");

    (async () => {
      try {
        const session = await restoreChefSession();
        if (session) return "allowed";
        if (!chefOnly && (await hasFieldAccess())) return "allowed";
        if (allowOfflineAccess && (await hasAnyOfflineAccess())) return "allowed";
      } catch {
        // Toute erreur de lecture du stockage est traitée comme "non connecté".
      }
      return "denied";
    })().then((result) => {
      if (!cancelled) setState(result);
    });

    return () => {
      cancelled = true;
    };
  }, [allowOfflineAccess, chefOnly, location.pathname]);

  if (state === "checking") {
    return <div className="min-h-screen bg-brand-50" />;
  }

  if (state === "denied") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}
