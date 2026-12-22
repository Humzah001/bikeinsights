import { profitBreakdown, type CarProjection } from "@/lib/car-calc";
import type { Car, CarCost } from "@/lib/car-types";
import { SignedMoney, money } from "./shared";

/** Every amount added to and taken off lifetime net profit, line by line. */
export function ProfitBreakdown({
  projections,
  cars,
  costs,
  sym,
}: {
  projections: CarProjection[];
  cars: Car[];
  costs: CarCost[];
  sym: string;
}) {
  const b = profitBreakdown(projections, cars, costs);
  const section = (title: string, lines: typeof b.added, sign: string) => (
    <div>
      <p className="mb-1.5 text-sm font-medium">{title}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm marker:text-muted-foreground">
        {lines.map((l) => (
          <li key={l.label}>
            <span className="flex justify-between gap-3">
              <span>
                {l.label}
                {l.note ? <span className="text-muted-foreground"> ({l.note})</span> : null}
              </span>
              <span className="shrink-0 tabular-nums">
                {sign}
                {money(l.amount, sym)}
              </span>
            </span>
          </li>
        ))}
        {lines.length === 0 ? <li className="text-muted-foreground">Nothing recorded yet</li> : null}
      </ul>
    </div>
  );
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <p className="font-medium">How lifetime net profit is worked out</p>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-3">
        {section("Money in", b.added, "+")}
        {section("Investment taken off", b.investment, "−")}
        {section("Costs taken off", b.costs, "−")}
      </div>
      <div className="flex justify-between border-t pt-3 font-semibold">
        <span>Lifetime net profit</span>
        <SignedMoney value={b.net} sym={sym} />
      </div>
      <p className="text-xs text-muted-foreground">
        Not included: whole-fleet overheads, unpaid rent drivers owe, and deposits.
      </p>
    </div>
  );
}
