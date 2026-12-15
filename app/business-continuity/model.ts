export const groups = [
  {
    name: "العملية وأثر الانقطاع",
    fields: [
      ["name", "اسم العملية الأمنية"],
      ["owner", "مسؤول العملية"],
      ["alternate", "البديل عند غيابه"],
      ["coverage", "ساعات التغطية"],
      ["dependencies", "الأنظمة والمزوّدون المعتمد عليهم"],
      ["impact", "أثر توقف العملية"],
      ["maximum", "أقصى مدة انقطاع مقبولة (بالدقائق)"],
      ["rto", "زمن الاستعادة المستهدف RTO (بالدقائق)"],
      ["rpo", "أقصى فقد بيانات مقبول RPO (بالدقائق)"],
    ],
  },
  {
    name: "التشغيل أثناء الانقطاع",
    fields: [
      ["trigger", "متى تُفعّل الخطة؟"],
      ["authority", "صاحب قرار التفعيل"],
      ["minimum", "الحد الأدنى المطلوب من التشغيل"],
      ["fallback", "البديل وخطوات تشغيله ومسؤول كل خطوة"],
      ["contacts", "قنوات التواصل والتصعيد البديلة"],
      ["incidentRef", "مرجع خطة الاستجابة وإصدارها ومتى يُنسّق التفعيل معها"],
    ],
  },
  {
    name: "التعافي والعودة",
    fields: [
      ["system", "النظام أو الربط المراد استعادته"],
      ["recoveryOwner", "مسؤول الاستعادة"],
      ["externalRef", "مرجع خطة التعافي المعتمدة وإصدارها"],
      ["environment", "بيئة الاستعادة ومتطلباتها"],
      ["source", "مصدر استعادة البيانات"],
      ["steps", "خطوات الاستعادة بالترتيب ومسؤول كل خطوة"],
      ["acceptance", "كيف نتحقق من نجاح الاستعادة؟"],
      ["acceptor", "صاحب قرار العودة للتشغيل"],
      ["center", "مركز التعافي للنظام الحساس"],
      ["inclusion", "مرجع إدراج النظام في خطة التعافي"],
    ],
  },
] as const;
export type Key = (typeof groups)[number]["fields"][number][0];
export type Body = Partial<Record<Key, string>> & {
  critical?: boolean;
  noData?: boolean;
  linked?: boolean;
};
export type Plan = {
  id: string;
  version: number;
  revision: number;
  state: "draft" | "review" | "approved";
  body: Body;
  decision_ref: string | null;
  decision_on: string | null;
  review_on: string | null;
  review_note: string | null;
};
export type Test = {
  id: string;
  plan_id: string;
  version: number;
  revision: number;
  day: string;
  kind: string;
  minutes: number;
  passed: boolean;
  evidence: string;
  gap: string | null;
  owner: string | null;
  due: string | null;
  verified: string | null;
};
export const status = {
  draft: "مسودة",
  review: "قيد المراجعة",
  approved: "معتمدة",
};
export const mdr: Body = {
  name: "استمرارية مراقبة التنبيهات",
  dependencies:
    "الربط مع مزوّد المراقبة المُدارة (MDR) ومصادر التنبيه المتاحة محليًا.",
  impact: "قد يتأخر اكتشاف التنبيهات الحرجة وتصعيدها أثناء تعطل الربط.",
  trigger: "تأكد المناوب من انقطاع وصول التنبيهات عبر قناة المزود.",
  system: "الربط مع مزوّد المراقبة المُدارة",
  fallback:
    "ينتقل المناوب إلى مصادر الرصد المحلية المتاحة، ويسجّل التنبيهات الحرجة في سجل الطوارئ. ينسّق مسؤول الخدمة مع المزوّد لإعادة الربط، ثم يطابق التنبيهات مع السجل عند عودة الخدمة.",
  steps:
    "يتحقق مسؤول الربط من عودة الاتصال بالمزوّد. يختبر المناوب وصول تنبيه تجريبي، ويقارن سجلات فترة الانقطاع ويصعّد أي تنبيهات لم تُعالج.",
  minimum: "استقبال التنبيهات الحرجة وتوثيقها وتصعيدها للمناوب.",
  acceptance:
    "التحقق من وصول تنبيه تجريبي ومطابقة سجل التنبيهات للفترة المتأثرة.",
};
export function relevant(k: Key, b: Body) {
  if (k === "rpo" || k === "source") {
    if (b.noData) return false;
  }
  if (k === "externalRef") return !!b.linked;
  if (["environment", "steps", "source"].includes(k) && b.linked) return false;
  if (k === "center" || k === "inclusion") return !!b.critical;
  return true;
}
export const fieldsFor = (index: number, b: Body) =>
  groups[index].fields.filter(([k]) => relevant(k, b));
