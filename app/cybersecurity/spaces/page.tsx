import Link from "next/link";
import { projectSpacePath } from "@/lib/workspaces";
import styles from "./chooser.module.css";

export const metadata = { title: "مَدار | إدارة الأمن السيبراني" };

export default function CyberSpaces() {
  return (
    <main className={styles.chooser} dir="rtl">
      <header className={styles.bar}>
        <Link href="/" className={styles.logo}>مَدار</Link>
        <Link href="/" className={styles.back}>
          <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round">
            <path d="M4 14 16 4l12 10v14h-8v-9h-8v9H4z"/>
          </svg>
          بوابة الدخول
        </Link>
      </header>
      <section className={styles.select} aria-labelledby="cyber-title">
        <p className={styles.overline}>إدارة الأمن السيبراني</p>
        <h1 id="cyber-title">اختر مساحة العمل</h1>
        <nav className={styles.choices} aria-label="مساحات الأمن السيبراني">
          <Link className={styles.area} href="/cybersecurity" aria-labelledby="gov-title" aria-describedby="gov-info">
            <svg className={styles.art} viewBox="0 0 400 148" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <defs>
                <pattern id="gd" width="18" height="18" patternUnits="userSpaceOnUse">
                  <circle cx="5" cy="6" r=".9" fill="currentColor" opacity=".25" stroke="none"/>
                </pattern>
              </defs>
              <path d="M0 0h400v148H0z" fill="url(#gd)" stroke="none"/>
              <g strokeWidth="1" opacity=".45">
                <circle cx="200" cy="74" r="58"/>
                <circle cx="200" cy="74" r="80"/>
                <circle cx="200" cy="74" r="110" opacity=".5"/>
                <path d="M22 74h117m122 0h117M130 35H61m209 78h68" strokeDasharray="3 6"/>
              </g>
              <ellipse cx="200" cy="74" rx="159" ry="35" transform="rotate(-15 200 74)" opacity=".56" strokeWidth="1.1"/>
              <g fill="#eccf94" stroke="none">
                <circle cx="130" cy="35" r="3.8"/>
                <circle cx="270" cy="113" r="3.8"/>
                <circle cx="337" cy="22" r="3.6"/>
              </g>
              <path d="M200 29c11 9 25 13 38 16v25q0 30-38 49-38-19-38-49V45q22-4 38-16Z" fill="#16454a" strokeWidth="2.6"/>
              <path d="M200 39q12 8 29 13v18q0 23-29 39-29-16-29-39V52q17-5 29-13Z" strokeWidth="1.25" opacity=".55"/>
              <path d="m184 73 11 11 22-24" stroke="#eed5a3" strokeWidth="4"/>
            </svg>
            <div className={styles.copy}>
              <h2 id="gov-title">الحوكمة والعمليات السيبرانية</h2>
              <p id="gov-info">تابع الالتزام بالضوابط والمخاطر والثغرات والاستجابة للحوادث.</p>
            </div>
          </Link>
          <Link className={`${styles.area} ${styles.proj}`} href={projectSpacePath} aria-labelledby="proj-title" aria-describedby="proj-info">
            <svg className={styles.art} viewBox="0 0 400 148" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <defs>
                <pattern id="pd" width="18" height="18" patternUnits="userSpaceOnUse">
                  <circle cx="5" cy="6" r=".9" fill="currentColor" opacity=".25" stroke="none"/>
                </pattern>
              </defs>
              <path d="M0 0h400v148H0z" fill="url(#pd)" stroke="none"/>
              <g opacity=".48" strokeWidth="1.2">
                <path d="M78 11v124m49-124v124m49-124v124m49-124v124m49-124v124m49-124v124" strokeDasharray="4 6"/>
                <path d="M24 41h352M24 75h352M24 109h352" opacity=".42"/>
              </g>
              <path d="M157 41h21v34m63 0h22v34m39 0h26" strokeWidth="2"/>
              <rect x="82" y="32" width="80" height="18" rx="6" fill="#325990"/>
              <rect x="149" y="66" width="95" height="18" rx="6" fill="#244475"/>
              <rect x="225" y="100" width="78" height="18" rx="6" fill="#213961"/>
              <path d="M92 41h58m10 34h43m32 34h20" strokeWidth="4" stroke="#b9d6ff"/>
              <path d="m323 101 8 8-8 8-8-8Z" stroke="#eed5a3" fill="#eed5a3"/>
              <circle cx="274" cy="41" r="4" stroke="none" fill="#eed5a3"/>
            </svg>
            <div className={styles.copy}>
              <h2 id="proj-title">المشاريع السيبرانية</h2>
              <p id="proj-info">تابع تقدّم المشاريع والميزانيات والمهام على خارطة الطريق.</p>
            </div>
          </Link>
        </nav>
      </section>
    </main>
  );
}
