import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth, requireChefSession } from "../middleware/requireAuth";
import { noStore } from "../middleware/security";
import { getServerSupabase } from "../lib/supabase";
import { normalizeEmail } from "../lib/emailGuard";
import { MAX_PDF_BASE64_LENGTH, decodePdf } from "../lib/pdf";
import { titledStoragePath } from "../lib/storagePaths";

/**
 * Lectures/écritures de données du portail des chefs.
 *
 * Toutes les routes de ce fichier sont derrière requireAuth : le navigateur
 * ne parle jamais directement à la base, et aucun paramètre client ne désigne
 * l'utilisateur (c'est le `sub` du JWT vérifié qui fait foi).
 */

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

const updateReportSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    location: optionalText(300),
    time: optionalText(120),
    objective: optionalText(4000),
    responsible: optionalText(300),
    category: optionalText(200),
    beneficiary: optionalText(400),
    description_original: optionalText(30000),
    description_reformulated: optionalText(30000),
  })
  .strict();

const createReportSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    author_name: z.string().trim().min(1).max(300),
    location: z.string().trim().min(1).max(300),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    time: z.string().trim().min(1).max(120),
    objective: z.string().trim().min(1).max(4000),
    participants_boys: z.number().int().min(0).max(100_000),
    participants_girls: z.number().int().min(0).max(100_000),
    leaders_count: z.number().int().min(0).max(100_000),
    category: z.string().trim().min(1).max(400),
    description_original: z.string().trim().min(1).max(30000),
    evaluation_positive: optionalText(30000),
    evaluation_negative: optionalText(30000),
    recommendations: optionalText(30000),
    pdf: z.string().min(1).max(MAX_PDF_BASE64_LENGTH),
  })
  .strict();

const REPORT_TABLE = "reports_kachafa";
const REPORT_BUCKET = "reports";
const REPORT_FOLDER = "achbal_baraim";
const REPORT_BENEFICIARY = "كشاف متقدم ومرشدات متقدمات";
const REPORT_CATEGORY_AGE_CODE = 3;

/** Colonnes exposées : jamais `*`, pour qu'une colonne ajoutée plus tard (hash,
 *  note interne, identifiant d'appareil) ne fuite pas automatiquement. */
const REPORT_COLUMNS =
  "id, title, location, time, objective, participants_boys, participants_girls, leaders_count, responsible:author_name, category, beneficiary, description_original, description_reformulated, evaluation_positive, evaluation_negative, recommendations, pdf_url, created_at, unit_logo";

const router = Router();
router.use(requireAuth, noStore);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOYS_ONLY_PATROL_IDS = new Set([11]);
const GIRLS_ONLY_PATROL_IDS = new Set([12, 13]);
const MEMBER_COLUMNS = "id, generated_id, first_name, last_name, gender, patrol_id, role_id, is_high_patrol, high_patrol_role_id, created_at";
const patrolAssignmentSchema = z.object({
  patrol_id: z.number().int().positive().nullable(),
  role_id: z.number().int().positive().nullable(),
  is_high_patrol: z.boolean(),
  high_patrol_role_id: z.number().int().positive().nullable(),
}).strict();

/** Pagination plafonnée : une liste ne peut plus demander toute la table. */
const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
}).strict();

function parsePagination(query: unknown): { limit: number; offset: number } | null {
  const parsed = paginationSchema.safeParse(query ?? {});
  if (!parsed.success) return null;
  return { limit: parsed.data.limit ?? 200, offset: parsed.data.offset ?? 0 };
}

/**
 * Portée d'écriture des rapports.
 *
 * Le modèle produit historique est celui d'un outil de cellule partagé : tout
 * chef voit et corrige les rapports de la cellule, et la table
 * `reports_kachafa` n'a pas de colonne propriétaire. `REPORT_WRITE_SCOPE=owner`
 * active une vérification par objet (`created_by = JWT.user_id`), à utiliser
 * après avoir appliqué docs/MIGRATION_SECURITY_HARDENING.sql. Par défaut
 * (`shared`) le comportement produit existant est conservé — ce choix est
 * documenté dans SECURITY-HARDENING.md.
 */
