import type { Metadata } from "next";
import { NEVER_RUN_GROUPS } from "@focal-ai/core";
import { LIMITS } from "@focal-ai/lens";
import { SiteHeader } from "@/components/site/SiteHeader";

export const metadata: Metadata = {
  title: "Privacy — focal",
  description: "What focal reads, what leaves your browser, who else sees it, and how to get rid of it.",
};

/**
 * The privacy policy, and a Chrome Web Store requirement.
 *
 * Written from what the code does rather than from a template. The limits and
 * blocked categories are rendered from the values the extension enforces, so
 * this page cannot drift from them.
 */

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}

const Term = ({ children }: { children: React.ReactNode }) => <strong className="text-ink">{children}</strong>;

const THIRD_PARTIES = [
  {
    name: "Anthropic",
    what: "The text of a page you ask focal to read, together with your brief, so Claude can decide what to point out. Also any memory export you import. Your name, email and account are not sent with it, but your brief or the page may mention them.",
  },
  { name: "Qloo", what: "Names and tags you search for or save on the Chat and Profile pages, and a city if you give one." },
  { name: "Groq, Cerebras or OpenRouter", what: "Your messages on the Chat page and the names already in your taste profile." },
  { name: "WorkOS", what: "Your email address, to sign you in." },
  { name: "Neon", what: "Hosts the database that holds what is listed under “What is stored”." },
  { name: "Vercel", what: "Hosts this site and its API, so requests pass through it." },
];

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-10">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Privacy</h1>
          <p className="text-sm text-muted">
            focal reads a page when you ask it to, and tells you what on it matters because of facts you or your assistant wrote down. This page says exactly what that
            involves, who else sees it, and how to delete it.
          </p>
        </div>

        <Section id="only-when-pressed" title="focal reads a page only when you press the button">
          <p>
            The extension has no standing access to the sites you visit. Pressing the button, or its keyboard shortcut, gives it access to that one tab. Each press reads the
            page once. There is no automatic mode, and focal keeps no record of which pages you visit or read.
          </p>
        </Section>

        <Section id="what-leaves" title="What leaves your browser when you press it">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <Term>The page&apos;s visible text</Term>, up to {LIMITS.pageText.toLocaleString("en-US")} characters of its main content. That includes anything personal shown in that
              text, so think before pressing it on a page about you or someone else.
            </li>
            <li>
              <Term>The page&apos;s title and its site&apos;s hostname</Term>, for example <code className="px-1">example.com</code>. The full address is not sent.
            </li>
            <li>
              <Term>Your own Anthropic key</Term>, if you added one to the extension. It is used for that request and not stored by focal.
            </li>
          </ul>
          <p>
            focal&apos;s server adds your brief and sends both to Anthropic&apos;s Claude. The page&apos;s text and the notes that come back are not saved or logged by focal.
          </p>
        </Section>

        <Section id="what-does-not" title="What focal does not read">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Text you type into fields, text areas and editors on the page, and text the page keeps hidden.</li>
            <li>Images, embedded frames, cookies, or anything else the site stores.</li>
            <li>Any page with a visible password field, or with a payment field.</li>
            <li>Your browsing history.</li>
          </ul>
        </Section>

        <Section id="never-run" title="Sites focal refuses to read">
          <p>These are built in and can&apos;t be switched on. Pressing the button there does nothing. You can add more sites in settings.</p>
          <ul className="flex flex-wrap gap-1.5">
            {NEVER_RUN_GROUPS.map((g) => (
              <li key={g.category} className="rounded-full border border-line px-2.5 py-0.5 text-xs">
                {g.label}
              </li>
            ))}
          </ul>
          <p>The list is made of known sites and address patterns, so it can miss one. If a page is sensitive, don&apos;t press the button.</p>
        </Section>

        <Section id="sites" title="What the site you are on can see">
          <p>
            focal&apos;s notes sit in sealed containers that the site&apos;s own scripts can&apos;t read. A site could still notice that something was added, and where. When focal hides a
            part of a page, the site could tell which part, so facts marked private are never used to hide anything.
          </p>
        </Section>

        <Section id="stored" title="What is stored, and for how long">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <Term>Your account</Term>: the email address you signed in with, and a count of how many pages you have read, for the free limit.
            </li>
            <li>
              <Term>Your brief</Term>: the facts you or your assistant wrote, who wrote each one and when. Lines your assistant replaces or removes are kept so you can put
              them back, until you delete them. Your own delete is immediate and final.
            </li>
            <li>
              <Term>Your taste profile and its history</Term>, if you use the Chat or Profile pages. Kept until you delete your account.
            </li>
            <li>
              <Term>Sites you chose to skip.</Term>
            </li>
            <li>
              <Term>In your browser only</Term>: your sign-in to focal, your skipped sites, and your own Anthropic key if you added one.
            </li>
          </ul>
          <p>Connected assistants can read your whole brief, including private facts, and can change it.</p>
        </Section>

        <Section id="third-parties" title="Who else sees it">
          <ul className="flex flex-col gap-2">
            {THIRD_PARTIES.map((p) => (
              <li key={p.name} className="rounded-lg border border-line bg-surface px-3 py-2">
                <span className="text-sm font-medium text-ink">{p.name}</span>
                <p className="text-xs text-muted">{p.what}</p>
              </li>
            ))}
          </ul>
          <p>
            The Claude model focal uses requires Anthropic to keep what is sent to it for 30 days, and for up to two years when its safety systems flag something. Anthropic
            says it does not train its models on it without permission. See{" "}
            <a className="underline" href="https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention">
              Anthropic&apos;s data retention page
            </a>
            . Other providers keep prompts under their own terms.
          </p>
          <p className="text-ink">focal does not sell your data, and does not use it for advertising.</p>
        </Section>

        <Section id="control" title="Getting it back, or getting rid of it">
          <p>
            You can edit or delete any line of <a className="underline" href="/brief">your brief</a>. From{" "}
            <a className="underline" href="/settings">
              settings
            </a>{" "}
            you can download everything focal holds about you as JSON, or delete your account and everything in it.
          </p>
          <p>Removing the extension means focal can no longer read any page. Your account keeps what you saved until you delete it.</p>
        </Section>

        <Section id="contact" title="Contact">
          <p>
            Questions, or want your data removed by hand? Open an issue at{" "}
            <a className="underline" href="https://github.com/tsangh5/focal.ai">
              github.com/tsangh5/focal.ai
            </a>
            , without personal details, because issues there may be public.
          </p>
        </Section>
      </main>
    </>
  );
}
