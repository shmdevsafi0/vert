// Supabase Edge Function: query-database
//
// Endpoint générique de lecture/écriture sur un ensemble fermé de tables,
// utilisé par l'outillage interne. Il s'exécute avec la clé service role
// (contourne RLS) : c'est donc la fonction la plus sensible du projet.
//
// DURCISSEMENT (voir SECURITY-HARDENING.md) :
//   1. Liste blanche de tables (ALLOWED_TABLES) — jamais de table au choix
//      du client, et member_profiles / user_chefs / pins / trusted_devices
//      sont volontairement exclues.
//   2. Identifiants (colonnes, ordre) validés par expression régulière et
//      refus de tout nom sensible (token, hash, password, pin, email, ...).
//   3. Aucune syntaxe PostgREST arbitraire : pas de relation imbriquée, pas
//      de `select=` libre, pas de `or=`, pas de `not.`. Seules des opérations
//      de comparaison simples sur des colonnes autorisées.
//   4. Actions mutantes (insert/update/delete) protégées par un secret dédié
//      comparé en temps constant, en plus du JWT.
//   5. update/delete sans filtre refusés (pas de table entière).
//   6. Limite et offset bornés ; messages d'erreur génériques (aucun détail
//      de schéma renvoyé au client).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const STATIC_ALLOWED_ORIGINS = new Set(['capacitor://localhost', 'https://localhost'])
const ENV_ALLOWED_ORIGINS = new Set(
  (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
)

const ALLOWED_TABLES = new Set([
  'sessions',
  'ideas',
  'daily_reports',
  'attendance_sync_log',
])

const MUTATING_ACTIONS = new Set(['insert', 'update', 'delete'])
const FILTER_OPERATORS = new Set(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'like', 'ilike'])
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/
// Tout nom qui ressemble à un secret est refusé, même si la table est
// autorisée : une colonne ajoutée plus tard (token, hash...) ne fuite pas.
const SENSITIVE_COLUMN = /(token|secret|hash|password|passwd|pin|email|phone|cin|credential|salt)/i
const MAX_LIMIT = 500
const MAX_VALUE_LENGTH = 500
const MAX_BODY_BYTES = 32 * 1024

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin')
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-function-secret',
    Vary: 'Origin',
  }
  if (origin && (STATIC_ALLOWED_ORIGINS.has(origin) || ENV_ALLOWED_ORIGINS.has(origin))) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

function json(status: number, body: unknown, req: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeadersFor(req) },
  })
}

function safeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index]
  return diff === 0
}

function validIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value) && !SENSITIVE_COLUMN.test(value)
}

function parseColumns(raw: unknown): string[] | { error: string } {
  if (raw === undefined || raw === null || raw === '') return ['*']
  if (typeof raw !== 'string' || raw.length > 500) return { error: 'columns invalides' }
  if (raw.includes('(') || raw.includes(':') || raw.includes('!') || raw.includes('select')) {
    return { error: 'relations imbriquées interdites' }
  }
  const columns = raw.split(',').map((column) => column.trim()).filter(Boolean)
  if (columns.length === 0 || columns.length > 40) return { error: 'columns invalides' }
  for (const column of columns) {
    if (column !== '*' && !validIdentifier(column)) return { error: `colonne refusée: ${column}` }
  }
  return columns
}

