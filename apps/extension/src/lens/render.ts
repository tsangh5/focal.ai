import type { Move } from "@focal-ai/lens";
import { FOCAL_ATTR, rangeOf, type PagePassage } from "./extract";

export interface RenderHooks {
  /** "Not true any more" on a note. */
  onFact(id: string): void;
}

export interface Rendered {
  /** Notes and marks on the page, in reading order. */
  callouts: HTMLElement[];
  folded: number;
  undo(): void;
}

const CARD_CSS = `
:host { all: initial; display: block !important; }
.card { box-sizing: border-box; max-width: 560px; margin: 8px 0; padding: 10px 12px; border-radius: 10px; border: 1px solid #cdc4f5; border-left: 4px solid #6e56cf;
  background: #f7f5ff; color: #1f1a33; font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: left; white-space: normal; cursor: default; }
.text { font-weight: 500; }
.why { margin-top: 4px; font-size: 12px; color: #5b5470; overflow-wrap: anywhere; }
.row { display: flex; gap: 12px; margin-top: 6px; }
button { all: unset; cursor: pointer; font-size: 12px; font-weight: 500; color: #5a43b8; }
button:hover { text-decoration: underline; }
button:focus-visible { outline: 2px solid #6e56cf; outline-offset: 2px; border-radius: 3px; }
.fold { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; max-width: none; border-left-width: 1px; border-style: dashed; padding: 6px 12px; font-size: 13px; }
.fold .text { flex: 1 1 240px; font-weight: 400; }
@media (prefers-color-scheme: dark) { .card { box-shadow: 0 0 0 1px rgba(0,0,0,.2); } }
`;

/**
 * An element whose contents the site's scripts can't read: the shadow root is
 * closed and made in the extension's own world, so the page can see that
 * something was added, but not what it says.
 */
export function sealed(doc: Document, name: string, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement("div");
  host.setAttribute(FOCAL_ATTR, name);
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = css;
  root.append(style);
  // A card can sit inside a link or a clickable tile; using it must not trigger the site.
  for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "keydown", "auxclick"]) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  host.addEventListener("click", (e) => e.preventDefault());
  return { host, root };
}

