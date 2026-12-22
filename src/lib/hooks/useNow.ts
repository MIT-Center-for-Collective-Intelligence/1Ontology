import { useEffect, useState } from "react";

/**
 * The current time in ms, renewed every `intervalMs` and whenever the tab is
 * shown again (browsers slow the timers of hidden tabs). For anything worked
 * out from how long ago something was, which goes stale with no data changing.
 */
export const useNow = (intervalMs: number): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const timer = setInterval(update, intervalMs);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [intervalMs]);

  return now;
};
