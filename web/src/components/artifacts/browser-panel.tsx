"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Loader2, RotateCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  type BrowserCommand,
  type BrowserRect,
  type ConversationBrowserState,
  shellBrowser,
} from "@/lib/desktop-browser";

// The browser is a native view drawn over this page: whatever opens on top of
// the panel (menus, dialogs) would be hidden under it, so it steps aside and
// a still image of the page takes its place meanwhile.
const OVERLAYS =
  "[data-radix-popper-content-wrapper], [role='dialog'], [role='alertdialog']";

function intersects(a: DOMRect, b: DOMRect): boolean {
  return (
    a.width > 0 &&
    a.height > 0 &&
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top
  );
}

function covered(panel: Element, rect: DOMRect): boolean {
  for (const overlay of document.querySelectorAll(OVERLAYS)) {
    if (panel.contains(overlay) || overlay.querySelector("[role='tooltip']"))
      continue;
    if (intersects(overlay.getBoundingClientRect(), rect)) return true;
  }
  return false;
}

function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return url;
  }
}

type BrowserT = ReturnType<typeof useTranslations<"artifacts.browser">>;

function status(t: BrowserT, state: ConversationBrowserState): string {
  if (state.handOver) return t("yourTurn");
  if (state.control === "user") return t("userControl");
  if (state.busy) return t("agentBrowsing");
  return t("agentControl");
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-[30px] flex-none cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** What the agent asked the user to do, and how they give the browser back. */
function HandOver({
  message,
  onDone,
}: {
  message: string;
  onDone: (note: string) => void;
}) {
  const t = useTranslations("artifacts.browser");
  const [note, setNote] = useState("");
  return (
    <form
      className="flex flex-col gap-2.5 border-b border-hairline bg-brand-chip/40 px-5 py-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        onDone(note);
      }}
    >
      <p className="text-[13px] font-semibold text-ink">{t("yourTurn")}</p>
      <p className="whitespace-pre-wrap text-[13px] leading-[1.5] text-ink">
        {message}
      </p>
      <div className="flex items-center gap-2">
        <input
          aria-label={t("noteLabel")}
          placeholder={t("notePlaceholder")}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          className="h-[32px] min-w-0 flex-1 rounded-lg border border-hairline bg-background px-3 text-[12.5px] outline-none focus:ring-1 focus:ring-brand/40"
        />
        <button
          type="submit"
          className="inline-flex h-[32px] flex-none cursor-pointer items-center whitespace-nowrap rounded-lg bg-foreground px-3.5 text-[12.5px] font-semibold text-background hover:bg-foreground/90"
        >
          {t("handBackDone")}
        </button>
      </div>
    </form>
  );
}

/** The desktop app's browser for this conversation, in the side panel. */
export function BrowserPanel({
  state,
  onClose,
}: {
  state: ConversationBrowserState;
  onClose: () => void;
}) {
  const t = useTranslations("artifacts.browser");
  const tc = useTranslations("common");
  const { threadId } = state;
  const viewport = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState<string | null>(null);
  // What the user types in the address bar; null shows the page's address.
  const [draft, setDraft] = useState<string | null>(null);

  useLayoutEffect(() => {
    const browser = shellBrowser();
    const element = viewport.current;
    if (!browser || !element) return;
    let last = "";
    let hidden = false;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        const panel = element.closest("aside") ?? element;
        const cover = covered(panel, rect) || rect.width < 2 || rect.height < 2;
        if (cover !== hidden) {
          hidden = cover;
          if (cover) {
            void browser.capture(threadId).then((image) => {
              if (hidden) setStill(image);
            });
          } else {
            setStill(null);
          }
        }
        const next: BrowserRect | null = cover
          ? null
          : {
              x: Math.round(rect.left),
              y: Math.round(rect.top),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
        const key = JSON.stringify(next);
        if (key === last) return;
        last = key;
        void browser.attach(threadId, next);
      });
    };
    const resize = new ResizeObserver(sync);
    resize.observe(element);
    const portals = new MutationObserver(sync);
    portals.observe(document.body, { childList: true });
    window.addEventListener("resize", sync);
    // Moves without a resize (a sidebar sliding, a dialog fading out).
    const timer = window.setInterval(sync, 400);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      portals.disconnect();
      window.removeEventListener("resize", sync);
      window.clearInterval(timer);
      void browser.attach(threadId, null);
    };
  }, [threadId]);

  const send = (command: BrowserCommand, arg?: string) => {
    const browser = shellBrowser();
    if (!browser) return;
    void browser.command(threadId, command, arg).then((result) => {
      if (result && "error" in result) toast.error(result.error);
    });
  };

  const handingBack = state.control === "user";

  return (
    <>
      <header className="flex items-center gap-2.5 border-b border-hairline py-3 pl-5 pr-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="truncate text-[14.5px] font-bold">
            {state.title || t("title")}
          </h2>
          <p className="flex items-center gap-1.5 truncate text-[11px] text-label">
            {state.busy && <Loader2 className="size-3 animate-spin" />}
            {status(t, state)}
          </p>
        </div>
        {!state.handOver && (
          <button
            type="button"
            onClick={() => {
              send(handingBack ? "give_back" : "take_over");
            }}
            className="inline-flex h-[30px] flex-none cursor-pointer items-center whitespace-nowrap rounded-lg border border-hairline px-3 text-[12.5px] font-semibold text-ink hover:bg-hover"
          >
            {handingBack ? t("handBack") : t("takeOver")}
          </button>
        )}
        <button
          type="button"
          aria-label={t("hide")}
          title={t("hide")}
          onClick={onClose}
          className="flex size-8 flex-none items-center justify-center rounded-lg text-subtle hover:bg-hover"
        >
          <X className="size-3.5" />
        </button>
      </header>
      <div className="flex items-center gap-1 border-b border-hairline px-2 py-1.5">
        <ToolbarButton
          label={tc("back")}
          disabled={!state.canGoBack}
          onClick={() => {
            send("back");
          }}
        >
          <ArrowLeft className="size-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t("forward")}
          disabled={!state.canGoForward}
          onClick={() => {
            send("forward");
          }}
        >
          <ArrowRight className="size-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t("reload")}
          onClick={() => {
            send("reload");
          }}
        >
          {state.loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RotateCw className="size-3.5" />
          )}
        </ToolbarButton>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft) send("navigate", draft);
            setDraft(null);
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <input
            aria-label={t("address")}
            value={draft ?? displayUrl(state.url)}
            onFocus={(event) => {
              setDraft(state.url);
              const input = event.currentTarget;
              requestAnimationFrame(() => {
                input.select();
              });
            }}
            onBlur={() => {
              setDraft(null);
            }}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            spellCheck={false}
            className="h-[30px] w-full rounded-lg bg-hover px-3 font-mono text-[12px] text-ink outline-none focus:ring-1 focus:ring-brand/40 dark:bg-white/[0.06]"
          />
        </form>
      </div>
      {state.handOver && (
        <HandOver
          key={state.handOver}
          message={state.handOver}
          onDone={(note) => {
            send("give_back", note);
          }}
        />
      )}
      <div
        ref={viewport}
        className="relative min-h-0 flex-1 bg-hover"
      >
        {still && (
          // A data URL captured from the browser view.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={still}
            alt=""
            className="absolute inset-0 size-full object-cover object-left-top"
          />
        )}
      </div>
    </>
  );
}
