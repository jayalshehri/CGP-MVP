import assert from "node:assert/strict";
import { roleHomePath, workspaceHome } from "../lib/workspaces.ts";

// Dedicated data personas must never begin on cybersecurity metrics.
assert.equal(roleHomePath("data_governance_team"), "/data-governance/nudee?view=review");
assert.equal(roleHomePath("nudee_owner"), "/data-governance/nudee");

// Cybersecurity roles land on their dashboard.
for (const role of ["cyber_director", "admin", "cybersecurity_team", "control_owner", "nca_external_auditor"]) {
  assert.equal(roleHomePath(role), "/cybersecurity", role);
}

assert.equal(workspaceHome("admin", "data"), "/data-governance/nudee-dashboard");
assert.equal(workspaceHome("control_owner", "data"), null);
assert.equal(workspaceHome("nudee_owner", "cyber"), null);
assert.equal(workspaceHome("cyber_director", "data"), null);
assert.equal(workspaceHome("data_director", "cyber"), null);
assert.equal(workspaceHome("data_director", "data"), "/data-governance/nudee-dashboard");
console.log("PASS: workspace routes for all eight roles");

const { canOpenPage } = await import("../lib/workspaces.ts");
for (const role of ["control_owner","cybersecurity_team","nca_external_auditor","cyber_director","nudee_owner","data_governance_team","data_director"]) {
  assert.equal(canOpenPage(role, "/users"), false);
  assert.equal(canOpenPage(role, "/data-governance/users"), false);
}
assert.equal(canOpenPage("cyber_director", "/review"), true);
assert.equal(canOpenPage("cyber_director", "/controls/1/assign"), false);
assert.equal(canOpenPage("cybersecurity_team", "/roadmap/1"), false);
assert.equal(canOpenPage("cybersecurity_team", "/controls/1/assign"), true);
assert.equal(canOpenPage("nca_external_auditor", "/audit-schedule"), false);
assert.equal(canOpenPage("control_owner", "/controls/1/evidence/new"), true);
assert.equal(canOpenPage("nudee_owner", "/data-governance/nudee-indicator"), false);
assert.equal(canOpenPage("data_director", "/reports"), false);

for (const path of ["/governance/policies", "/governance/standards", "/governance/procedures"]) {
  for (const role of ["admin", "cyber_director", "cybersecurity_team", "control_owner"])
    assert.equal(canOpenPage(role, path), true);
  for (const role of ["nca_external_auditor", "nudee_owner", "data_governance_team", "data_director"])
    assert.equal(canOpenPage(role, path), false);
}
