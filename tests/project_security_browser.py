"""Local browser-only CGP workflow fixtures. Run with fixture-only Supabase build variables.
Database authorization and persistence are tested separately in supabase/tests/project_security_requirements.sql.
"""
import json
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from data_office_browser_fixture import API, OWNER, OFFICE, profile, session

APP = os.environ.get("CGP_PROJECT_TEST_URL", "http://127.0.0.1:3866")
STAMP = "2026-11-29T08:00:00Z"
PROJECT = {"id": 11, "project_code": "QA-ESIGN", "name_ar": "منصة توقيع إلكتروني",
           "status": "in_progress", "progress_percent": 0, "description_ar": "مشروع اصطناعي",
           "solution_scope": "توقيع المستندات", "actual_start_date": "2026-11-29", "updated_at": STAMP}
TEMPLATES = [
    {"id": 30, "code": "ESIGN-BASELINE", "version": 1, "title": "تحديد نطاق أمن منصة التوقيع", "conditions": {"kind": ["esign"]}},
    {"id": 31, "code": "ESIGN-LOCATIONS", "version": 1, "title": "تقييم مواقع معالجة مستندات التوقيع",
     "conditions": {"kind": ["esign"], "hosting": ["saas"], "third_party": ["yes"], "external_documents": ["yes"]}},
    {"id": 32, "code": "ESIGN-CLASS", "version": 1, "title": "التحقق من ملاءمة SaaS لتصنيف المستندات",
     "conditions": {"kind": ["esign"], "hosting": ["saas"], "data_class": ["restricted", "secret", "top_secret"]}},
]
for template in TEMPLATES:
    template.update(state="approved", due_stage="design", demo=True, description="وصف اختباري",
                    acceptance="اعتماد النطاق بعد المراجعة", expected_evidence="وثيقة النطاق", catalog_id=None, references=[])


