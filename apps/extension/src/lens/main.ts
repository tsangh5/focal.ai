import type { ExtensionMessage, LensResponse, Reply } from "../api";
import { hasSensitiveField } from "../guards/fields";
import { extract } from "./extract";
import { createPanel, type Panel } from "./panel";
import { render, type Rendered } from "./render";

/**
 * Injected into the page when the user presses the button, and not before.
 * Pressing again clears the last result and reads the page as it is now.
 */

interface Run {
  stop(): void;
}

const slot = globalThis as { __focalRun?: Run };

const FAILED: Record<string, string> = {
  UNAUTHORIZED: "Sign in to focal first.",
  NETWORK: "focal couldn't be reached. Press the button to try again.",
  BLOCKED_SITE: "focal never reads this kind of site.",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function send<T>(msg: ExtensionMessage): Promise<Reply<T>> {
  return chrome.runtime.sendMessage(msg);
}

export async function start(): Promise<void> {
  slot.__focalRun?.stop();
  const panel: Panel = createPanel(document);
  const href = location.href;
  let shown: Rendered | null = null;
  let stopped = false;
  // An app can swap the page without a reload; notes about the old one must not stay.
  const watch = setInterval(() => location.href !== href && run.stop(), 500);
  const run: Run = {
    stop() {
      stopped = true;
      clearInterval(watch);
      shown?.undo();
      panel.remove();
      if (slot.__focalRun === run) slot.__focalRun = undefined;
    },
  };
  slot.__focalRun = run;
  const close: [string, () => void] = ["Close", run.stop];

  if (hasSensitiveField(document)) return panel.say("focal doesn't read pages with a password or payment field.", [close]);
  const { passages, truncated } = extract(document);
  if (passages.length === 0) return panel.say("There's no text here for focal to read.", [close]);

  panel.say("Reading this page for you…", [["Cancel", run.stop]], true);
  let reply: Reply<LensResponse>;
  try {
    reply = await send<LensResponse>({
      type: "lens",
      page: { host: location.hostname, title: document.title.slice(0, 300), passages: passages.map(({ id, kind, text }) => ({ id, kind, text })) },
    });
  } catch {
    reply = { ok: false, error: "NETWORK" };
  }
  if (stopped) return;

  if (!reply.ok) {
    const signIn: [string, () => void][] = reply.error === "UNAUTHORIZED" ? [["Sign in", () => void send({ type: "open-focal", to: "sign-in" })]] : [];
    return panel.say(FAILED[reply.error] ?? reply.message ?? "Something went wrong. Press the button to try again.", [...signIn, close]);
  }
  const { status, moves, facts } = reply.data;
  if (status === "empty_brief") {
    return panel.say("focal doesn't know anything about you yet.", [["Start your brief", () => void send({ type: "open-focal", to: "brief" })], close]);
  }
  const partly = truncated ? " Only the first part of this long page was read." : "";
  if (moves.length > 0) shown = render(document, passages, moves, new Map(facts.map((f) => [f.id, f.text])), { onFact: (id) => void send({ type: "open-fact", id }) });
  if (!shown || (shown.callouts.length === 0 && shown.folded === 0)) return panel.say(`Nothing on this page changes anything for you.${partly}`, [close]);

  const { callouts, folded } = shown;
  const parts = [callouts.length ? plural(callouts.length, "thing") + " to know" : "", folded ? `${plural(folded, "part")} hidden` : ""].filter(Boolean);
  let next = 0;
  const jump: [string, () => void] = [
    callouts.length > 1 ? "Next" : "Show me",
    () => {
      const here = callouts.filter((c) => c.isConnected);
      here[next++ % here.length]?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
  ];
  panel.say(`${parts.join(", ")}.${partly}`, [...(callouts.length ? [jump] : []), ["Original page", run.stop]]);
}

void start();
