import type { ExtensionMessage, Reply } from "../api";
import { FOCAL_HOSTS, FOCAL_ORIGIN } from "../config";
import { blockedReason } from "../guards/eligibility";
import { getOwnKey, getSession, getSettings, setOwnKey } from "../storage";
import { reasonText } from "./reasons";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function main(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const session = await getSession();
  $("brief").setAttribute("href", `${FOCAL_ORIGIN}/brief`);
  $("account").textContent = session ? `Signed in${session.email ? ` as ${session.email}` : ""}` : "Not signed in";

  const read = $<HTMLButtonElement>("read");
  const status = $("status");
  const blocked = blockedReason(tab?.url ?? "", await getSettings(), FOCAL_HOSTS);
  if (!session) {
    const link = document.createElement("a");
    link.href = `${FOCAL_ORIGIN}/sign-in?from=extension`;
    link.target = "_blank";
    link.textContent = "Sign in";
    $("account").append(" · ", link);
    status.textContent = "Sign in to use focal.";
  } else if (blocked) {
    status.textContent = reasonText(blocked);
  } else if (tab?.id !== undefined) {
    const tabId = tab.id;
    status.textContent = "Sends this page's text to focal once. Nothing is read until you press.";
    read.disabled = false;
    read.addEventListener("click", async () => {
      read.disabled = true;
      const reply: Reply<null> = await chrome.runtime.sendMessage({ type: "read-page", tabId } satisfies ExtensionMessage);
      if (reply.ok) window.close();
      else status.textContent = "focal can't read this page.";
    });
  }

  const input = $<HTMLInputElement>("own-key");
  const keyStatus = $("own-key-status");
  const saved = await getOwnKey();
  if (saved) {
    input.value = saved;
    $("own-key-summary").textContent = "Your Anthropic key is in use";
  }
  $("own-key-save").addEventListener("click", async () => {
    const next = input.value.trim();
    await setOwnKey(next);
    keyStatus.textContent = next ? "Saved in this browser." : "Cleared.";
  });
}

void main();