function reportWriteScope(): "shared" | "owner" {
  return process.env.REPORT_WRITE_SCOPE === "owner" ? "owner" : "shared";
}

function fail(res: Response, label: string, error: unknown, status = 500) {
  console.error(`[data] ${label}:`, (error as { code?: string } | null)?.code ?? "unknown");
  return res.status(status).json({ error: "تعذّر تحميل البيانات.", data: null });
}

function failHierarchyAssignment(res: Response, error: unknown) {
  console.error("[data] hierarchy-member-update:", (error as { code?: string } | null)?.code ?? "unknown");
  const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: string }).code : null;
  if (code === "23503") return res.status(400).json({ error: "الدورية أو الدور المحدد غير صالح.", data: null });
  if (code === "23505") return res.status(409).json({ error: "هذا الدور معيّن بالفعل لعضو آخر.", data: null });
  if (code === "23514") return res.status(400).json({ error: "التعيين يخالف شروط الدورية أو الطليعة العليا.", data: null });
  return res.status(500).json({ error: "تعذّر حفظ التعيين. أعد المحاولة.", data: null });
}

function formatHierarchyMember(
  row: any,
  patrolNames = new Map<number, string>(),
  roleNames = new Map<number, string>(),
  highPatrolRoleNames = new Map<number, string>(),
) {
  return {
    ...row,
    patrol_name: patrolNames.get(row.patrol_id) ?? null,
    role_name: roleNames.get(row.role_id) ?? null,
    high_patrol_role_name: highPatrolRoleNames.get(row.high_patrol_role_id) ?? null,
  };
}

/**
 * Restriction optionnelle des mutations de hiérarchie à certains rôles.
 * `HIERARCHY_WRITE_ROLES=main,leader` (valeurs de user_chefs.role). Non
 * configuré = tout chef authentifié, comportement historique conservé.
 */
async function isHierarchyWriter(userId: string | undefined, mode: "chef" | "team" | undefined): Promise<boolean> {
  const allowedRoles = (process.env.HIERARCHY_WRITE_ROLES ?? "")
    .split(",")
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);
  if (allowedRoles.length === 0) return true;
  if (mode === "team") return allowedRoles.includes("team");
  if (!userId) return false;

  const { data, error } = await getServerSupabase()
    .from("user_chefs")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return allowedRoles.includes(String(data.role ?? "").toLowerCase());
}

// Tableau de bord : compteur + dernier rapport en un seul appel.
router.get("/dashboard", async (_req, res) => {
  try {
    const sb = getServerSupabase();
    const [reports, lastReports] = await Promise.all([
      sb.from(REPORT_TABLE).select("*", { count: "exact", head: true }),
      sb.from(REPORT_TABLE).select("id, title, created_at").order("created_at", { ascending: false }).limit(2),
    ]);

    const firstError = [reports, lastReports].find((r) => r.error)?.error;
    if (firstError) return fail(res, "dashboard", firstError);

    return res.json({
      data: {
        counts: {
          reports: reports.count ?? 0,
        },
        latestReports: lastReports.data ?? [],
      },
    });
  } catch (error) {
    return fail(res, "dashboard", error);
  }
});

router.get("/reports", async (req, res) => {
  const page = parsePagination(req.query);
  if (!page) return res.status(400).json({ error: "معاملات ترقيم غير صالحة", data: null });

  try {
    const supabase = getServerSupabase();
    const { data, error, count } = await supabase
      .from(REPORT_TABLE)
      .select(REPORT_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return fail(res, "reports", error);
    return res.json({
      data: data ?? [],
      page: { limit: page.limit, offset: page.offset, total: count ?? null },
    });
  } catch (error) {
    return fail(res, "reports", error);
  }
});

router.get("/reports/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) return res.status(400).json({ error: "معرّف غير صالح", data: null });
  try {
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from(REPORT_TABLE).select(REPORT_COLUMNS).eq("id", id).maybeSingle();
    if (error) return fail(res, "report", error);
    if (!data) return res.status(404).json({ error: "التقرير غير موجود", data: null });
    return res.json({ data });
  } catch (error) {
    return fail(res, "report", error);
  }
});

