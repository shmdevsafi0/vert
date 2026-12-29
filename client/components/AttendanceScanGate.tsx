import { useCallback, useEffect, useState } from 'react';
import AttendanceScan from '../pages/AttendanceScan';
import { getCachedMembers } from '../lib/offline/membersCache';

export default function AttendanceScanGate() {
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      setReady((await getCachedMembers()).length > 0);
    } catch {
      setReady(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  if (ready) return <AttendanceScan />;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 text-center shadow-md">
        {loading ? (
          <p className="text-sm text-gray-600">Chargement des membres...</p>
        ) : (
          <>
            <p className="text-sm text-gray-700">La liste des membres n’est pas disponible. Connectez-vous à internet, puis réessayez.</p>
            <button onClick={() => void loadMembers()} className="btn btn-primary mt-5">
              Réessayer
            </button>
          </>
        )}
      </div>
    </main>
  );
}
