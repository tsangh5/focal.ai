import { button, el, sealed } from "./render";

const CSS = `
:host { all: initial; position: fixed !important; right: 16px; bottom: 16px; z-index: 2147483647; }
.panel { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; max-width: min(440px, calc(100vw - 32px)); box-sizing: border-box; padding: 10px 14px; border-radius: 12px;
  background: #17141f; color: #fafafa; font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #8b74ff; flex: none; }
.busy .dot { animation: pulse 1s ease-in-out infinite alternate; }
@keyframes pulse { to { opacity: .25; } }
@media (prefers-reduced-motion: reduce) { .busy .dot { animation: none; } }
button { all: unset; cursor: pointer; font-weight: 600; color: #c4b8ff; }
button:hover { text-decoration: underline; }
button:focus-visible { outline: 2px solid #c4b8ff; outline-offset: 2px; border-radius: 3px; }
`;

export interface Panel {
  say(text: string, actions?: [label: string, onPress: () => void][], busy?: boolean): void;
  remove(): void;
}

/** The small status bar in the corner, the only thing focal shows besides its notes. */
export function createPanel(doc: Document): Panel {
  const { host, root } = sealed(doc, "panel", CSS);
  const box = el(doc, "div", "panel");
  box.setAttribute("role", "status");
  root.append(box);
  doc.documentElement.append(host);
  return {
    say(text, actions = [], busy = false) {
      box.className = busy ? "panel busy" : "panel";
      box.replaceChildren(el(doc, "span", "dot"), el(doc, "span", "", text), ...actions.map(([label, run]) => button(doc, label, run)));
    },
    remove: () => host.remove(),
  };
}
