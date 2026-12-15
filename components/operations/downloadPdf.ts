import { supabase } from "@/lib/supabase";
export async function downloadPdf(
  path: string,
  params: Record<string, string>,
  file: string,
) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("سجّل الدخول مجددًا لتنزيل الخطة.");
  const response = await fetch(path + "?" + new URLSearchParams(params), {
    headers: { Authorization: `Bearer ${data.session.access_token}` },
    cache: "no-store",
  });
  if (response.status === 409)
    throw new Error("تغيّرت النسخة المعروضة. حدّث الصفحة ثم نزّل الخطة.");
  if (
    !response.ok ||
    response.headers.get("content-type") !== "application/pdf"
  )
    throw new Error("تعذّر تنزيل الخطة. أعد المحاولة.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = file;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
