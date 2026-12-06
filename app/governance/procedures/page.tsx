import ProcedureLibrary from "./ProcedureLibrary";

type Query = { policy?: string; view?: string; version?: string; create?: string };

export default async function ProceduresPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  return <ProcedureLibrary key={JSON.stringify(query)} policy={query.policy ?? ""} sourceVersion={Number(query.version) || 0} mine={query.view === "mine"} create={query.create === "1"}/>;
}
