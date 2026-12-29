/**
 * Stub Supabase EN MÉMOIRE — test de charge uniquement.
 *
 * Activé exclusivement par `SUPABASE_STUB=1` (voir server/lib/supabase.ts).
 * Il n'est jamais utilisé en production réelle : le serveur journalise un
 * avertissement au démarrage et le code de production garde exactement le même
 * chemin d'appel (mêmes méthodes, mêmes formes de réponse).
 *
 * Objectif : mesurer Express, les middlewares, l'authentification JWT, les
 * limiteurs, la sérialisation JSON et la compression — PAS la latence réelle
 * de PostgreSQL. Les données sont déterministes et régénérées à chaque
 * démarrage.
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";

type Row = Record<string, any>;

interface TableData {
  rows: Row[];
  primaryKey: string;
}

// Aucune valeur par défaut : le stub refuse de démarrer sans mot de passe
// explicitement fourni, pour qu'un mot de passe de test connu ne puisse pas
// être livré dans le produit.
function loadTestPassword(): string {
  const password = process.env.LOADTEST_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error(
      "LOADTEST_PASSWORD (12 caractères minimum) est requis pour activer le stub de test de charge.",
    );
  }
  return password;
}

const REPORT_COUNT = Number(process.env.STUB_REPORTS || 250);
const MEMBER_COUNT = 60;

const uid = (prefix: string, index: number) =>
  `${prefix}-0000-4000-8000-${String(index).padStart(12, "0")}`;

class StubQuery implements PromiseLike<{ data: any; error: any; count: number | null }> {
  private filters: Array<{ op: string; column: string; value: any }> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private limitValue: number | null = null;
  private rangeValue: [number, number] | null = null;
  private columns = "*";
  private countRequested = false;
  private headOnly = false;
  private mode: "many" | "maybeSingle" | "single" = "many";
  private operation: "select" | "insert" | "update" | "delete" = "select";
  private payload: any = null;

  constructor(
    private db: Map<string, TableData>,
    private table: string,
  ) {}

  select(columns = "*", options?: { count?: string; head?: boolean }) {
    if (this.operation === "select") this.columns = columns;
    if (options?.count === "exact") this.countRequested = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(payload: Row | Row[]) {
    this.operation = "insert";
    this.payload = payload;
    return this;
  }

  update(payload: Row) {
    this.operation = "update";
    this.payload = payload;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  eq(column: string, value: any) {
    this.filters.push({ op: "eq", column, value });
    return this;
  }
  neq(column: string, value: any) {
    this.filters.push({ op: "neq", column, value });
    return this;
  }
  ilike(column: string, value: string) {
    this.filters.push({ op: "ilike", column, value });
    return this;
  }
  gt(column: string, value: any) {
    this.filters.push({ op: "gt", column, value });
    return this;
  }
  gte(column: string, value: any) {
    this.filters.push({ op: "gte", column, value });
    return this;
  }
  lt(column: string, value: any) {
    this.filters.push({ op: "lt", column, value });
    return this;
  }
  lte(column: string, value: any) {
    this.filters.push({ op: "lte", column, value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending !== false };
    return this;
  }

  limit(value: number) {
    this.limitValue = value;
    return this;
  }

  range(from: number, to: number) {
    this.rangeValue = [from, to];
    return this;
  }

  maybeSingle() {
    this.mode = "maybeSingle";
    return this.exec();
  }

  single() {
    this.mode = "single";
    return this.exec();
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }

  private matches(row: Row): boolean {
    return this.filters.every(({ op, column, value }) => {
      const current = row[column];
      switch (op) {
        case "eq":
          return current === value;
        case "neq":
          return current !== value;
        case "gt":
          return current > value;
        case "gte":
          return current >= value;
        case "lt":
          return current < value;
        case "lte":
          return current <= value;
        case "ilike": {
          const pattern = String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
          return new RegExp(`^${pattern}$`, "i").test(String(current ?? ""));
        }
        default:
          return false;
      }
    });
  }

  private project(row: Row): Row {
    if (!this.columns || this.columns === "*" || this.columns.includes(":") || this.columns.includes("(")) return row;
    const output: Row = {};
    for (const column of this.columns.split(",").map((item) => item.trim()).filter(Boolean)) {
      output[column] = row[column] ?? null;
    }
    return output;
  }

  private tableData(): TableData {
    let table = this.db.get(this.table);
    if (!table) {
      table = { rows: [], primaryKey: "id" };
      this.db.set(this.table, table);
    }
    return table;
  }

  async exec(): Promise<{ data: any; error: any; count: number | null }> {
    const table = this.tableData();
    const primaryKey = table.primaryKey;

    if (this.operation === "insert") {
      const inputs = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = inputs.map((input) => {
        const row: Row = {
          ...input,
          [primaryKey]: input?.[primaryKey] ?? randomUUID(),
          created_at: input?.created_at ?? new Date().toISOString(),
        };
        if (table.rows.some((existing) => existing[primaryKey] === row[primaryKey])) {
          throw Object.assign(new Error("duplicate key"), { code: "23505" });
        }
        table.rows.push(row);
        return row;
      });
      const data = inserted.map((row) => this.project(row));
      return { data: this.mode === "many" ? data : data[0], error: null, count: null };
    }

    let selected = table.rows.filter((row) => this.matches(row));

    if (this.operation === "update") {
      for (const row of selected) Object.assign(row, this.payload);
      const data = selected.map((row) => this.project(row));
      return { data: this.mode === "many" ? data : data[0] ?? null, error: null, count: null };
    }

    if (this.operation === "delete") {
      table.rows = table.rows.filter((row) => !this.matches(row));
      const data = selected.map((row) => ({ [primaryKey]: row[primaryKey] }));
      return { data: this.mode === "many" ? data : data[0] ?? null, error: null, count: null };
    }

    if (this.orderBy) {
      const { column, ascending } = this.orderBy;
      selected = [...selected].sort((a, b) => {
        if (a[column] === b[column]) return 0;
        return (a[column] > b[column] ? 1 : -1) * (ascending ? 1 : -1);
      });
    }

    const total = selected.length;
    const from = this.rangeValue?.[0] ?? 0;
    const to = this.rangeValue ? this.rangeValue[1] + 1 : this.limitValue !== null ? from + this.limitValue : undefined;
    selected = selected.slice(from, to);

    if (this.headOnly) {
      return { data: null, error: null, count: this.countRequested ? total : null };
    }

    const data = selected.map((row) => this.project(row));
    if (this.mode === "maybeSingle") {
      return { data: data[0] ?? null, error: null, count: this.countRequested ? total : null };
    }
    if (this.mode === "single") {
      if (data.length !== 1) return { data: null, error: { code: "PGRST116", message: "no rows" }, count: null };
      return { data: data[0], error: null, count: this.countRequested ? total : null };
    }
    return { data, error: null, count: this.countRequested ? total : null };
  }
}

function seed(): Map<string, TableData> {
  const db = new Map<string, TableData>();
  const passwordHash = bcrypt.hashSync(loadTestPassword(), 4);
  const now = Date.now();

  const chefs: Row[] = Array.from({ length: 50 }, (_, index) => ({
    id: uid("00000000", index + 1),
    cin: `TEST${String(index + 1).padStart(4, "0")}`,
    first_name: index === 0 ? "Test" : "Chef",
    last_name: index === 0 ? "Charge" : `Num${index + 1}`,
    date_of_birth: "1990-01-01",
    phone: "0600000000",
    role: "leader",
    password_hash: passwordHash,
    email: index === 1 ? "unverified@loadtest.local" : `chef${index + 1}@loadtest.local`,
    // Le compte TEST0002 sert aux sondes SMTP (PIN non encore confirmé).
    email_verified_at: index === 1 ? null : new Date(now).toISOString(),
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
  }));

  const reports: Row[] = Array.from({ length: REPORT_COUNT }, (_, index) => ({
    id: `report-${String(index + 1).padStart(4, "0")}`,
    title: `Rapport de cellule ${index + 1}`,
    location: "Safi",
    date: new Date(now - index * 3_600_000).toISOString().slice(0, 10),
    time: "18:00",
    objective: "Activité hebdomadaire de la cellule, suivi des présences et préparation du camp.",
    participants_boys: 12,
    participants_girls: 8,
    leaders_count: 2,
    responsible: `Chef ${(index % 50) + 1}`,
    category: index % 3 === 0 ? "formation" : "activite",
    beneficiary: "Patrouille",
    description_original: "Description originale de la séance avec les points abordés et les décisions prises.",
    description_reformulated: "Compte rendu reformulé pour le rapport de cellule.",
    evaluation_positive: null,
    evaluation_negative: null,
    recommendations: null,
    unit_logo: null,
    pdf_url: null,
    created_at: new Date(now - index * 3_600_000).toISOString(),
  }));

  const users: Row[] = Array.from({ length: MEMBER_COUNT }, (_, index) => ({
    id: uid("10000000", index + 1),
    generated_id: `M${index + 1}`,
    first_name: `Membre${index + 1}`,
    last_name: "Test",
    gender: index % 3 === 0 ? "male" : "female",
    patrol_id: [11, 12, 13][index % 3],
    role_id: (index % 3) + 1,
    is_high_patrol: false,
    high_patrol_role_id: null,
    created_at: new Date(now).toISOString(),
  }));

  db.set("user_chefs", { rows: chefs, primaryKey: "id" });
  db.set("reports_kachafa", { rows: reports, primaryKey: "id" });
  db.set("users_kachaf", { rows: users, primaryKey: "id" });
  db.set("pending_registrations_vert", { rows: [], primaryKey: "id" });
  db.set("fiche_technique", { rows: [], primaryKey: "id" });
  db.set("proposition_marhala", { rows: [], primaryKey: "id" });
  db.set("modele_hor", { rows: [], primaryKey: "id" });
  db.set("pins", { rows: [], primaryKey: "id" });
  db.set("trusted_devices", { rows: [], primaryKey: "id" });
  db.set("patrols_vert", {
    rows: [
      { id: 11, name: "الأزرق" },
      { id: 12, name: "الأقحوان" },
      { id: 13, name: "الياسمين" },
    ],
    primaryKey: "id",
  });
  db.set("roles", {
    rows: [
      { id: 1, name: "رائد" },
      { id: 2, name: "مساعد" },
      { id: 3, name: "عضو" },
    ],
    primaryKey: "id",
  });
  db.set("high_patrol_roles", {
    rows: [{ id: 1, name: "قائد الطليعة العليا" }],
    primaryKey: "id",
  });

  return db;
}

export function createStubClient() {
  const db = seed();
  const storage = new Map<string, { bucket: string; path: string; size: number }>();

  const from = (table: string) => new StubQuery(db, table);

  const storageFrom = (bucket: string) => ({
    async createSignedUrl(path: string, _ttl: number) {
      const entry = storage.get(`${bucket}/${path}`);
      return {
        data: { signedUrl: `https://stub.invalid/storage/v1/object/sign/${bucket}/${path}?token=stub` },
        error: entry ? null : null,
      };
    },
    async upload(path: string, body: { length?: number } | Buffer, options?: { upsert?: boolean }) {
      const key = `${bucket}/${path}`;
      if (storage.has(key) && !options?.upsert) return { data: null, error: { message: "The resource already exists" } };
      storage.set(key, { bucket, path, size: (body as Buffer).length ?? 0 });
      return { data: { path }, error: null };
    },
    getPublicUrl(path: string) {
      return { data: { publicUrl: `https://stub.invalid/storage/v1/object/public/${bucket}/${path}` } };
    },
    async remove(paths: string[]) {
      for (const path of paths) storage.delete(`${bucket}/${path}`);
      return { data: null, error: null };
    },
  });

  return {
    from,
    storage: {
      from: storageFrom,
      async updateBucket() {
        return { data: { message: "Successfully updated" }, error: null };
      },
      async createBucket(id: string) {
        return { data: { name: id }, error: null };
      },
    },
  } as any;
}
