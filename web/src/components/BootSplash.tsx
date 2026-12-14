import { useEffect, useState } from "react";

/**
 * Abertura do APK: mostra o logo do Dyarium sobre a superficie do tema
 * enquanto o cofre local abre. Sai com um fade curto; nao atrasa o app quando
 * o trabalho termina antes do prazo minimo.
 */
export function BootSplash({ done }: { done: boolean }) {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setGone(true), 220);
    return () => window.clearTimeout(timer);
  }, [done]);

  if (gone) return null;

  return (
    <div
      className={done ? "boot-splash boot-splash--done" : "boot-splash"}
      role="presentation"
      aria-label="dyarium"
    >
      <svg
        className="boot-splash-mark"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        width="84"
        height="84"
        aria-hidden="true"
      >
        <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square">
          <rect x="5" y="3.5" width="22" height="25" rx="3" />
        </g>
        <g fill="currentColor" stroke="none" transform="translate(9.337 23) scale(0.010417 -0.010417)">
          <path d="M151.00 0.00L151.00 1440.00L656.00 1440.00Q1041.00 1440.00 1219.00 1251.00Q1397.00 1062.00 1397.00 727.00Q1397.00 363.00 1202.00 181.50Q1007.00 0.00 647.00 0.00ZM410.00 217.00L620.00 217.00Q1122.00 217.00 1122.00 720.00Q1122.00 955.00 1005.00 1089.00Q888.00 1223.00 629.00 1223.00L410.00 1223.00Z" />
        </g>
      </svg>
      <span className="boot-splash-name">dyarium</span>
    </div>
  );
}

export default BootSplash;
