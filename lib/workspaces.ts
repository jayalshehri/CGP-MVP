import type { UserRole } from "@/lib/auth";

/**
 * Data governance remains in the codebase but is not part of the active
 * production workspace until its operating model and workflows are ready.
 *
 * Set NEXT_PUBLIC_CGP_DATA_GOVERNANCE_ENABLED=true in Vercel and redeploy to
 * make the workspace available again.
 */
export const dataGovernanceEnabled =
  process.env.NEXT_PUBLIC_CGP_DATA_GOVERNANCE_ENABLED === "true";

/** Choose an existing workspace after authentication; this grants no access. */
export function roleHomePath(role: UserRole): string {
  if (role === "data_director") return "/data-governance/nudee-dashboard";
  if (role === "nudee_owner") return "/data-governance/nudee";
  if (role === "data_governance_team") return "/data-governance/nudee?view=review";
  return "/cybersecurity";
}

export type WorkspaceName = "data" | "cyber";

export function workspaceHome(role: UserRole, workspace: WorkspaceName): string | null {
  if (workspace === "data" && role === "admin") return "/data-governance/nudee-dashboard";
  const home = roleHomePath(role);
  return (workspace === "data") === home.startsWith("/data-governance/") ? home : null;
}

export const cyberSpacesPath = "/cybersecurity/spaces";
export const projectSpacePath = "/roadmap/projects";

/** Use the scoped workspace role for login; keep dashboard and deep links unchanged. */
export function workspaceEntry(role: UserRole, workspace: WorkspaceName): string | null {
  const home = workspaceHome(role, workspace);
  if (!home || workspace !== "cyber") return home;
  return canOpenPage(role, cyberSpacesPath) ? cyberSpacesPath : home;
}

const governancePages = new Set(["cybersecurity", "controls", "evidence", "review", "audit", "audit-schedule", "mappings", "reports", "assessments", "dcc-assessment", "tcc-assessment", "osmacc-assessment", "tasks", "shared-controls"]);
const operationalPages = new Set(["executive", "roadmap", "assets", "cryptography", "vulnerabilities", "risks", "third-parties", "alerts", "applied-controls"]);
const officePages = new Set(["nudee-dashboard", "nudee-indicator", "nudee", "assets", "quality", "privacy", "sharing", "requests", "reports", "controls"]);

export function canOpenPage(role: UserRole, path: string): boolean {
  if (role === "admin") return true;
  const [, section, page, action] = path.split("/");
  if (section === "data-governance") {
    if (!workspaceHome(role, "data")) return false;
    if (page === "change-password") return true;
    if (role === "nudee_owner") return page === "nudee";
    if (role === "data_governance_team") return ["nudee", "nudee-dashboard", "nudee-indicator"].includes(page);
    return !page || officePages.has(page);
  }
  if (!workspaceHome(role, "cyber")) return false;
  if (path === cyberSpacesPath) return canOpenPage(role, projectSpacePath) && canOpenPage(role, "/cybersecurity");
  if ((path === "/roadmap" || path === projectSpacePath) && (role === "cybersecurity_team" || role === "control_owner")) return true;
  if (section === "business-continuity") return ["cyber_director", "cybersecurity_team"].includes(role);
  if (section === "incident-response") return ["cyber_director", "cybersecurity_team", "control_owner"].includes(role);
  if (path === "/governance/procedures") return ["cyber_director", "cybersecurity_team", "control_owner"].includes(role);
  if (path === "/governance/procedure-reviews") return ["cyber_director", "cybersecurity_team"].includes(role);
  if ((path === "/governance/policies" || path === "/governance/standards")) return ["cyber_director", "cybersecurity_team", "control_owner"].includes(role);
  if (path === "/change-password") return true;
  if (section === "evidence" && page === "export") return false;
  if (section === "controls" && (page === "bulk-assign" || action === "assign")) return role === "cybersecurity_team";
  if (section === "controls" && action === "evidence") return role === "control_owner";
  if (role === "cyber_director") return governancePages.has(section) || operationalPages.has(section);
  if (role === "cybersecurity_team") return governancePages.has(section);
  return ["cybersecurity", "controls", "evidence"].includes(section) || (role === "control_owner" && section === "tasks");
}
