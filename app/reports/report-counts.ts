import { isApplicable, isImplemented, isVerified, percentage } from "@/lib/compliance";

export type ControlRow = {
  id:number; framework_id:number; control_code:string; title_ar:string; domain_ar:string;
  implementation_status:string; evidence_status:string; verification_status:string;
  due_date:string|null; control_owner:string|null;
};

export function countControls(rows: ControlRow[], today: string) {
  const applicable = rows.filter(row => isApplicable(row.implementation_status));
  const implemented = applicable.filter(row => isImplemented(row.implementation_status));
  const verified = implemented.filter(row => isVerified(row.verification_status));
  const overdue = applicable.filter(row => row.due_date && row.due_date < today && !isImplemented(row.implementation_status));
  return { applicable: applicable.length, implemented: implemented.length, verified: verified.length, overdue: overdue.length };
}

export function rate(count: number, applicable: number) {
  return applicable ? `${percentage(count, applicable)}%` : "—";
}
