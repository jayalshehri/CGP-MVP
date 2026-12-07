import styles from "./new/registration.module.css";

const labels = ["الخطر الكامن", "المعالجة ومسؤولها", "الخطر المتبقي"];

export default function RiskSteps({ active }: { active: 1 | 2 | 3 }) {
  return <ol className={styles.steps} aria-label="مراحل تسجيل الخطر">
    {labels.map((label, index) => <li key={label} aria-current={index + 1 === active ? "step" : undefined}>
      <b aria-hidden="true">{index + 1}</b>{label}
    </li>)}
  </ol>;
}
