import BankingGate from "./BankingGate";
import Link from "next/link";
import { GatewayMark, GatewayOrbits, WorkspaceSeal } from "@/components/GatewayIdentity";
import styles from "./portal.module.css";

export const metadata = { title: "مَدار | بوابة الدخول" };

const offices = [
  { workspace: "data", title: "مكتب إدارة البيانات", description: "متابعة متطلبات نُضيء وأدلتها." },
  { workspace: "cyber", title: "إدارة الأمن السيبراني", description: "الضوابط والمخاطر والمشاريع" },
] as const;

export default function Portal() {
  return (
    <main className={styles.portal} dir="rtl">
      <GatewayOrbits />
      <section className={styles.center} aria-labelledby="gateway-title">
        <header className={styles.heading}>
          <GatewayMark />
          <h1 id="gateway-title">بوابة الدخول</h1>
        </header>
        <nav className={styles.gates} aria-label="مداخل الإدارات">
          {offices.map(({ workspace, title, description }) => (
            <Link key={workspace} href={`/login/${workspace}`} className={styles.gate}
              aria-labelledby={`title-${workspace}`} aria-describedby={`desc-${workspace}`}>
              <WorkspaceSeal workspace={workspace} />
              <div>
                <h2 id={`title-${workspace}`}>{title}</h2>
                <p id={`desc-${workspace}`}>{description}</p>
              </div>
              <span className={styles.enter} aria-hidden="true">←</span>
            </Link>
          ))}
          <BankingGate />
        </nav>
      </section>
    </main>
  );
}