router.post("/reports", async (req, res) => {
  const parsed = createReportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "حقول غير صالحة", details: parsed.error.flatten(), data: null });
  }
  const pdf = decodePdf(parsed.data.pdf);
  if (!pdf) return res.status(400).json({ error: "ملف PDF غير صالح", data: null });

  const d = parsed.data;
  const id = randomUUID();
  const path = titledStoragePath(REPORT_FOLDER, d.title, id, "pdf");
  const supabase = getServerSupabase();
  const bucket = supabase.storage.from(REPORT_BUCKET);

  try {
    const { error: uploadError } = await bucket.upload(path, pdf, {
      contentType: "application/pdf",
      upsert: false,
    });
    if (uploadError) {
      console.error("Report upload error:", (uploadError as { message?: string }).message ?? "unknown");
      return res.status(500).json({ error: "تعذّر حفظ ملف PDF.", data: null });
    }

    const reportValues = {
      id,
      title: d.title,
      author_name: d.author_name,
      location: d.location,
      categorie_age_code: REPORT_CATEGORY_AGE_CODE,
      time: d.time,
      objective: d.objective,
      participants_boys: d.participants_boys,
      participants_girls: d.participants_girls,
      leaders_count: d.leaders_count,
      category: d.category,
      beneficiary: REPORT_BENEFICIARY,
      description_original: d.description_original,
      description_reformulated: d.description_original,
      evaluation_positive: d.evaluation_positive ?? null,
      evaluation_negative: d.evaluation_negative ?? null,
      recommendations: d.recommendations ?? null,
      pdf_url: bucket.getPublicUrl(path).data.publicUrl,
    };
    const { data, error } = await supabase.from(REPORT_TABLE).insert(reportValues).select(REPORT_COLUMNS).single();

    if (error) {
      console.error("Report insert error:", (error as { code?: string }).code ?? "unknown");
      await bucket.remove([path]);
      return res.status(500).json({ error: "تعذّر حفظ التقرير.", data: null });
    }
    return res.status(201).json({ data });
  } catch (error) {
    console.error("Report create error:", (error as { code?: string }).code ?? "unknown");
    return res.status(500).json({ error: "تعذّر حفظ التقرير.", data: null });
  }
});

router.patch("/reports/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) return res.status(400).json({ error: "معرّف غير صالح", data: null });
  const parsed = updateReportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "حقول غير صالحة", details: parsed.error.flatten(), data: null });
  }
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "لا توجد تعديلات للحفظ", data: null });
  }
  try {
    const { responsible, ...rest } = parsed.data;
    const updates = responsible === undefined ? rest : { ...rest, author_name: responsible };
    let query = getServerSupabase().from(REPORT_TABLE).update(updates).eq("id", id);
    if (reportWriteScope() === "owner") {
      query = req.auth?.mode === "team" ? query.is("created_by", null) : query.eq("created_by", req.user_id as string);
    }
    const { data, error } = await query.select(REPORT_COLUMNS).maybeSingle();
    if (error) return fail(res, "report-update", error);
    if (!data) return res.status(404).json({ error: "التقرير غير موجود", data: null });
    return res.json({ data });
  } catch (error) {
    return fail(res, "report-update", error);
  }
});

