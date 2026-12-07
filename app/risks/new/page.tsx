import { recordId } from "@/lib/register-methods";
import RiskRegistration from "./RiskRegistration";

export const metadata = { title: "تسجيل خطر | مَدار" };

export default async function NewRiskPage({ searchParams }: {
  searchParams: Promise<{asset?: string | string[]}>;
}) {
  const { asset } = await searchParams;
  return <RiskRegistration assetId={typeof asset === "string" ? recordId(asset) : null}/>;
}
