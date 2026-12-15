import s from "./plans.module.css";
export default function PlanSummary({
  items,
}: {
  items: [string, string | number, boolean?][];
}) {
  return (
    <dl className={s.strip}>
      {items.map(([label, value, warn]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd data-warn={!!warn}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
