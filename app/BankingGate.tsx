"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import styles from "./portal.module.css";

export default function BankingGate() {
  const [destination, setDestination] = useState<string>();
  useEffect(() => {
    let pending: AbortController | undefined;
    function verify(token?: string) {
      pending?.abort();
      setDestination(undefined);
      if (!token || document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      void fetch("/api/banking-gate", {
        method: "POST", cache: "no-store", redirect: "error", signal,
        headers: { Authorization: "Bearer " + token }
      }).then(async response => {
        if (response.status !== 200) return;
        const result = await response.json();
        if (!signal.aborted && typeof result.url === "string" && result.url.startsWith("https://")) {
          setDestination(result.url);
        }
      }).catch(() => { /* Remain hidden if unavailable. */ });
    }
    let current: string | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      current = session?.access_token;
      verify(current);
    });
    const refresh = () => verify(current);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      subscription.unsubscribe();
      pending?.abort();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  if (!destination) return null;
  return (
    <a href={destination} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
       className={styles.gate} aria-label="Banking GRC — فتح المختبر المصرفي في نافذة جديدة">
      <span className={styles.seal} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
          <path d="M2 9 12 3l10 6H2ZM5 11v7m5-7v7m4-7v7m5-7v7M2 21h20" />
        </svg>
      </span>
      <div><h2><bdi dir="ltr">Banking GRC</bdi></h2><p>مختبر الحوكمة والمخاطر والالتزام المصرفي</p></div>
      <span className={styles.enter} aria-hidden="true">↖</span>
    </a>
  );
}