export function validField(k: Key, b: Body) {
  const v = b[k]?.trim() || "";
  if (["rto", "maximum", "rpo"].includes(k))
    return /^\d{1,8}$/.test(v) && (k === "rpo" || Number(v) > 0);
  return !!v;
}
export function planSections(plan: Plan, type: "BCP" | "DRP") {
  return (type === "BCP" ? [0, 1, 2] : [0, 2]).map((index) => ({
    label: groups[index].name,
    text: [
      ...fieldsFor(index, plan.body).map(
        ([key, label]) =>
          label + " — " + (plan.body[key]?.trim() || "غير محدد"),
      ),
      ...(index === 0 && plan.body.noData
        ? ["استعادة البيانات لا تنطبق على هذه العملية."]
        : []),
      ...(index === 0 && plan.body.critical
        ? ["يشمل نطاق الخطة نظامًا حساسًا."]
        : []),
    ].join("\n"),
  }));
}
export function download(plan: Plan, type: "BCP" | "DRP") {
  const rows = [
    type === "BCP"
      ? "خطة استمرارية الأعمال للعمليات السيبرانية"
      : "خطة التعافي",
    plan.body.name,
    `الإصدار ${plan.version} · مراجعة ${plan.revision} · ${status[plan.state]}`,
  ];
  if (plan.decision_ref)
    rows.push(
      "مرجع الاعتماد · " + plan.decision_ref,
      "تاريخ القرار · " + plan.decision_on,
      "المراجعة القادمة · " + plan.review_on,
    );
  for (const section of planSections(plan, type))
    rows.push("", section.label, section.text);
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + rows.join("\r\n")], {
      type: "text/plain;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = type + "-" + plan.id.slice(0, 8) + "-v" + plan.version + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const scenarios: { title: string; summary: string; body: Body }[] = [
  {
    title: "انقطاع خدمة الرصد (MDR)",
    summary: "استمرار استقبال التنبيهات الحرجة وتصعيدها.",
    body: mdr,
  },
  {
    title: "تعطّل قنوات الاتصال",
    summary: "تنسيق الاستجابة عند تعذّر استخدام القنوات المعتادة.",
    body: {
      name: "استمرارية الاتصال أثناء الحوادث",
      dependencies: "قنوات التنسيق ودليل المناوبات المعتمد",
      impact: "تأخر التصعيد واتخاذ قرارات الاحتواء.",
      trigger: "تعذّر تأكيد استلام البلاغ عبر القنوات الأساسية.",
      system: "قنوات تنسيق الاستجابة",
      minimum: "وصول البلاغ للمخوّل وتسجيل القرار وتوقيته.",
      fallback:
        "يفتح المناوب سجلًا بديلًا للقرارات ويتواصل عبر قناة الطوارئ المعتمدة بعد التحقق من هوية المستلم. يصعّد إلى البديل عند تعذّر الوصول للمسؤول.",
      steps:
        "يتحقق فريق الاتصالات من سلامة القناة ويجري اتصالًا تجريبيًا. ينقل المنسق القرارات إلى السجل الرئيسي ويتحقق من اكتمالها.",
      acceptance: "تأكيد استلام البلاغ التجريبي ومطابقة سجل القرارات.",
    },
  },
  {
    title: "توقّف الأنظمة بسبب الفدية",
    summary: "تشغيل الحد الأدنى من الخدمات والتحقق من سلامة العودة.",
    body: {
      name: "استمرارية العمليات أثناء حادثة فدية",
      dependencies: "بيئة تشغيل بديلة ونسخ استعادة موثوقة",
      impact: "تعذّر متابعة التنبيهات أو الوصول إلى سجلات الحوادث.",
      trigger: "تعطّل الأنظمة اللازمة للرصد أو الاستجابة نتيجة حادثة فدية.",
      minimum:
        "متابعة الحالات الحرجة وتوثيق البلاغات والقرارات عبر بيئة سليمة.",
      fallback:
        "ينسّق قائد الاستجابة مع مسؤول الاستمرارية لتفعيل البديل المعزول المعتمد. يوثّق المناوب الحالات الحرجة في سجل الطوارئ.",
      source: "نسخة احتياطية موثوقة تم التحقق من سلامتها قبل الاستعادة.",
      steps:
        "يتحقق فريق التعافي من سلامة بيئة الاستعادة والنسخة المختارة، ثم يستعيد الخدمة بالتنسيق مع فريق الاستجابة ويختبر عملها قبل قرار العودة.",
      acceptance:
        "اعتماد سلامة الخدمة من فريق الاستجابة والتحقق من وصول التنبيهات ومطابقة السجلات.",
    },
  },
];
