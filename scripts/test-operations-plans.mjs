import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

async function source(path) {
  const ts = await readFile(new URL("../" + path, import.meta.url), "utf8");
  return import(
    "data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(ts))
  );
}
const { mapping, sections, template } = await source(
  "app/incident-response/plan.ts",
);
const { planSections, mdr, fieldsFor, validField } = await source(
  "app/business-continuity/model.ts",
);
const { continuity, sensitive, findControl } = await source(
  "components/operations/controls.ts",
);
test("target only the actionable ECC requirements, without double counting parents", () => {
  assert.deepEqual(
    mapping.map((m) => m.code),
    [
      "2-13-1",
      "2-13-2",
      "2-13-3-1",
      "2-13-3-2",
      "2-13-3-3",
      "2-13-3-4",
      "2-13-3-5",
      "2-13-4",
    ],
  );
  assert.deepEqual(
    continuity.map((r) => r[1]),
    ["3-1-1", "3-1-2", "3-1-3-1", "3-1-3-2", "3-1-3-3", "3-1-4"],
  );
  assert.ok(
    mapping.every(
      (m) =>
        sections.some((s) => s.key === m.section) &&
        template[m.section] &&
        m.proof,
    ),
  );
});
test("match framework and version as well as code and never invent unavailable results", () => {
  const row = {
    control_code: "3-1-1",
    frameworks: { code: "ECC", version: "2-2024" },
  };
  assert.equal(
    findControl(
      [
        { ...row, frameworks: { code: "CSCC", version: "2-2026" } },
        { ...row, frameworks: { code: "ECC", version: "1-2018" } },
      ],
      continuity[0],
    ),
    undefined,
  );
  assert.equal(findControl([row], continuity[0]), row);
  assert.match(sensitive.find((r) => r[1] === "3-1-1-4")[2], /توصية/);
  assert.ok(sensitive.some((r) => r[1] === "2-8-2"));
});
test("BCP contains operations, activation and recovery, DRP omits operating procedures", () => {
  const plan = {
    body: {
      ...mdr,
      incidentRef: "IRP-v3",
      steps: "recover",
      critical: true,
      center: "DR-test",
    },
  };
  const b = planSections(plan, "BCP"),
    d = planSections(plan, "DRP");
  assert.equal(b.length, 3);
  assert.equal(d.length, 2);
  assert.match(b[1].text, /IRP-v3/);
  assert.match(b[2].text, /recover/);
  assert.match(d[1].text, /DR-test/);
  assert.doesNotMatch(JSON.stringify(d), /IRP-v3/);
});
test("conditional fields do not leak into exports when scope changes", () => {
  const body = {
    ...mdr,
    noData: true,
    linked: true,
    critical: false,
    externalRef: "external",
    center: "omit",
    steps: "omit",
    source: "omit",
    rpo: "omit",
  };
  const text = JSON.stringify(planSections({ body }, "BCP"));
  assert.doesNotMatch(text, /omit/);
  assert.match(text, /external/);
  assert.ok(fieldsFor(1, body).some(([key]) => key === "incidentRef"));
  assert.equal(validField("rpo", { rpo: "0" }), true);
  assert.equal(validField("rto", { rto: "0" }), false);
});