router.delete("/reports/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) return res.status(400).json({ error: "معرّف غير صالح", data: null });
  try {
    let query = getServerSupabase().from(REPORT_TABLE).delete().eq("id", id);
    if (reportWriteScope() === "owner") {
      query = req.auth?.mode === "team" ? query.is("created_by", null) : query.eq("created_by", req.user_id as string);
    }
    const { data, error } = await query.select("id");
    if (error) return fail(res, "report-delete", error);
    if (!data?.length) return res.status(404).json({ error: "التقرير غير موجود", data: null });
    return res.json({ data: { success: true } });
  } catch (error) {
    return fail(res, "report-delete", error);
  }
});

router.get("/hierarchy/members", async (_req, res) => {
  try {
    const supabase = getServerSupabase();
    const [members, patrols, roles, highPatrolRoles] = await Promise.all([
      supabase.from("users_kachaf").select(MEMBER_COLUMNS).order("first_name", { ascending: true }),
      supabase.from("patrols_vert").select("id, name").order("name", { ascending: true }),
      supabase.from("roles").select("id, name").order("name", { ascending: true }),
      supabase.from("high_patrol_roles").select("id, name").order("name", { ascending: true }),
    ]);
    const firstError = [members, patrols, roles, highPatrolRoles].find((result) => result.error)?.error;
    if (firstError) return fail(res, "hierarchy-members", firstError);
    const patrolNames = new Map((patrols.data ?? []).map((patrol) => [patrol.id, patrol.name]));
    const roleNames = new Map((roles.data ?? []).map((role) => [role.id, role.name]));
    const highPatrolRoleNames = new Map((highPatrolRoles.data ?? []).map((role) => [role.id, role.name]));
    return res.json({ data: {
      members: (members.data ?? []).map((member) => formatHierarchyMember(member, patrolNames, roleNames, highPatrolRoleNames)),
      patrols: (patrols.data ?? []).map((patrol) => ({
        ...patrol,
        required_gender: BOYS_ONLY_PATROL_IDS.has(patrol.id)
          ? "male"
          : GIRLS_ONLY_PATROL_IDS.has(patrol.id)
            ? "female"
            : null,
      })),
      roles: roles.data ?? [],
      highPatrolRoles: highPatrolRoles.data ?? [],
    } });
  } catch (error) {
    return fail(res, "hierarchy-members", error);
  }
});

router.patch("/hierarchy/members/:id", async (req, res) => {
  const id = req.params.id;
  if (!UUID_PATTERN.test(id)) return res.status(400).json({ error: "معرّف غير صالح", data: null });
  const parsed = patrolAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات الهيكلة غير صالحة", details: parsed.error.flatten(), data: null });
  }
  const assignment = parsed.data;
  if (assignment.is_high_patrol !== (assignment.high_patrol_role_id !== null)) {
    return res.status(400).json({ error: "اختر منصب الطليعة العليا أو ألغِ العضوية فيها.", data: null });
  }
  try {
    if (!(await isHierarchyWriter(req.user_id, req.auth?.mode))) {
      return res.status(403).json({ error: "لا تملك صلاحية تعديل الهيكلة.", data: null });
    }

    const supabase = getServerSupabase();
    const { data: member, error: memberError } = await supabase.from("users_kachaf").select("gender, patrol_id").eq("id", id).maybeSingle();
    if (memberError) return fail(res, "hierarchy-member-lookup", memberError);
    if (!member) return res.status(404).json({ error: "العضو غير موجود", data: null });

    if (assignment.is_high_patrol) {
      if (assignment.role_id === null) {
        return res.status(400).json({ error: "يجب أن يكون عضو الطليعة العليا رائداً.", data: null });
      }
      const { data: role, error: roleError } = await supabase.from("roles").select("name").eq("id", assignment.role_id).maybeSingle();
      if (roleError) return fail(res, "hierarchy-role-lookup", roleError);
      if (role?.name !== "رائد") {
        return res.status(400).json({ error: "يجب أن يكون عضو الطليعة العليا رائداً.", data: null });
      }
    }

    if (assignment.patrol_id !== null) {
      if (BOYS_ONLY_PATROL_IDS.has(assignment.patrol_id) && member.gender !== "male") {
        return res.status(409).json({ error: "هذه الدورية مخصصة للأولاد فقط.", data: null });
      }
      if (GIRLS_ONLY_PATROL_IDS.has(assignment.patrol_id) && member.gender !== "female") {
        return res.status(409).json({ error: "هذه الدورية مخصصة للفتيات فقط.", data: null });
      }
      const { data: conflictingMembers, error: patrolError } = await supabase
        .from("users_kachaf")
        .select("id")
        .eq("patrol_id", assignment.patrol_id)
        .neq("id", id)
        .neq("gender", member.gender)
        .limit(1);
      if (patrolError) return fail(res, "hierarchy-patrol-gender", patrolError);
      if (conflictingMembers?.length) {
        return res.status(409).json({ error: "لا يمكن أن تضم الدورية أعضاء من الجنسين.", data: null });
      }
    }

    const { data, error } = await supabase
      .from("users_kachaf")
      .update(assignment)
      .eq("id", id)
      .select(MEMBER_COLUMNS)
      .maybeSingle();
    if (error) return failHierarchyAssignment(res, error);
    if (!data) return res.status(404).json({ error: "العضو غير موجود", data: null });
    return res.json({ data: formatHierarchyMember(data) });
  } catch (error) {
    return failHierarchyAssignment(res, error);
  }
});

