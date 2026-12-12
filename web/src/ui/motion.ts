import { useEffect, useRef, useState } from "react";

/**
 * Mantem um elemento montado por `ms` apos `open` virar falso, para que uma
 * animacao de saida rode antes do desmonte. `closing` marca o estado de saida.
 *
 * Uso no site: `const { mounted, closing } = useDeferredUnmount(open, 140)` e o
 * JSX renderiza `{mounted && <Overlay className={closing ? "x--closing" : ""} />}`.
 */
export function useDeferredUnmount(open: boolean, ms = 140): {
  mounted: boolean;
  closing: boolean;
} {
  const [mounted, setMounted] = useState(open);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      setMounted(true);
      return;
    }
    if (!mounted) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setMounted(false);
    }, ms);
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [open, ms]);

  return { mounted, closing: mounted && !open };
}
