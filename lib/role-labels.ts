import type { UserRole } from "./auth";

export const roleLabels: Record<UserRole, string> = {
  admin: "مدير المنصة",
  cyber_director: "مدير الأمن السيبراني",
  cybersecurity_team: "مدير الحوكمة والمخاطر والالتزام",
  control_owner: "مالك الضابط",
  nca_external_auditor: "المدقق الخارجي",
  data_director: "مدير مكتب البيانات",
  data_governance_team: "مراجع أدلة نُضيء",
  nudee_owner: "مالك ضابط نُضيء",
};
