import { useEffect, useMemo, useState } from "react";
import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import Footer from "@/components/Footer";
import { downloadPdf } from "@/lib/pdfFile";
import { buildDocumentBlocks, renderPdf } from "@/lib/documentRenderer";
import { resolveDocumentHeader } from "@/lib/documentCategories";
import { listPatrolMembers, savePatrolAssignment, type HierarchyReference, type PatrolMember } from "@/lib/hierarchy";

const fieldClass = "w-full rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm outline-none focus:border-brand-700";

function matchesPatrolFilter(member: PatrolMember, filter: string) {
  if (filter === "all") return true;
  if (filter === "unassigned") return member.patrol_id === null;
  return String(member.patrol_id) === filter;
}

export default function Hierarchy() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [members, setMembers] = useState<PatrolMember[]>([]);
  const [patrols, setPatrols] = useState<HierarchyReference[]>([]);
  const [roles, setRoles] = useState<HierarchyReference[]>([]);
  const [highPatrolRoles, setHighPatrolRoles] = useState<HierarchyReference[]>([]);
  const [memberPatrolFilter, setMemberPatrolFilter] = useState("all");
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPatrol, setBulkPatrol] = useState("");
  const [bulkRole, setBulkRole] = useState("");
  const [bulkHighPatrol, setBulkHighPatrol] = useState(false);
  const [bulkHighRole, setBulkHighRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshMembers = async () => {
    const data = await listPatrolMembers();
    setMembers(data.members);
    setPatrols(data.patrols);
    setRoles(data.roles);
    setHighPatrolRoles(data.highPatrolRoles);
  };

  useEffect(() => {
    refreshMembers()
      .catch((error) => setNotice(error instanceof Error ? error.message : "تعذّر تحميل الأعضاء."))
      .finally(() => setLoading(false));
  }, []);

  const patrolFilterId = /^\d+$/.test(memberPatrolFilter) ? Number(memberPatrolFilter) : null;
  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase();
    return members.filter((member) => matchesPatrolFilter(member, memberPatrolFilter)
      && `${member.first_name} ${member.last_name} ${member.generated_id}`.toLocaleLowerCase().includes(query));
  }, [memberPatrolFilter, memberSearch, members]);
  const selectedMembers = members.filter((member) => selectedIds.has(member.id));
  const selectedGenders = new Set(selectedMembers.map((member) => member.gender));
  const allFilteredSelected = filteredMembers.length > 0 && filteredMembers.every((member) => selectedIds.has(member.id));
  const raedRoleId = roles.find((role) => role.name === "رائد")?.id;

  const isPatrolCompatible = (patrol: HierarchyReference) => {
    const genders = new Set(selectedGenders);
    if (patrol.required_gender) genders.add(patrol.required_gender);
    members.forEach((member) => {
      if (member.patrol_id === patrol.id && !selectedIds.has(member.id)) genders.add(member.gender);
    });
    return genders.size <= 1;
  };

  const bulkPatrolOption = bulkPatrol === "" || bulkPatrol === "none" ? null : patrols.find((patrol) => String(patrol.id) === bulkPatrol) ?? null;
  const roleSelected = bulkHighPatrol || bulkRole !== "";
  const canSaveBulk = selectedMembers.length > 0
    && bulkPatrol !== ""
    && roleSelected
    && selectedGenders.size <= 1
    && (bulkPatrolOption === null || isPatrolCompatible(bulkPatrolOption))
    && (!bulkHighPatrol || (Boolean(raedRoleId) && bulkHighRole !== ""));

  const toggleMember = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      filteredMembers.forEach((member) => {
        if (allFilteredSelected) next.delete(member.id);
        else next.add(member.id);
      });
      return next;
    });
  };

  const changePatrolFilter = (value: string) => {
    setMemberPatrolFilter(value);
    setSelectedIds(new Set());
  };

  const saveBulkAssignment = async () => {
    const targets = selectedMembers;
    const patrolId = bulkPatrol === "none" ? null : Number(bulkPatrol);
    const roleId = bulkHighPatrol ? raedRoleId ?? null : bulkRole === "none" ? null : Number(bulkRole);
    const highRoleId = bulkHighPatrol && bulkHighRole ? Number(bulkHighRole) : null;
    setIsSaving(true);
    setNotice(null);
    let savedCount = 0;
    try {
      for (const member of targets) {
        const updated = await savePatrolAssignment(member.id, {
          patrol_id: patrolId,
          role_id: roleId,
          is_high_patrol: bulkHighPatrol,
          high_patrol_role_id: highRoleId,
        });
        savedCount += 1;
        const updatedMember = {
          ...updated,
          patrol_name: patrols.find((patrol) => patrol.id === updated.patrol_id)?.name ?? null,
          role_name: roles.find((role) => role.id === updated.role_id)?.name ?? null,
          high_patrol_role_name: highPatrolRoles.find((role) => role.id === updated.high_patrol_role_id)?.name ?? null,
        };
        setMembers((current) => current.map((row) => row.id === updated.id ? updatedMember : row));
        setSelectedIds((current) => {
          const next = new Set(current);
          next.delete(member.id);
          return next;
        });
      }
      setNotice(`تم حفظ تعيين ${savedCount} عضو.`);
    } catch (error) {
      const prefix = savedCount ? `تم حفظ ${savedCount} من ${targets.length} عضو. ` : "";
      setNotice(`${prefix}${error instanceof Error ? error.message : "تعذّر حفظ التعيين."}`);
    } finally {
      setIsSaving(false);
    }
  };

  const generatePatrolPdf = async () => {
    const sourceMembers = selectedMembers.length > 0
      ? selectedMembers
      : members.filter((member) => patrolFilterId !== null && member.patrol_id === patrolFilterId);
    const patrolIds = new Set(sourceMembers.map((member) => member.patrol_id));
    const patrolId = sourceMembers[0]?.patrol_id ?? null;
    if (patrolIds.size !== 1 || patrolId === null) {
      setNotice("اختر دورية واحدة أو أعضاء من دورية واحدة لإنشاء الهيكلة.");
      return;
    }
    const patrolMembers = sourceMembers.filter((member) => member.role_id !== null || member.high_patrol_role_id !== null);
    if (patrolMembers.length === 0) {
      setNotice("لا يوجد أعضاء معيّنون بدور في هذه الدورية بعد.");
      return;
    }
    const patrol = patrols.find((item) => item.id === patrolId);
    setIsGenerating(true);
    setNotice(null);
    try {
      const header = await resolveDocumentHeader();
      const { name, blocks } = buildDocumentBlocks("hierarchy", {
        patrolName: patrol?.name ?? "",
        memberCount: String(patrolMembers.length),
        cry: "",
        leader: "",
        writer: "",
        assistant: "",
      }, patrolMembers.map((member) => [member.role_name || "", `${member.first_name} ${member.last_name}`]), header);
      setNotice(await downloadPdf(await renderPdf({ name, pages: [blocks] })));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "تعذّر إنشاء ملف PDF.");
    } finally {
      setIsGenerating(false);
    }
  };

  const pdfHint = selectedMembers.length > 0
    ? `سيتضمن الملف الأعضاء المحددين (${selectedMembers.length}) الذين لديهم دور.`
    : patrolFilterId !== null
      ? "سيتضمن الملف جميع أعضاء الدورية الذين لديهم دور."
      : "اختر دورية أو حدّد أعضاء لإنشاء الهيكلة.";

  return (
    <div className="flex min-h-screen flex-col bg-brand-50">
      <Header onMenuClick={() => setSidebarOpen((open) => !open)} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="container mx-auto flex-1 space-y-6 px-4 py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-black shm-text-gradient">هيكلة الدوريات</h1>
              <p className="mt-2 text-sm text-brand-900/60">تعيين أعضاء المسجلين في دورياتهم وأدوارهم</p>
            </div>
          </div>

          <section className="shm-card space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-brand-900/60">تصفية الأعضاء حسب الدورية</span>
                <select value={memberPatrolFilter} onChange={(event) => changePatrolFilter(event.target.value)} className={fieldClass}>
                  <option value="all">جميع الدوريات</option>
                  {patrols.map((patrol) => <option key={patrol.id} value={patrol.id}>{patrol.name}</option>)}
                  {members.some((member) => member.patrol_id === null) && <option value="unassigned">بدون دورية</option>}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-brand-900/60">ابحث عن عضو بالاسم أو رقم العضوية</span>
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(event) => setMemberSearch(event.target.value)}
                  className={fieldClass}
                  placeholder="اكتب الاسم أو رقم العضوية"
                />
              </label>
            </div>

            {notice && <p role="status" className="rounded-lg bg-red-50 p-3 text-sm font-bold text-red-700">{notice}</p>}
            {loading ? (
              <p className="py-8 text-center text-sm font-bold text-gray-400">جاري تحميل الأعضاء...</p>
            ) : (
              <div className="space-y-4">
                {selectedMembers.length > 0 && (
                  <div className="space-y-4 rounded-xl border border-brand-100 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-black text-gray-800">تعيين {selectedMembers.length} عضو</h2>
                      <button type="button" onClick={() => setSelectedIds(new Set())} className="text-sm font-bold text-brand-900/60 hover:text-gray-800">إلغاء التحديد</button>
                    </div>

                    {selectedGenders.size > 1 && (
                      <p className="rounded-lg bg-amber-50 p-3 text-sm font-bold text-amber-800">الأعضاء المحددون من جنسين مختلفين؛ لا يمكن وضعهم في دورية واحدة.</p>
                    )}

                    <div className="grid gap-4 md:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-brand-900/60">الدورية</span>
                        <select value={bulkPatrol} onChange={(event) => setBulkPatrol(event.target.value)} className={fieldClass}>
                          <option value="" disabled>اختر الدورية</option>
                          <option value="none">بدون دورية</option>
                          {patrols.map((patrol) => {
                            const compatible = isPatrolCompatible(patrol);
                            const note = !compatible
                              ? " · غير متوافقة مع الجنس"
                              : patrol.required_gender === "male"
                                ? " · للأولاد فقط"
                                : patrol.required_gender === "female"
                                  ? " · للفتيات فقط"
                                  : "";
                            return <option key={patrol.id} value={patrol.id} disabled={!compatible}>{patrol.name}{note}</option>;
                          })}
                        </select>
                        <span className="block text-xs text-brand-900/60">لا تجمع الدورية بين الجنسين؛ عضوية الطليعة العليا منفصلة عن الدورية.</span>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-brand-900/60">الدور في الدورية</span>
                        <select
                          value={bulkHighPatrol ? String(raedRoleId ?? "") : bulkRole}
                          onChange={(event) => setBulkRole(event.target.value)}
                          disabled={bulkHighPatrol}
                          className={fieldClass}
                        >
                          <option value="" disabled>اختر الدور</option>
                          <option value="none">بدون دور</option>
                          {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                        </select>
                      </label>
                    </div>

                    <label className="flex items-center gap-3 rounded-xl bg-brand-50 p-3 text-sm font-bold text-brand-900">
                      <input
                        type="checkbox"
                        checked={bulkHighPatrol}
                        onChange={(event) => setBulkHighPatrol(event.target.checked)}
                        className="h-4 w-4 accent-brand-700"
                      />
                      عضو في الدورية العليا (يشترط دور رائد)
                    </label>

                    {bulkHighPatrol && (
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-brand-900/60">منصب الطليعة العليا</span>
                        <select value={bulkHighRole} onChange={(event) => setBulkHighRole(event.target.value)} className={fieldClass}>
                          <option value="">اختر المنصب</option>
                          {highPatrolRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                        </select>
                      </label>
                    )}

                    <div className="flex justify-end">
                      <button type="button" onClick={saveBulkAssignment} disabled={!canSaveBulk || isSaving} className="btn btn-primary px-5 py-2.5">
                        {isSaving ? "جارٍ الحفظ..." : `حفظ التعيين لـ ${selectedMembers.length} عضو`}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <label className="flex items-center gap-2 font-bold text-brand-900">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleAllFiltered}
                      disabled={filteredMembers.length === 0}
                      className="h-4 w-4 accent-brand-700"
                    />
                    تحديد الكل
                  </label>
                  <span className="font-bold text-brand-900/60">{selectedMembers.length} محدد · {filteredMembers.length} عضو</span>
                </div>

                <div className="max-h-[28rem] divide-y divide-brand-100 overflow-y-auto rounded-xl border border-brand-100">
                  {filteredMembers.length ? filteredMembers.map((member) => (
                    <label key={member.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-brand-50">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(member.id)}
                        onChange={() => toggleMember(member.id)}
                        className="h-4 w-4 accent-brand-700"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-gray-800">{member.first_name} {member.last_name}</span>
                        <span className="block text-xs text-brand-900/60">{member.generated_id}</span>
                      </span>
                      <span className="text-end text-xs text-brand-900/60">
                        <span className="block">{member.patrol_name ?? "بدون دورية"}</span>
                        <span className="block">{[member.role_name, member.is_high_patrol ? "الطليعة العليا" : null].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  )) : (
                    <p className="px-3 py-6 text-center text-sm text-brand-900/60">لا توجد نتائج.</p>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="shm-card flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-bold text-brand-900/60">{pdfHint}</p>
            <button
              type="button"
              onClick={generatePatrolPdf}
              disabled={isGenerating || loading || (selectedMembers.length === 0 && patrolFilterId === null)}
              className="btn btn-primary px-5 py-3 text-sm"
            >
              {isGenerating ? "جاري تجهيز PDF..." : selectedMembers.length > 0 ? `تحميل هيكلة ${selectedMembers.length} عضو` : "تحميل هيكلة الدورية"}
            </button>
          </section>

        </main>
      </div>
      <Footer />
    </div>
  );
}
