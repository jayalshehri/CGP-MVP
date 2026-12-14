import Link from "next/link";
import { cyberSpacesPath } from "@/lib/workspaces";
import styles from "./cyber-space-switch.module.css";

export default function CyberSpaceSwitch({ projects = false }: { projects?: boolean }) {
  const label = "تبديل مساحة العمل";
  return (
    <Link
      href={cyberSpacesPath}
      className={projects ? `${styles.switcher} ${styles.projects}` : styles.switcher}
      aria-label={label}
      title={label}
    >
      <svg width="19" height="19" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z" />
      </svg>
      <span>{label}</span>
    </Link>
  );
}
