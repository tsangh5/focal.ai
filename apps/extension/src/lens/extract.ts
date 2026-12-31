import { LIMITS, type Passage } from "@focal-ai/lens";

/** On every node focal adds; never read back as page text. */
export const FOCAL_ATTR = "data-focal";

export interface PagePassage extends Passage {
  el: HTMLElement;
  /** False when the element also holds other blocks, so hiding it would take more than this text. */
  whole: boolean;
  /** For each character of `text`: the text node and offset it came from, or null for an added space. */
  at: ({ node: Text; offset: number } | null)[];
}

export interface Extracted {
  passages: PagePassage[];
  /** The page was longer than one read covers. */
  truncated: boolean;
}

const SKIP = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "HEAD", "IFRAME", "CANVAS", "VIDEO", "AUDIO", "OBJECT", "DIALOG",
  // What the user typed or could type never leaves the page.
  "INPUT", "TEXTAREA", "SELECT", "BUTTON", "NAV", "FOOTER",
]);
const SKIP_ROLES = /^(navigation|menu|menubar|tablist|banner|contentinfo|toolbar|dialog|alertdialog|search|textbox|combobox|button)$/;
const BLOCK = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FORM",
  "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP", "HR", "LI", "MAIN", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE",
  "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
]);

function visible(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === "function") return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !el.hidden && style?.display !== "none" && style?.visibility !== "hidden";
}

function skip(el: HTMLElement): boolean {
  if (SKIP.has(el.tagName.toUpperCase()) || el.hasAttribute(FOCAL_ATTR)) return true;
  if (el.isContentEditable || /^(|true|plaintext-only)$/.test(el.getAttribute("contenteditable") ?? "false")) return true;
  if (SKIP_ROLES.test(el.getAttribute("role") ?? "")) return true;
  // Hidden text is a common place to plant instructions for a model, and the reader can't see it.
  return !visible(el);
}

const inline = (el: Element) => !BLOCK.has(el.tagName) && /^(inline|contents|)$/.test(el.ownerDocument.defaultView?.getComputedStyle(el).display ?? "");
const holdsBlock = (el: Element) => [...el.querySelectorAll("*")].some((c) => BLOCK.has(c.tagName) && c.tagName !== "HR");

/** Collapses whitespace while remembering where each character sits in the DOM. */
class TextRun {
  text = "";
  at: PagePassage["at"] = [];

  space(): void {
    if (this.text && !this.text.endsWith(" ")) {
      this.text += " ";
      this.at.push(null);
    }
  }

  add(node: Text): void {
    for (let i = 0; i < node.data.length; i++) {
      const ch = node.data[i]!;
      if (/\s/.test(ch)) {
        this.space();
        // Point the collapsed space at a real one, so a range can start or end next to it.
        if (this.at.length > 0) this.at[this.at.length - 1] ??= { node, offset: i };
      } else if (!/\p{Cf}/u.test(ch)) {
        this.text += ch;
        this.at.push({ node, offset: i });
      }
    }
  }

  walk(el: HTMLElement, ownOnly = false): void {
    for (const child of el.childNodes) {
      if (child.nodeType === 3) this.add(child as Text);
      else if (child.nodeType === 1) {
        const c = child as HTMLElement;
        if (c.tagName === "BR") this.space();
        else if (skip(c)) continue;
        else if (ownOnly && (BLOCK.has(c.tagName) || holdsBlock(c))) this.space();
        else if (inline(c)) this.walk(c);
        else {
          this.space();
          this.walk(c);
          this.space();
        }
      }
    }
  }
}

function root(doc: Document): HTMLElement {
  const long = (el: HTMLElement) => visible(el) && (el.textContent?.trim().length ?? 0) >= 400;
  const main = [...doc.querySelectorAll<HTMLElement>("main, [role=main]")].find(long);
  if (main) return main;
  const articles = [...doc.querySelectorAll<HTMLElement>("article")].filter(long);
  // Several articles are a feed, not the page's one article.
  return articles.length === 1 ? articles[0]! : doc.body;
}

/** The page's readable text, as numbered passages in reading order. */
export function extract(doc: Document): Extracted {
  const passages: PagePassage[] = [];
  let used = 0;
  let truncated = false;

  const push = (el: HTMLElement, kind: Passage["kind"], whole: boolean): void => {
    const run = new TextRun();
    run.walk(el, !whole);
    const start = run.text.length - run.text.trimStart().length;
    const text = run.text.trim().slice(0, LIMITS.passageText);
    if (text.length < 2 || !/[\p{L}\p{N}]/u.test(text)) return;
    if (passages.length >= LIMITS.passages || used + text.length > LIMITS.pageText) {
      truncated = true;
      return;
    }
    used += text.length;
    passages.push({ id: `p${passages.length}`, kind, text, el, whole, at: run.at.slice(start, start + text.length) });
  };

  const visit = (el: HTMLElement): void => {
    if (truncated || skip(el)) return;
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) return push(el, "h", true);
    // A row reads as one line, unless its cells are page layout.
    if (tag === "TR" && !el.querySelector("table, ul, ol, h1, h2, h3") && (el.textContent?.length ?? 0) <= LIMITS.passageText) return push(el, "t", true);
    if (!holdsBlock(el)) return push(el, tag === "LI" ? "li" : "x", true);
    if ([...el.childNodes].some((n) => (n.nodeType === 3 && n.textContent!.trim()) || (n.nodeType === 1 && !BLOCK.has((n as Element).tagName) && !holdsBlock(n as Element) && n.textContent!.trim()))) {
      push(el, tag === "LI" ? "li" : "x", false);
    }
    for (const child of el.children) {
      if (BLOCK.has(child.tagName) || holdsBlock(child)) visit(child as HTMLElement);
    }
  };
  visit(root(doc));
  return { passages, truncated };
}

/** The DOM range for exact words in a passage; null when the page has changed under it. */
export function rangeOf(passage: PagePassage, quote: string): Range | null {
  const from = passage.text.indexOf(quote);
  if (from < 0) return null;
  const spots = passage.at.slice(from, from + quote.length).filter((s) => s !== null);
  const first = spots[0];
  const last = spots.at(-1);
  if (!first?.node.isConnected || !last?.node.isConnected) return null;
  const range = passage.el.ownerDocument.createRange();
  try {
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
  } catch {
    return null;
  }
  return range;
}
