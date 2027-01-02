"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export default function UsabilityFixes() {
  const path = usePathname() || "/";

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    let headerDone = false;

    const setupHeader = () => {
      if (headerDone) return;
      const header = Array.from(document.querySelectorAll("header")).find((h) => h.querySelector("nav"));
      const nav = header?.querySelector("nav");
      const row = nav?.parentElement as HTMLElement | null;
      if (!header || !nav || !row) return;
      headerDone = true;
      row.classList.add("psp-mobile-row");
      nav.classList.add("psp-mobile-nav");
      const oldId = nav.id;
      if (!nav.id) nav.id = "psp-mobile-navigation";
      const actions = Array.from(row.children).filter((e) => e !== row.firstElementChild && e !== nav) as HTMLElement[];
      actions.forEach((e) => e.classList.add("psp-mobile-actions"));

      const button = document.createElement("button");
      button.type = "button";
      button.className = "psp-menu-button";
      button.textContent = "Menu";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", nav.id);
      row.appendChild(button);

      const setOpen = (open: boolean) => {
        row.classList.toggle("psp-menu-open", open);
        button.setAttribute("aria-expanded", String(open));
        button.textContent = open ? "Close" : "Menu";
      };
      button.addEventListener("click", () => setOpen(!row.classList.contains("psp-menu-open")));
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape" && row.classList.contains("psp-menu-open")) {
          setOpen(false);
          button.focus();
        }
      };
      const onClick = (e: MouseEvent) => {
        if ((e.target as HTMLElement).closest("a")) setOpen(false);
      };
      document.addEventListener("keydown", onKey);
      row.addEventListener("click", onClick);
      cleanups.push(() => {
        document.removeEventListener("keydown", onKey);
        row.removeEventListener("click", onClick);
        button.remove();
        row.classList.remove("psp-mobile-row", "psp-menu-open");
        nav.classList.remove("psp-mobile-nav");
        if (!oldId) nav.removeAttribute("id");
        actions.forEach((e) => e.classList.remove("psp-mobile-actions"));
      });
    };

    // Explain what each existing Growth Audit button does next, without changing its destination.
    const addNextSteps = () => {
      const main = document.querySelector("main");
      if (!main) return;
      const done: HTMLElement[] = [];
      Array.from(main.querySelectorAll<HTMLAnchorElement>("a")).forEach((a) => {
        const text = (a.textContent || "").replace(/\s+/g, " ").trim();
        if (!/^Book a free (Growth )?Audit$/i.test(text)) return;
        const url = new URL(a.href, window.location.href);
        let note = "";
        if (url.hostname.endsWith("leadconnectorhq.com") || url.pathname.replace(/\/$/, "") === "/book-a-growth-audit") {
          note = "Pick a time on the calendar.";
        } else if (url.origin === window.location.origin && (url.pathname.replace(/\/$/, "") === "/contact" || url.pathname.replace(/\/$/, "") === "/quote")) {
          note = "Send a request and we'll contact you within one business day.";
        }
        if (!note) return;
        const span = document.createElement("span");
        span.className = "psp-next-step";
        span.textContent = note;
        // Keep the note inside the link so it inherits a readable color and stays with its button.
        a.appendChild(span);
        a.classList.add("psp-has-next-step");
        done.push(a);
      });
      cleanups.push(() => done.forEach((a) => {
        a.querySelectorAll(":scope > .psp-next-step").forEach((e) => e.remove());
        a.classList.remove("psp-has-next-step");
      }));
    };

    const sectionSlugs = ["roofing-seo", "hvac-seo", "plumbing-seo", "contractor-seo", "web-design-for-contractors", "local-seo"];
    const slug = path.split("/").filter(Boolean);
    let contrastHero: HTMLElement | null = null;
    if (slug[0] === "services" && sectionSlugs.includes(slug[1])) {
      contrastHero = document.querySelector("main h1")?.closest("section") || null;
      contrastHero?.classList.add("psp-readable-hero");
    }
    cleanups.push(() => contrastHero?.classList.remove("psp-readable-hero"));

    // Inline validation messages. Existing required fields and native constraints stay unchanged.
    const errors = new Map<Field, HTMLElement>();
    let firstInvalid: Field | null = null;
    const clear = (el: Field) => {
      const err = errors.get(el);
      if (!err) return;
      err.remove();
      errors.delete(el);
      el.removeAttribute("aria-invalid");
      const rest = (el.getAttribute("aria-describedby") || "").split(" ").filter((x) => x && x !== err.id);
      if (rest.length) el.setAttribute("aria-describedby", rest.join(" "));
      else el.removeAttribute("aria-describedby");
    };
    let counter = 0;
    const onInvalid = (ev: Event) => {
      const el = ev.target as Field;
      const form = el?.form;
      if (!form || !form.matches('form[action*="/api/lead"]')) return;
      ev.preventDefault();
      clear(el);
      const label = el.labels?.[0];
      let labelText = "";
      if (label) {
        const copy = label.cloneNode(true) as HTMLElement;
        copy.querySelectorAll("input,select,textarea,.psp-field-error").forEach((n) => n.remove());
        labelText = (copy.textContent || "").split("We use this number")[0].replace(/[*]/g, "").replace(/\s+/g, " ").trim();
      }
      const named: Record<string, string> = {
        business: "Enter your business name.",
        website: "Enter your website address.",
        city: "Enter your city.",
        message: "Tell us a little about what you need.",
        service: "Choose a service.",
      };
      let message = named[el.name] || ("Complete this field" + (labelText ? ": " + labelText : "") + ".");
      if (el.name === "name") message = "Enter your name.";
      else if (el.name === "email") message = "Enter an email like name@example.com.";
      else if (el.name === "phone") message = "Enter a phone number like 801-555-0123.";
      else if (el.type === "checkbox") message = "Please check this box to continue.";
      else if (el.validity.tooShort) message = "Enter at least " + (el as HTMLInputElement).minLength + " characters.";
      else if (!el.validity.valueMissing) message = el.validationMessage;

      const err = document.createElement("span");
      err.id = "psp-field-error-" + (++counter);
      err.className = "psp-field-error";
      err.textContent = message;
      if (label && label.contains(el)) label.appendChild(err);
      else el.insertAdjacentElement("afterend", err);
      errors.set(el, err);
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", ((el.getAttribute("aria-describedby") || "") + " " + err.id).trim());
      if (!firstInvalid) {
        firstInvalid = el;
        window.setTimeout(() => {
          firstInvalid?.focus();
          firstInvalid = null;
        }, 0);
      }
    };
    const onUpdate = (ev: Event) => {
      const el = ev.target as Field;
      if (el && el.validity && el.validity.valid) clear(el);
    };
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onUpdate);
    document.addEventListener("change", onUpdate);
    cleanups.push(() => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onUpdate);
      document.removeEventListener("change", onUpdate);
      errors.forEach((e) => e.remove());
    });

    // Keep the third-party chat available, but suppress its automatic greeting.
    let frame = 0;
    const updatePosition = () => {
      frame = 0;
      const widget = document.querySelector("chat-widget") as HTMLElement | null;
      if (!widget || !widget.shadowRoot) return;
      const root = widget.shadowRoot;
      if (!root.querySelector("#psp-chat-style")) {
        const style = document.createElement("style");
        style.id = "psp-chat-style";
        style.textContent = ".lc_text-widget--prompt{display:none!important} .lc_text-widget--bubble.psp-chat-away{visibility:hidden!important;pointer-events:none!important}";
        root.appendChild(style);
      }
      const button = root.querySelector<HTMLElement>("#lc_text-widget--btn");
      if (!button) return;
      let overlap = false;
      if (window.innerWidth <= 760 && widget.getAttribute("data-active") !== "true") {
        const r = button.getBoundingClientRect();
        const targets = document.querySelectorAll<HTMLElement>('main form input:not([type="hidden"]),main form select,main form textarea,main form button,main a.wp-btn,main section:first-of-type a,header a');
        for (const t of Array.from(targets)) {
          if (t.closest('[aria-hidden="true"]')) continue;
          const b = t.getBoundingClientRect();
          if (b.width && b.height && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) {
            overlap = true;
            break;
          }
        }
      }
      button.classList.toggle("psp-chat-away", overlap);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(updatePosition);
    };

    const init = () => {
      setupHeader();
    };
    init();
    addNextSteps();

    const observer = new MutationObserver(() => {
      setupHeader();
      schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const timer = window.setInterval(schedule, 1000);
    const stopTimer = window.setTimeout(() => window.clearInterval(timer), 15000);
    schedule();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.clearInterval(timer);
      window.clearTimeout(stopTimer);
      if (frame) window.cancelAnimationFrame(frame);
      cleanups.forEach((fn) => fn());
    };
  }, [path]);

  return null;
}
