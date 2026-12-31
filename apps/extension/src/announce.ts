import { isTrustedOrigin } from "./config";

/**
 * Runs on focal's own site only: publishes the extension id so /connect can
 * message this extension without being configured with it. The id Chrome gave
 * an extension can differ per build, and a mismatch looks exactly like "not
 * installed" from the page's side.
 */
if (chrome.runtime?.id && isTrustedOrigin(location.origin)) {
  document.documentElement.dataset.focalExtensionId = chrome.runtime.id;
}
