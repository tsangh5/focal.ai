import type { Move, PageInput } from "@focal-ai/lens";

export interface LensResponse {
  status: "found" | "nothing" | "empty_brief";
  moves: Move[];
  /** The facts the moves cite, in the user's own words. */
  facts: { id: string; text: string }[];
}

export type ExtensionMessage =
  /** Popup → worker: the user pressed the button on this tab. */
  | { type: "read-page"; tabId: number }
  /** Page script → worker: the page's text, only in answer to a press. */
  | { type: "lens"; page: PageInput }
  | { type: "open-fact"; id: string }
  | { type: "open-focal"; to: "brief" | "sign-in" };

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string; message?: string };

/** Messages the focal website may send through externally_connectable. */
export type ExternalMessage =
  | { type: "focal:session"; token: string; email?: string }
  | { type: "focal:signout" }
  | { type: "focal:settings"; settings: unknown }
  | { type: "focal:ping" };
