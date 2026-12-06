import { redirect } from "next/navigation";

export default function LegacyProcedureReviews() {
  redirect("/governance/procedures?view=mine");
}
