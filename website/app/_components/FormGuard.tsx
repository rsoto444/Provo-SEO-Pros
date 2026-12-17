"use client";
// Sits inside every lead form. Two jobs, both invisible to a real visitor:
//   1. Tells the server how long the form was open before Send was pressed
//      (a script that submits in under 3 seconds is not a person).
//   2. When a Cloudflare Turnstile site key is set (NEXT_PUBLIC_TURNSTILE_SITE_KEY),
//      runs the Turnstile check and adds its token to the form. No key, no widget.
// The server does the real checking in app/api/lead/route.ts.
import { useEffect, useRef, useState } from "react";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string | undefined;
  remove: (id: string) => void;
};

let scriptPromise: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  const w = window as unknown as { turnstile?: Turnstile };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise<Turnstile>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT_SRC;
      s.async = true;
      s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error("turnstile missing")));
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("turnstile blocked"));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export default function FormGuard() {
  const elapsedRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const token = useRef("");
  const [notice, setNotice] = useState<"" | "wait" | "failed">("");

  useEffect(() => {
    const start = performance.now();
    const form = elapsedRef.current?.closest("form");
    if (!form) return;

    const onSubmit = (e: Event) => {
      if (elapsedRef.current) elapsedRef.current.value = String(Math.round(performance.now() - start));
      if (SITE_KEY && !token.current) {
        e.preventDefault();
        setNotice((n) => (n === "failed" ? "failed" : "wait"));
      }
    };
    form.addEventListener("submit", onSubmit);

    let widgetId: string | undefined;
    let cancelled = false;
    if (SITE_KEY && boxRef.current) {
      const box = boxRef.current;
      loadTurnstile()
        .then((ts) => {
          if (cancelled) return;
          widgetId = ts.render(box, {
            sitekey: SITE_KEY,
            appearance: "interaction-only",
            size: "flexible",
            callback: (t: string) => {
              token.current = t;
              setNotice("");
            },
            "expired-callback": () => {
              token.current = "";
            },
            "error-callback": () => {
              token.current = "";
              setNotice("failed");
            },
          });
        })
        .catch(() => setNotice("failed"));
    }

    return () => {
      cancelled = true;
      form.removeEventListener("submit", onSubmit);
      const ts = (window as unknown as { turnstile?: Turnstile }).turnstile;
      if (widgetId && ts) ts.remove(widgetId);
    };
  }, []);

  return (
    <>
      <input ref={elapsedRef} type="hidden" name="fs_e" defaultValue="" />
      {SITE_KEY ? <div ref={boxRef} /> : null}
      {notice === "wait" ? (
        <span role="status" style={{ font: "var(--type-caption)", color: "var(--text-muted)" }}>
          One moment, we are checking you are not a robot. Please press the button again.
        </span>
      ) : null}
      {notice === "failed" ? (
        <span role="alert" style={{ font: "var(--type-caption)", color: "var(--status-critical)" }}>
          We could not run our spam check in your browser. Please refresh the page, or email contact@provoseopros.com.
        </span>
      ) : null}
    </>
  );
}