class Fixture:
    def __init__(self):
        self.assessment = None
        self.items = []
        self.docs = []
        self.writes = []
        self.external = []

    def install(self, context, role):
        current_session = session(role)
        actor = current_session["user"]["id"]
        context.add_init_script("localStorage.setItem('sb-example-auth-token', " + json.dumps(json.dumps(current_session)) + ");")

        def process(route):
            request = route.request
            url = urlsplit(request.url)
            origin = f"{url.scheme}://{url.netloc}"
            if origin == APP:
                return route.continue_()
            if origin != API:
                self.external.append(origin)
                return route.abort()
            headers = {"access-control-allow-origin": APP, "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
                       "access-control-allow-headers": request.headers.get("access-control-request-headers", "*"),
                       "access-control-expose-headers": "content-range"}
            if request.method == "OPTIONS":
                return route.fulfill(status=204, headers=headers)
            result = []
            query = parse_qs(url.query)
            if url.path == "/auth/v1/user":
                result = current_session["user"]
            elif url.path == "/rest/v1/profiles":
                result = {**profile(role), "role": "admin" if role == "manager" else "control_owner"}
                if "is_active" in query:
                    result = [{**profile("owner"), "role": "control_owner"}, {**profile("manager"), "role": "admin"}]
            elif url.path == "/rest/v1/cybersecurity_projects":
                result = PROJECT
            elif url.path == "/rest/v1/cybersecurity_project_requirements":
                result = [row for row in self.items if role == "manager" or row["security_owner"] == actor]
                if "or" in query:
                    result = [row for row in result if row["security_current"]]
            elif url.path == "/rest/v1/project_security_assessments":
                result = [self.assessment] if self.assessment else []
            elif url.path == "/rest/v1/project_security_profiles":
                result = [{"answers": self.assessment["answers"]}] if self.assessment else []
            elif url.path == "/rest/v1/security_requirement_templates":
                result = TEMPLATES
            elif url.path == "/rest/v1/evidence" and "project_id" in query:
                visible = {row["requirement_id"] for row in self.items if role == "manager" or row["security_owner"] == actor}
                result = [e for e in self.docs if e["project_requirement_id"] in visible]
            elif url.path.startswith("/storage/v1/object/evidence-files/") and request.method == "POST":
                assert role == "owner"
                result = {"Key": url.path.split("/storage/v1/object/")[1]}
            elif url.path == "/rest/v1/rpc/cgp_project_security":
                payload = request.post_data_json
                action, data = payload["p_action"], payload["p_data"]
                self.writes.append((role, action, data))
                if action == "generate":
                    assert data["confirmed"] is True and "description" not in data
                    rows = []
                    for t in TEMPLATES:
                        basis = {k: data["answers"][k] for k in t["conditions"]}
                        missing = [k for k, v in basis.items() if v == "unknown"]
                        mismatch = [k for k, v in basis.items() if v != "unknown" and v not in t["conditions"][k]]
                        rows.append(dict(t, outcome="not_applicable" if mismatch else "pending" if missing else "applies",
                                         basis=basis, missing=missing, mismatch=mismatch,
                                         matched=[k for k in basis if k not in missing and k not in mismatch]))
                    self.assessment = {"id": 1 if not self.assessment else self.assessment["id"] + 1, "revision": 1,
                                       "state": "draft", "answers": data["answers"], "results": rows}
                elif action == "approve":
                    self.assessment.update(state="approved", approved_at=STAMP, approved_by=OFFICE)
                    for p in self.assessment["results"]:
                        if p["outcome"] == "applies" and not any(r["requirement_id"] == p["id"] for r in self.items):
                            self.items.append({"requirement_id": p["id"], "security_state": "not_started",
                                               "security_owner": None, "security_due": None, "security_current": True,
                                               "security_exception": None, "coverage_type": "supporting",
                                               "cybersecurity_requirements": {"id": p["id"], "title_ar": p["title"],
                                                "requirement_code": f"REQ-QA-{p['id']}", "security_template_code": p["code"], "security_snapshot": p}})
                else:
                    r = next(x for x in self.items if x["requirement_id"] == data["id"])
                    if action == "assign":
                        r.update(security_owner=data["owner"], security_due=data["due"])
                    elif action == "start":
                        r.update(security_state="in_progress")
                    elif action == "submit_evidence":
                        for e in self.docs:
                            e["is_current"] = False
                        self.docs.insert(0, {"id": len(self.docs) + 1, "project_requirement_id": r["requirement_id"],
                                             "evidence_name": data["title"], "file_name": data["filename"],
                                             "file_path": data["path"], "is_current": True, "status": "pending_review",
                                             "version_number": len(self.docs) + 1, "uploaded_by": actor})
                        r.update(security_state="to_verify", security_note=None)
                    elif action == "review_evidence":
                        self.docs[0].update(status=data["decision"], review_notes=data["reason"])
                        r.update(security_state="verified" if data["decision"] == "accepted" else "returned", security_note=data["reason"])
                result = {"id": data.get("id", 1)}
            if isinstance(result, list):
                headers["content-range"] = f"{'0-' + str(len(result)-1) if result else '*'}/{len(result)}"
            return route.fulfill(status=200, headers=headers, json=result)

        context.route("**/*", process)

    def page(self, browser, role, width):
        context = browser.new_context(viewport={"width": width, "height": 920}, locale="ar-SA", timezone_id="Asia/Riyadh",
                                      service_workers="block")
        self.install(context, role)
        page = context.new_page()
        page.set_default_timeout(9000)
        page.goto(APP + "/roadmap/11?tab=security")
        expect(page.get_by_role("heading", name="متطلبات الأمن السيبراني للمشروع")).to_be_visible()
        return context, page


def open_item(page, verification=False):
    page.get_by_role("button", name="فتح المراجعة" if verification else "فتح البند", exact=True).first.click()


def upload(page, title):
    page.get_by_label("اسم دليل التنفيذ").fill(title)
    page.get_by_label("ملف دليل التنفيذ").set_input_files({"name": "local.txt", "mimeType": "text/plain", "buffer": b"fixture"})
    page.get_by_role("button", name="إرسال الدليل للتحقق").click()
    expect(page.get_by_role("status").filter(has_text="أُرسل الدليل للمراجعة")).to_be_visible()


