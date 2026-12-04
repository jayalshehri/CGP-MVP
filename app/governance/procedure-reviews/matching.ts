export type Finding = { state: string; quote: string; note: string };

const ignored = new Set("على الى من في مع يتم يجب هذه هذا او عن ان عند جميع وفق بها ذات التي".split(" "));

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[\u064b-\u065f\u0670ـ]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي");
}

function tokens(text: string) {
  const words = normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.map(word => word.replace(/^وال|^ال/, "")).filter(word => word.length > 1 && !ignored.has(word)));
}

function hasProhibition(text: string) {
  return /(?:^|\s)(?:يحظر|يمنع|لا يجوز|لا يسمح|لا يحق)(?:\s|$)/.test(normalize(text));
}

export function suggest(clauses: string[], text: string): Finding[] {
  const steps = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
    .map(quote => ({quote, words: tokens(quote)}));
  return clauses.map(clause => {
    const words = tokens(clause);
    let quote = "", best = 0, matched = 0;
    for (const step of steps) {
      let hits = 0;
      for (const word of words) if (step.words.has(word)) hits++;
      const score = hits / Math.sqrt(Math.max(1, words.size * step.words.size));
      if (hits >= 2 && score > best && score >= 0.18) {
        best = score;
        matched = hits;
        quote = step.quote;
      }
    }
    if (!quote) return {state: "missing", quote, note: "لم يعثر الفحص النصي على شاهد. راجع الخطوات المصاغة بألفاظ أخرى."};
    if (hasProhibition(clause) !== hasProhibition(quote)) {
      return {state: "conflict", quote, note: "تعارض محتمل في صيغة المنع. تحقّق من الفعل والاستثناءات."};
    }
    if (matched < words.size / 2) return {state: "partial", quote, note: "تشابه جزئي. تحقّق من النطاق والمسؤول والتوقيت."};
    return {state: "pending", quote, note: "شاهد مقترح. تحقّق من تغطية كامل المتطلب."};
  });
}
