import type { UserRole } from "@/lib/auth";

export const protectionRegisterPath = "/applied-controls";
export const protectionRegisterTitle = "سجل إجراءات الحماية";
export const protectionRegisterRoles = ["admin", "cybersecurity_team", "control_owner"] as const satisfies readonly UserRole[];
