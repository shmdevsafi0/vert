import { fetchData, mutateData } from "@/lib/api";

export interface HierarchyReference {
  id: number;
  name: string;
  required_gender: "male" | "female" | null;
}

export interface PatrolMember {
  id: string;
  generated_id: string;
  first_name: string;
  last_name: string;
  gender: "male" | "female";
  patrol_id: number | null;
  role_id: number | null;
  is_high_patrol: boolean | null;
  high_patrol_role_id: number | null;
  patrol_name: string | null;
  role_name: string | null;
  high_patrol_role_name: string | null;
  created_at: string | null;
}

export interface HierarchyData {
  members: PatrolMember[];
  patrols: HierarchyReference[];
  roles: HierarchyReference[];
  highPatrolRoles: HierarchyReference[];
}

export interface MemberAssignment {
  patrol_id: number | null;
  role_id: number | null;
  is_high_patrol: boolean;
  high_patrol_role_id: number | null;
}

export async function listPatrolMembers() {
  return fetchData<HierarchyData>("/hierarchy/members");
}

export async function savePatrolAssignment(id: string, assignment: MemberAssignment) {
  return mutateData<PatrolMember>(`/hierarchy/members/${encodeURIComponent(id)}`, "PATCH", assignment);
}