function parseFilters(raw: unknown): Array<{ column: string; operator: string; value: string }> | { error: string } {
  if (raw === undefined || raw === null || raw === '') return []
  if (typeof raw !== 'string' || raw.length > 2000) return { error: 'filters invalides' }

  const filters: Array<{ column: string; operator: string; value: string }> = []
  for (const pair of raw.split('&')) {
    const [column, operator, ...rest] = pair.split('.')
    const value = rest.join('.')
    if (!column || !operator || value === '') return { error: 'filtre incomplet' }
    if (!validIdentifier(column)) return { error: `colonne de filtre refusée: ${column}` }
    if (!FILTER_OPERATORS.has(operator)) return { error: `opérateur refusé: ${operator}` }
    if (value.length > MAX_VALUE_LENGTH) return { error: 'valeur de filtre trop longue' }
    filters.push({ column, operator, value })
  }
  return filters.slice(0, 20)
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: corsHeadersFor(req) })
  }
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' }, req)

  const origin = req.headers.get('origin')
  if (origin && !(STATIC_ALLOWED_ORIGINS.has(origin) || ENV_ALLOWED_ORIGINS.has(origin))) {
    return json(403, { error: 'Origin not allowed' }, req)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!supabaseUrl || !supabaseKey) return json(503, { error: 'Service not configured' }, req)
    const supabase = createClient(supabaseUrl, supabaseKey)

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return json(401, { error: 'Missing authorization header' }, req)
    }

    const token = authHeader.slice('Bearer '.length).trim()
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) return json(401, { error: 'Invalid token' }, req)

    const rawBody = await req.text()
    if (rawBody.length > MAX_BODY_BYTES) return json(413, { error: 'Body too large' }, req)

    let body: any
    try {
      body = JSON.parse(rawBody)
    } catch {
      return json(400, { error: 'Invalid JSON body' }, req)
    }

    const { table, action, columns, filters, order, limit, offset, data: mutationData } = body ?? {}

    if (typeof table !== 'string' || typeof action !== 'string' || !table || !action) {
      return json(400, { error: 'Missing required fields: table, action' }, req)
    }
    if (!ALLOWED_TABLES.has(table)) {
      return json(403, { error: 'Table not accessible through this endpoint' }, req)
    }
    if (!['select', 'count', ...MUTATING_ACTIONS].includes(action)) {
      return json(400, { error: 'Invalid action' }, req)
    }

    if (MUTATING_ACTIONS.has(action)) {
      const functionSecret = Deno.env.get('QUERY_DATABASE_SECRET')
      const presentedSecret = req.headers.get('X-Function-Secret') ?? ''
      if (!functionSecret || !safeEqual(presentedSecret, functionSecret)) {
        return json(403, { error: 'Mutating actions require a valid X-Function-Secret header' }, req)
      }
      if (mutationData === undefined || mutationData === null || typeof mutationData !== 'object') {
        return json(400, { error: 'Missing required field: data' }, req)
      }
      if (Array.isArray(mutationData) ? mutationData.length > 100 : Object.keys(mutationData).length > 40) {
        return json(400, { error: 'Payload too large' }, req)
      }
      const keys = Array.isArray(mutationData)
        ? mutationData.flatMap((row: unknown) => (row && typeof row === 'object' ? Object.keys(row as object) : []))
        : Object.keys(mutationData)
      for (const key of keys) {
        if (!IDENTIFIER.test(key)) return json(400, { error: `colonne refusée: ${key}` }, req)
      }
    }

    const selectedColumns = parseColumns(columns)
    if (!Array.isArray(selectedColumns)) return json(400, { error: selectedColumns.error }, req)

    const parsedFilters = parseFilters(filters)
    if (!Array.isArray(parsedFilters)) return json(400, { error: parsedFilters.error }, req)

    if ((action === 'delete' || action === 'update') && parsedFilters.length === 0) {
      return json(400, { error: `${action} requires at least one filter` }, req)
    }

    let query: any = supabase.from(table)

    switch (action) {
      case 'select':
        query = query.select(selectedColumns.join(','))
        break
      case 'count':
        query = query.select('*', { count: 'exact', head: true })
        break
      case 'insert':
        query = query.insert(mutationData)
        break
      case 'update':
        query = query.update(mutationData)
        break
      case 'delete':
        query = query.delete()
        break
      default:
        return json(400, { error: 'Invalid action' }, req)
    }

    for (const { column, operator, value } of parsedFilters) {
      switch (operator) {
        case 'eq': query = query.eq(column, value); break
        case 'neq': query = query.neq(column, value); break
        case 'gt': query = query.gt(column, value); break
        case 'lt': query = query.lt(column, value); break
        case 'gte': query = query.gte(column, value); break
        case 'lte': query = query.lte(column, value); break
        case 'like': query = query.like(column, value); break
        case 'ilike': query = query.ilike(column, value); break
        default: break
      }
    }

    const parsedLimit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(String(limit ?? '100'), 10) || 100))
    const parsedOffset = Math.max(0, Number.parseInt(String(offset ?? '0'), 10) || 0)

    if (order && typeof order === 'string') {
      const [column, direction] = order.split('.')
      if (!validIdentifier(column)) return json(400, { error: 'colonne de tri refusée' }, req)
      query = query.order(column, { ascending: direction === 'asc' })
    }

    query = query.range(parsedOffset, parsedOffset + parsedLimit - 1)

    const { data, error, count } = await query
    if (error) {
      console.error('[query-database]', error.code ?? 'unknown')
      return json(500, { error: 'Query failed' }, req)
    }

    if (action === 'count') return json(200, { count }, req)
    return json(200, { data }, req)
  } catch (error) {
    console.error('[query-database]', error instanceof Error ? error.name : 'unknown')
    return json(500, { error: 'Internal error' }, req)
  }
})
