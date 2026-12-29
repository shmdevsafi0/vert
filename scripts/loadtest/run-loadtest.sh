#!/usr/bin/env bash
# Lance un serveur Qiadati instrumenté (base Supabase simulée) puis le test de
# charge, en échantillonnant CPU/RSS du processus serveur une fois par seconde.
#
# Usage :
#   scripts/loadtest/run-loadtest.sh <label> [users] [duration] [ramp] [port]
# Exemple :
#   scripts/loadtest/run-loadtest.sh after 200 180 30 3100
set -euo pipefail

LABEL="${1:-run}"
USERS="${2:-200}"
DURATION="${3:-180}"
RAMP="${4:-30}"
PORT="${5:-3100}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ "$#" -ge 5 ]; then shift 5; fi
EXTRA_ARGS=("$@")
OUT="${ROOT}/loadtest-results"

if [ ! -f "${ROOT}/dist/server/node-build.mjs" ]; then
  echo "Build serveur absent. Lancez npm run build d'abord." >&2
  exit 2
fi

mkdir -p "${OUT}"
export NODE_ENV=production
export PORT="${PORT}"
export PING_MESSAGE="pong"
# Test uniquement : base simulée, secrets factices, limiteurs relevés.
export SUPABASE_STUB=1
export SUPABASE_URL="http://stub.invalid"
export SUPABASE_SERVICE_ROLE_KEY="stub-service-role-key-not-a-secret"
export JWT_SECRET="loadtest-jwt-secret-0123456789abcdef0123456789abcdef"
export DEVICE_TOKEN_SECRET="loadtest-device-secret-0123456789abcdef0123456789"
export FIELD_ACCESS_KEY="LoadTestFieldKey-2026"
export FIELD_ACCESS_TOKEN_SECRET="loadtest-field-token-secret-0123456789abcdef01"
export SIGNUP_CODE_HASH='$2b$04$abcdefghijklmnopqrstuv'
# Mot de passe aléatoire, jamais codé en dur dans le dépôt.
export LOADTEST_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)"
export RATE_LIMIT_API_MAX=100000
export RATE_LIMIT_LOGIN_MAX=100000
export RATE_LIMIT_LOGIN_IP_MAX=100000
export RATE_LIMIT_SENSITIVE_MAX=100000
export RATE_LIMIT_VERIFY_EMAIL_PIN_MAX=100000

if curl -fsS "http://127.0.0.1:${PORT}/api/ping" >/dev/null 2>&1; then
  echo "[run] un serveur répond déjà sur le port ${PORT} — arrêtez-le pour un résultat propre." >&2
  exit 4
fi

echo "[run] démarrage du serveur sur ${PORT} (base simulée)…"
node "${ROOT}/dist/server/node-build.mjs" > "${OUT}/server-${LABEL}.log" 2>&1 &
SERVER_PID=$!
trap 'kill -TERM "${SERVER_PID}" 2>/dev/null || true' EXIT

for _ in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/ping" >/dev/null 2>&1; then break; fi
  sleep 0.2
done
if ! curl -fsS "http://127.0.0.1:${PORT}/api/ping" >/dev/null 2>&1; then
  echo "[run] le serveur n'a pas démarré — voir ${OUT}/server-${LABEL}.log" >&2
  exit 3
fi

CPU_FILE="${OUT}/server-${LABEL}-cpu.csv"
echo "timestamp,cpu_percent,rss_kb" > "${CPU_FILE}"

# Échantillonnage CPU (utime+stime de /proc/<pid>/stat) et RSS.
(
  while kill -0 "${SERVER_PID}" 2>/dev/null; do
    if [ -r "/proc/${SERVER_PID}/stat" ]; then
      read -r UTIME STIME < <(awk '{n=split($0,a,") "); split(a[2],b," "); print b[12], b[13]}' "/proc/${SERVER_PID}/stat")
      RSS=$(awk '/VmRSS/ {print $2}' "/proc/${SERVER_PID}/status" 2>/dev/null || echo 0)
      echo "$(date +%s),$((UTIME + STIME)),${RSS}" >> "${CPU_FILE}.raw"
    fi
    sleep 1
  done
) &
SAMPLER=$!

node "${ROOT}/scripts/loadtest/loadtest.mjs" \
  --base "http://127.0.0.1:${PORT}" \
  --users "${USERS}" \
  --duration "${DURATION}" \
  --ramp "${RAMP}" \
  --label "${LABEL}" \
  --out "${OUT}" \
  "${EXTRA_ARGS[@]}" || true

kill "${SAMPLER}" 2>/dev/null || true
wait "${SAMPLER}" 2>/dev/null || true

# Conversion ticks → % CPU (CLK_TCK = 100 sur Linux).
if [ -f "${CPU_FILE}.raw" ]; then
  awk -F, 'NR==1{first=$2; start=$1} {last=$2; end=$1; rss+=$3; n++}
    END{if (n>0 && end>start) printf "cpu_percent_avg=%.1f\nrss_avg_kb=%d\nsamples=%d\n", ((last-first)/100)/(end-start)*100, rss/n, n}' \
    "${CPU_FILE}.raw" > "${OUT}/server-${LABEL}-cpu-summary.txt"
  rm -f "${CPU_FILE}.raw"
fi

kill -TERM "${SERVER_PID}" 2>/dev/null || true
wait "${SERVER_PID}" 2>/dev/null || true
trap - EXIT

echo "[run] terminé — résultats dans ${OUT}"