// Profil du chef connecté (jamais le hash du mot de passe).
router.get("/account", requireChefSession, async (req, res) => {
  try {
    const { data, error } = await getServerSupabase()
      .from("user_chefs")
      .select("id, cin, first_name, last_name, date_of_birth, phone, role, email, created_at, updated_at, email_verified_at")
      .eq("id", req.user_id as string)
      .maybeSingle();
    if (error) return fail(res, "account", error);
    if (!data) return res.status(404).json({ error: "الملف الشخصي غير موجود", data: null });
    return res.json({ data });
  } catch (error) {
    return fail(res, "account", error);
  }
});

const updateAccountSchema = z
  .object({
    cin: z.string().trim().min(1).max(32).optional(),
    first_name: z.string().trim().min(1).max(100).optional(),
    last_name: z.string().trim().min(1).max(100).optional(),
    date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    phone: z.string().trim().min(1).max(32).optional(),
    email: z.string().trim().max(254).optional(),
  })
  .strict();

router.patch("/account", requireChefSession, async (req, res) => {
  const parsed = updateAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "حقول غير صالحة", details: parsed.error.flatten(), data: null });
  }
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "لا توجد تعديلات للحفظ", data: null });
  }
  try {
    const supabase = getServerSupabase();
    const updates: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() };

    if (typeof parsed.data.email === "string") {
      try {
        updates.email = normalizeEmail(parsed.data.email);
      } catch {
        return res.status(400).json({ error: "البريد الإلكتروني غير صالح", data: null });
      }

      // Changer d'adresse invalide la vérification existante : sinon une
      // adresse jamais confirmée serait considérée comme vérifiée.
      const { data: current } = await supabase
        .from("user_chefs")
        .select("email")
        .eq("id", req.user_id as string)
        .maybeSingle();
      const previous = typeof current?.email === "string" ? current.email.toLowerCase() : null;
      if (previous !== updates.email) {
        updates.email_verified_at = null;
      }
    }

    const { data, error } = await supabase
      .from("user_chefs")
      .update(updates)
      .eq("id", req.user_id as string)
      .select("id, cin, first_name, last_name, date_of_birth, phone, role, email, created_at, updated_at, email_verified_at")
      .maybeSingle();
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return res.status(409).json({ error: "هذا البريد الإلكتروني أو رقم البطاقة مستخدم بالفعل", data: null });
      }
      return fail(res, "account-update", error);
    }
    if (!data) return res.status(404).json({ error: "الملف الشخصي غير موجود", data: null });
    return res.json({ data });
  } catch (error) {
    return fail(res, "account-update", error);
  }
});

export default router;
