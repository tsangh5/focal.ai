import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { BriefEditor } from "@/components/brief/BriefEditor";
import { SiteHeader } from "@/components/site/SiteHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { requireViewer } from "@/lib/server/auth/pageGate";

export const metadata: Metadata = { title: "Your brief — focal" };

async function Gate() {
  await connection();
  await requireViewer("/brief");
  return <BriefEditor />;
}

export default function BriefPage() {
  return (
    <>
      <SiteHeader active="/brief" />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Your brief</h1>
          <p className="text-sm text-muted">
            Everything focal uses when you ask it to read a page. Your connected assistant keeps it up to date, and you can change any line.
          </p>
        </div>
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          <Gate />
        </Suspense>
      </main>
    </>
  );
}
