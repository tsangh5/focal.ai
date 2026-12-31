import type { NeverRunCategory } from "@focal-ai/core/neverRun";
import type { BlockedReason } from "../guards/eligibility";

const KIND: Partial<Record<NeverRunCategory, string>> = {
  banking: "banking and payment sites",
  health: "health sites",
  government: "government sites",
  email: "email",
  messaging: "messages",
  documents: "private documents and accounts",
  passwords: "password managers",
  "sign-in": "sign-in and checkout pages",
  assistant: "chats with AI assistants",
};

export function reasonText(reason: BlockedReason): string {
  if (reason.kind === "scheme") return "focal can't read this page.";
  if (reason.kind === "skipped") return "You chose to skip this site in settings.";
  return `focal never reads ${KIND[reason.category] ?? "this kind of site"}.`;
}
