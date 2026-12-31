"use client";

import Link from "next/link";
import { useState } from "react";
import { SkipSites } from "@/components/account/SiteSettings";
import { BriefEditor } from "@/components/brief/BriefEditor";
import { ConnectExtension } from "@/components/connect/ConnectExtension";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const STEPS = ["Your brief", "Sites to skip", "Extension", "Try it"] as const;

/** Account-first onboarding: start the brief, pick sites to skip, connect the extension, try it. */
export function Onboarding({ extensionId, accounts }: { extensionId: string; accounts: boolean }) {
  const [step, setStep] = useState(0);

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Onboarding steps">
        {/* Two by two on phones, one row from sm up. */}
        <ol className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {STEPS.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
                className={cn(
                  "w-full rounded-full px-3 py-2 text-xs sm:w-auto sm:py-1",
                  i === step ? "bg-accent font-medium text-white" : "border border-line text-muted hover:text-ink",
                )}
              >
                {i + 1}. {label}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {step === 0 ? <BriefEditor /> : null}
      {step === 1 ? <SkipSites extensionId={extensionId} /> : null}
      {step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Connect the extension</CardTitle>
            <CardDescription>
              Install focal in Chrome, Edge, Brave, Arc or Opera, then connect it to this account so it can use your brief.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {accounts ? (
              <ConnectExtension extensionId={extensionId} />
            ) : (
              <p className="text-sm text-muted">Sign-in isn&apos;t configured on this server, so the extension uses the local dev session.</p>
            )}
          </CardContent>
        </Card>
      ) : null}
      {step === 3 ? (
        <Card>
          <CardHeader>
            <CardTitle>Try it now</CardTitle>
            <CardDescription>Open a page you would normally read closely: release notes, a product page, a policy, an apartment listing.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <p className="text-sm text-muted">
              Press the focal button in your browser&apos;s toolbar, then <strong className="text-ink">Read this page for me</strong>, or use Alt+Shift+F. focal adds a short note
              where one of your facts changes what the page means, and says so when nothing does. <strong className="text-ink">Original page</strong> puts everything back.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center justify-between">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
          Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={() => setStep((s) => s + 1)}>Next</Button>
        ) : (
          <Link href="/brief" className={buttonVariants()}>
            Done
          </Link>
        )}
      </div>
    </div>
  );
}
