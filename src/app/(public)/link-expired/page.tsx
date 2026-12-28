import Link from "next/link";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

export const metadata = {
  title: "Link expired",
};

export default function LinkExpiredPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b px-4 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <Link
            href="/"
            className="font-display text-lg font-semibold tracking-tight text-foreground"
          >
            sub5tr4cker
          </Link>
          <Link
            href="/login"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Sign in
          </Link>
        </div>
      </div>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          This link has expired
        </h1>
        <p className="text-sm text-muted-foreground">
          Payment links only work for a limited time. Open the latest reminder
          you received by email or Telegram and use the link in that message.
        </p>
        <Link
          href="/login"
          className={cn(buttonVariants({ variant: "outline" }), "mx-auto")}
        >
          Sign in instead
        </Link>
      </main>
    </div>
  );
}
