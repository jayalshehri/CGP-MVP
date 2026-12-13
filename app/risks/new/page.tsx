import { recordId } from "@/lib/register-methods";
import RiskRegistration from "./RiskRegistration";

export const metadata = { title: "تسجيل خطر | مَدار" };

export default async function NewRiskPage({ searchParams }: {
  searchParams: Promise<{asset?: string | string[]; crypto?: string}>;
}) {
  const { asset, crypto } = await searchParams;
  return <RiskRegistration assessmentId={typeof crypto === "string" ? crypto : undefined} assetId={typeof asset === "string" ? recordId(asset) : null}/>;
}