export function el(doc: Document, tag: string, className: string, text?: string): HTMLElement {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(doc: Document, label: string, onPress: () => void): HTMLElement {
  const b = el(doc, "button", "", label);
  b.setAttribute("type", "button");
  // Ignore clicks a page script makes up.
  b.addEventListener("click", (e) => e.isTrusted && onPress());
  return b;
}

/** Where a card for this passage goes: inside its own block, unless that would be clipped or part of a link. */
function place(passage: PagePassage, host: HTMLElement, quote: Range | null): void {
  const { el: target } = passage;
  const doc = target.ownerDocument;
  const view = doc.defaultView!;
  if (target.tagName === "TR") {
    const from = quote?.startContainer.parentElement?.closest("td, th");
    const cell = from && target.contains(from) ? from : target.querySelector("td, th");
    return void (cell ?? target).append(host);
  }
  let outer: HTMLElement | null = null;
  for (let n: HTMLElement | null = target; n && n !== doc.body; n = n.parentElement) {
    const style: CSSStyleDeclaration = view.getComputedStyle(n);
    const clipped: boolean = n === target && (/hidden|clip/.test(style.overflow) || style.display.includes("flex") || style.display.includes("grid"));
    if (clipped || n.matches("a, button, summary, label")) outer = n;
  }
  if (outer && !/^(LI|DD|DT|TD|TH)$/.test(outer.tagName)) outer.after(host);
  else if (passage.whole) target.append(host);
  else {
    // Mixed content: put the card next to its text, not after every nested block.
    const last = passage.at.findLast((s) => s !== null)!.node;
    let child: Node = last;
    while (child.parentNode && child.parentNode !== target) child = child.parentNode;
    if (child.parentNode === target) (child as ChildNode).after(host);
    else target.append(host);
  }
}

/** Highlights drawn over the page, so the site's own text is never wrapped or changed. */
function highlighter(doc: Document) {
  const { host, root } = sealed(
    doc,
    "marks",
    `:host { all: initial; position: absolute !important; top: 0; left: 0; width: 0; height: 0; z-index: 2147483000; pointer-events: none !important; }
     i { position: absolute; border-radius: 3px; background: rgba(255, 200, 40, .32); box-shadow: 0 2px 0 rgba(214, 140, 0, .9); }`,
  );
  const layer = el(doc, "div", "");
  root.append(layer);
  const ranges: Range[] = [];
  let frame = 0;
  const view = doc.defaultView!;
  const draw = () => {
    frame = 0;
    // The layer's own position is the origin, whatever the page does to <html>.
    const origin = host.getBoundingClientRect();
    layer.replaceChildren(
      ...ranges.flatMap((r) =>
        [...r.getClientRects()]
          .filter((b) => b.width > 0 && b.height > 0)
          .map((b) => {
            const box = doc.createElement("i");
            box.style.cssText = `left:${b.left - origin.left - 1}px;top:${b.top - origin.top}px;width:${b.width + 2}px;height:${b.height}px`;
            return box;
          }),
      ),
    );
  };
  const redraw = () => void (frame ||= view.requestAnimationFrame(draw));
  const watcher = typeof ResizeObserver === "function" ? new ResizeObserver(redraw) : null;
  return {
    start(list: Range[]) {
      if (list.length === 0) return;
      ranges.push(...list);
      doc.documentElement.append(host);
      watcher?.observe(doc.body);
      // Capture: scrolling inside a panel moves its text without moving the page.
      doc.addEventListener("scroll", redraw, { capture: true, passive: true });
      view.addEventListener("resize", redraw);
      draw();
    },
    stop() {
      watcher?.disconnect();
      doc.removeEventListener("scroll", redraw, { capture: true });
      view.removeEventListener("resize", redraw);
      if (frame) view.cancelAnimationFrame(frame);
      host.remove();
    },
    drop(range: Range) {
      const i = ranges.indexOf(range);
      if (i >= 0) ranges.splice(i, 1);
      redraw();
    },
  };
}

export function render(doc: Document, passages: PagePassage[], moves: Move[], facts: Map<string, string>, hooks: RenderHooks): Rendered {
  const index = new Map(passages.map((p, i) => [p.id, i]));
  const undos: (() => void)[] = [];
  const callouts: { at: number; host: HTMLElement }[] = [];
  const ranges: Range[] = [];
  const marks = highlighter(doc);
  let folded = 0;

  for (const move of moves) {
    if (move.type === "fold") {
      const run = passages.slice(index.get(move.from) ?? 0, (index.get(move.through) ?? -1) + 1).filter((p) => p.whole && p.el.isConnected);
      const first = run[0];
      if (!first) continue;
      const { host, root } = sealed(doc, "fold", CARD_CSS);
      const saved = run.map((p) => [p.el, p.el.style.getPropertyValue("display"), p.el.style.getPropertyPriority("display")] as const);
      // Lists and tables only take their own kind of child.
      let bar: HTMLElement = host;
      if (first.el.tagName === "TR") {
        bar = doc.createElement("tr");
        const cell = doc.createElement("td");
        cell.colSpan = 100;
        cell.append(host);
        bar.append(cell);
      } else if (first.el.tagName === "LI") {
        bar = doc.createElement("li");
        bar.style.listStyle = "none";
        bar.append(host);
      }
      bar.setAttribute(FOCAL_ATTR, "fold");
      const show = () => {
        for (const [node, value, priority] of saved) {
          if (value) node.style.setProperty("display", value, priority);
          else node.style.removeProperty("display");
          if (!node.getAttribute("style")) node.removeAttribute("style");
        }
        bar.remove();
      };
      const card = el(doc, "div", "card fold");
      card.append(el(doc, "span", "text", `${run.length} hidden: ${move.text}`), button(doc, "Show", show));
      root.append(card);
      first.el.before(bar);
      for (const p of run) p.el.style.setProperty("display", "none", "important");
      folded += run.length;
      undos.push(show);
      continue;
    }
    const at = index.get(move.passage);
    const passage = at === undefined ? undefined : passages[at];
    if (at === undefined || !passage?.el.isConnected) continue;
    const range = move.type === "mark" ? rangeOf(passage, move.quote) : null;
    if (range) ranges.push(range);
    const { host, root } = sealed(doc, "note", CARD_CSS);
    const card = el(doc, "div", "card");
    card.setAttribute("role", "note");
    const buttons = el(doc, "div", "row");
    const hide = () => {
      host.remove();
      if (range) marks.drop(range);
    };
    buttons.append(button(doc, "Hide", hide), button(doc, "Not true any more", () => hooks.onFact(move.fact)));
    card.append(el(doc, "div", "text", move.text), el(doc, "div", "why", `Because: ${facts.get(move.fact) ?? ""}`), buttons);
    root.append(card);
    place(passage, host, range);
    callouts.push({ at, host });
    undos.push(() => host.remove());
  }
  // After every card is in, so the highlights land where the text ended up.
  marks.start(ranges);
  undos.push(() => marks.stop());

  let undone = false;
  return {
    callouts: callouts.sort((a, b) => a.at - b.at).map((c) => c.host),
    folded,
    undo() {
      if (undone) return;
      undone = true;
      for (const u of undos.reverse()) u();
    },
  };
}
