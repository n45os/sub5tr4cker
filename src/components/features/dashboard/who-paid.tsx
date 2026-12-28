"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import type {
  BalanceItem,
  Balances,
  listTrustedClaims,
} from "@/lib/dashboard/balances";

export type WhoPaidData = Balances & {
  trustedClaims: ReturnType<typeof listTrustedClaims>;
  groupCount: number;
  trustMembers: boolean;
};

function money(amount: number, currency: string) {
  return `${amount.toFixed(2)} ${currency}`;
}

function itemKey(item: BalanceItem) {
  return `${item.periodId}:${item.memberId}`;
}

// "YouTube: Nov 2026, Dec 2026", one entry per group
function describe(items: BalanceItem[]) {
  const byGroup = new Map<string, string[]>();
  for (const item of items) {
    const labels = byGroup.get(item.groupName) ?? [];
    labels.push(item.periodLabel);
    byGroup.set(item.groupName, labels);
  }
  return [...byGroup].map(([name, labels]) => `${name}: ${labels.join(", ")}`);
}

export function WhoPaid({ data }: { data: WhoPaidData }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastPaid, setLastPaid] = useState<{
    name: string;
    items: BalanceItem[];
  } | null>(null);
  const locked = busy !== null || refreshing;

  async function send(url: string, method: string, body: unknown) {
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return true;
      const json = await res.json().catch(() => null);
      setError(json?.error?.message ?? "Could not save. Try again.");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusy(null);
      startRefresh(() => router.refresh());
    }
    return false;
  }

  async function settle(
    key: string,
    action: "paid" | "undo",
    name: string,
    items: BalanceItem[]
  ) {
    setBusy(key);
    const ok = await send("/api/dashboard/balances", "POST", {
      action,
      payments: items.map(({ groupId, periodId, memberId }) => ({
        groupId,
        periodId,
        memberId,
      })),
    });
    if (ok) setLastPaid(action === "paid" ? { name, items } : null);
  }

  return (
    <Card>
      <CardHeader className="px-6 pt-6">
        <CardTitle className="text-xl">Who paid</CardTitle>
        <CardDescription>
          {data.owing.length === 0
            ? "Everyone has paid."
            : `${data.owing.length} still to pay, ${data.settled.length} all paid.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 px-6 pb-6">
        <div aria-live="polite" className="empty:hidden">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {lastPaid ? (
            <p className="flex items-center gap-2 text-sm">
              {lastPaid.name} marked as paid.
              <Button
                size="sm"
                variant="outline"
                disabled={locked}
                onClick={() =>
                  settle("undo", "undo", lastPaid.name, lastPaid.items)
                }
              >
                Undo
              </Button>
            </p>
          ) : null}
        </div>

        {data.owing.length > 0 ? (
          <ul className="divide-y rounded-xl border">
            {data.owing.map((person) => (
              <li key={person.key} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {person.name}
                      <span className="font-mono tabular-nums">
                        {person.totals
                          .map((t) => money(t.amount, t.currency))
                          .join(" + ")}
                      </span>
                      {person.items.some((item) => item.saysPaid) ? (
                        <Badge variant="secondary">Says paid</Badge>
                      ) : null}
                    </p>
                    {describe(person.items).map((line) => (
                      <p key={line} className="text-sm text-muted-foreground">
                        {line}
                      </p>
                    ))}
                  </div>
                  <Button
                    disabled={locked}
                    aria-label={`Mark ${person.name} as paid`}
                    onClick={() =>
                      settle(person.key, "paid", person.name, person.items)
                    }
                  >
                    {busy === person.key ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Check />
                    )}
                    Paid
                  </Button>
                </div>
                {person.items.length > 1 ? (
                  <details className="group mt-2 [&_summary::-webkit-details-marker]:hidden">
                    <summary className="inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                      Paid only some of it
                      <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                    </summary>
                    <ul className="mt-2 flex flex-col gap-2">
                      {person.items.map((item) => (
                        <li
                          key={itemKey(item)}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <span>
                            {item.groupName}, {item.periodLabel},{" "}
                            {money(item.amount, item.currency)}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={locked}
                            aria-label={`Mark ${person.name} as paid for ${item.groupName}, ${item.periodLabel}`}
                            onClick={() =>
                              settle(itemKey(item), "paid", person.name, [item])
                            }
                          >
                            Paid
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {data.settled.length > 0 ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">All paid</span>
            {data.settled.map((person) => (
              <Badge key={person.key} variant="secondary">
                <Check className="size-3" />
                {person.name}
              </Badge>
            ))}
          </p>
        ) : null}

        {data.trustedClaims.length > 0 ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted-foreground">
              Marked paid by the members themselves, last 30 days
            </p>
            {data.trustedClaims.map((claim) => (
              <div
                key={itemKey(claim)}
                className="flex items-center justify-between gap-3"
              >
                <span>
                  {claim.name}, {claim.groupName}, {claim.periodLabel},{" "}
                  {money(claim.amount, claim.currency)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={locked}
                  onClick={() =>
                    settle(itemKey(claim), "undo", claim.name, [claim])
                  }
                >
                  Not paid
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        <label className="flex items-center justify-between gap-4 border-t pt-4 text-sm">
          <span>
            <span className="font-medium">Trust members</span>
            <span className="block text-muted-foreground">
              When someone presses &quot;I paid&quot;, it counts as paid and you
              get no message to confirm.
            </span>
          </span>
          <Switch
            checked={data.trustMembers}
            disabled={locked}
            aria-label="Trust members"
            onCheckedChange={(enabled) => {
              setBusy("trust");
              void send("/api/dashboard/trust-members", "PUT", { enabled });
            }}
          />
        </label>
      </CardContent>
    </Card>
  );
}