fixture = Fixture()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CGP_CHROMIUM"),
                               args=["--no-sandbox", "--disable-dev-shm-usage"])
    ctx, page = fixture.page(browser, "manager", 1440)
    page.get_by_label("وصف المشروع").fill("بدأنا اليوم مشروع منصة توقيع إلكتروني")
    page.get_by_role("button", name="استخراج المعلومات والأسئلة").click()
    expect(page.get_by_label("كيف ستُستضاف المنصة؟")).to_have_value("unknown")
    expect(page.get_by_role("button", name="توليد مسودة المتطلبات")).to_be_disabled()
    page.get_by_label("راجعت القيم وأؤكد استخدامها في التقييم").check()
    page.get_by_role("button", name="توليد مسودة المتطلبات").click()
    expect(page.get_by_text("معلومات ناقصة:", exact=False).first).to_contain_text("الاستضافة")
    page.get_by_role("button", name="اعتماد المسودة", exact=True).click()
    open_item(page)
    page.get_by_text("إسناد البند وتحديد الموعد", exact=True).click()
    page.get_by_label("اختر مسؤول التنفيذ").select_option(OWNER)
    page.get_by_label("الموعد الميلادي").fill("2027-02-01")
    page.get_by_role("button", name="حفظ الإسناد").click()
    expect(page.get_by_role("status").filter(has_text="تم الحفظ")).to_be_visible()
    ctx.close()

    ctx, page = fixture.page(browser, "owner", 390)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    open_item(page)
    page.get_by_role("button", name="بدء التنفيذ").click()
    upload(page, "وثيقة النطاق للمراجعة")
    expect(page.get_by_role("button", name="اعتماد الدليل")).to_have_count(0)
    ctx.close()

    ctx, page = fixture.page(browser, "manager", 1440)
    page.get_by_role("button", name="متابعة التنفيذ", exact=True).click()
    expect(page.get_by_label("مؤشرات متابعة المشروع")).to_contain_text("0%")
    open_item(page, True)
    page.get_by_label("نتيجة التحقق أو سبب الإعادة").fill("أرفق الاعتماد")
    page.get_by_role("button", name="إعادة للاستكمال", exact=True).click()
    expect(page.get_by_text("سبب الإعادة", exact=True)).to_be_visible()
    ctx.close()

    ctx, page = fixture.page(browser, "owner", 390)
    open_item(page)
    expect(page.get_by_text("أرفق الاعتماد", exact=False).first).to_be_visible()
    upload(page, "وثيقة النطاق المعتمدة")
    ctx.close()

    ctx, page = fixture.page(browser, "manager", 1440)
    page.get_by_role("button", name="متابعة التنفيذ", exact=True).click()
    open_item(page, True)
    page.get_by_label("نتيجة التحقق أو سبب الإعادة").fill("طابق الدليل معيار القبول")
    page.get_by_role("button", name="اعتماد الدليل", exact=True).click()
    expect(page.get_by_label("مؤشرات متابعة المشروع")).to_contain_text("100%")
    page.get_by_role("button", name="تقييم المشروع", exact=True).click()
    page.get_by_role("button", name="إدخال الإجابات يدويًا").click()
    page.get_by_label("كيف ستُستضاف المنصة؟").select_option("saas")
    page.get_by_label("ما أعلى تصنيف للمستندات داخل المنصة؟").select_option("secret")
    page.get_by_label("هل يوجد مزوّد أو طرف خارجي في نطاق المشروع؟").select_option("yes")
    page.get_by_label("هل يعالج المزوّد مستندات العمل؟").select_option("yes")
    page.get_by_label("راجعت القيم وأؤكد استخدامها في التقييم").check()
    page.get_by_role("button", name="توليد مسودة المتطلبات").click()
    expect(page.get_by_text("بند جديد", exact=True).first).to_be_visible()
    assert len(fixture.docs) == 2
    assert all("وصف المشروع" not in json.dumps(data, ensure_ascii=False) for _, _, data in fixture.writes)
    assert not fixture.external, fixture.external
    ctx.close()
    browser.close()
print("PASS: desktop/mobile, Arabic assessment, evidence return and approval, completion and scope difference")
