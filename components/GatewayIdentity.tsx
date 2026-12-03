import type { WorkspaceName } from "@/lib/workspaces";
import styles from "@/app/portal.module.css";

export function GatewayMark() {
  return (
    <div className={styles.identity}>
      <span className={styles.wordmark}>مَدار</span>
      <p className={styles.tagline}>رؤية واحدة للحوكمة والالتزام</p>
    </div>
  );
}

export function GatewayOrbits() {
  return (
    <svg className={styles.orbits} viewBox="0 0 760 760" fill="none" aria-hidden="true" focusable="false">
      <g stroke="currentColor">
        <circle cx="335" cy="386" r="122" opacity=".28" />
        <circle cx="335" cy="386" r="185" opacity=".45" />
        <circle cx="335" cy="386" r="259" opacity=".58" />
        <circle cx="335" cy="386" r="331" opacity=".33" />
        <circle cx="335" cy="386" r="391" opacity=".15" />
        <path d="M335 55v662M4 386h662" opacity=".17" strokeDasharray="2 8" />
        <path d="M76 386a259 259 0 0 1 259-259M335 571a185 185 0 0 0 185-185" opacity=".62" strokeWidth="1.5" />
      </g>
      <g fill="#0d2031" stroke="currentColor" opacity=".9" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="335" cy="127" r="19" />
        <path d="m328 127 5 5 9-10" />
        <circle cx="520" cy="386" r="19" />
        <path d="M514 392v-5m6 5v-10m6 10v-14" />
        <circle cx="76" cy="386" r="19" />
        <path d="M76 382v4m-6 5v-5h12v5" />
        <circle cx="76" cy="379" r="2.5" />
        <circle cx="70" cy="393" r="2.5" />
        <circle cx="82" cy="393" r="2.5" />
      </g>
      <g fill="currentColor">
        <circle cx="335" cy="386" r="3" opacity=".8" />
        <circle cx="335" cy="508" r="3" opacity=".6" />
        <circle cx="335" cy="717" r="3" opacity=".45" />
        <circle cx="594" cy="386" r="3" opacity=".45" />
      </g>
    </svg>
  );
}

export function WorkspaceSeal({ workspace }: { workspace: WorkspaceName }) {
  return (
    <span className={styles.seal} aria-hidden="true">
      <svg width="29" height="29" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
        {workspace === "data" ? <>
          <path d="m3.5 10 12.5-6 12.5 6L16 16z" />
          <path d="m3.5 16 12.5 6 12.5-6M3.5 22l12.5 6 12.5-6" />
        </> : <>
          <path d="M16 3.5c3.7 2.2 7.4 3.5 11.2 4v8.4c0 5.7-5.2 10-11.2 13-6-3-11.2-7.3-11.2-13V7.5c3.8-.5 7.5-1.8 11.2-4Z" />
          <path d="m11.2 15.8 3.2 3.2 6.5-7" />
        </>}
      </svg>
    </span>
  );
}
