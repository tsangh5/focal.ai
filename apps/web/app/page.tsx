import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { buttonVariants } from "@/components/ui/button";
import { authEnabled } from "@/lib/server/auth/config";

const STEPS = [
  {
    title: "Your assistant writes your brief",
    body: "Connect Claude, ChatGPT or another assistant, and it keeps a short list of facts: what you're working on, your limits, what you've decided. You can read and change every line.",
  },
  {
    title: "Press the button on a page",
    body: "focal reads the page against your brief and adds notes where something changes what the page means for you. When nothing does, it says so.",
  },
  {
    title: "Stay in control",
    body: "Nothing is read until you press. Banking, health, email and sign-in pages are always blocked, and one click puts the original page back.",
  },
];

export default function Home() {
  // Without sign-in configured (local dev), onboarding runs for the dev viewer directly.
  const start = authEnabled() ? "/sign-in?returnTo=%2Fonboarding" : "/onboarding";
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-14 px-4 py-16">
        <section className="flex max-w-2xl flex-col gap-5">
          <h1 className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">The web, rendered for you.</h1>
          <p className="text-lg text-muted">
            Your assistant knows your budget, your plans and what you&apos;ve already ruled out. focal brings that to the page you&apos;re reading, so you see what
            matters to you without having to explain it again.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={start} className={buttonVariants({ size: "lg" })}>
              Get started
            </Link>
            <Link href="/connect" className={buttonVariants({ variant: "outline", size: "lg" })}>
              Install the extension
            </Link>
          </div>
        </section>

        <section aria-labelledby="how" className="flex flex-col gap-4">
          <h2 id="how" className="text-sm font-medium uppercase tracking-wide text-muted">
            How it works
          </h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-5">
                <span className="text-xs font-medium text-accent">Step {i + 1}</span>
                <h3 className="text-base font-semibold text-ink">{step.title}</h3>
                <p className="text-sm text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}
