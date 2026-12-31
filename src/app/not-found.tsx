import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <div className="bg-muted flex size-14 items-center justify-center rounded-2xl">
        <SearchX aria-hidden="true" className="text-muted-foreground size-7" />
      </div>
      <h1 className="text-xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="text-muted-foreground max-w-md text-sm leading-6">
        The link may be out of date.
      </p>
      <Button asChild className="max-sm:h-11">
        <Link href="/dashboard">Back to the overview</Link>
      </Button>
    </main>
  );
}
