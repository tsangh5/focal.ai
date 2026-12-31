/**
 * @focal-ai/lens: the brief (facts about a person), the lens prompt, and the
 * checks every move passes before it can reach a page. No network and no
 * dependencies here; `@focal-ai/lens/model` holds the Claude calls.
 */
export * from "./types";
export * from "./facts";
export * from "./moves";
export { lensPrompt, LENS_SYSTEM, type LensPrompt } from "./prompt";
