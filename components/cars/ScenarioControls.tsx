"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DEFAULT_SCENARIO, type ProjectionScenario } from "@/lib/car-calc";

function Slider({
  id,
  label,
  hint,
  value,
  min,
  max,
  step,
  suffix,
  signed,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  signed?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-sm font-semibold tabular-nums">
          {signed && value > 0 ? "+" : ""}
          {value}
          {suffix}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export function ScenarioControls({
  value,
  onChange,
}: {
  value: ProjectionScenario;
  onChange: (v: ProjectionScenario) => void;
}) {
  const isDefault =
    value.occupancyPct === DEFAULT_SCENARIO.occupancyPct &&
    value.rentChangePct === DEFAULT_SCENARIO.rentChangePct &&
    value.costInflationPct === DEFAULT_SCENARIO.costInflationPct;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Slider
          id="sc-occ"
          label="Occupancy"
          hint="Share of weeks a driver is paying (gaps, off-road time)."
          value={value.occupancyPct}
          min={40}
          max={100}
          step={5}
          suffix="%"
          onChange={(v) => onChange({ ...value, occupancyPct: v })}
        />
        <Slider
          id="sc-rent"
          label="Rent change"
          hint="Raise or cut today's weekly rents."
          value={value.rentChangePct}
          min={-30}
          max={30}
          step={1}
          suffix="%"
          signed
          onChange={(v) => onChange({ ...value, rentChangePct: v })}
        />
        <Slider
          id="sc-infl"
          label="Cost growth / year"
          hint="Older cars cost more to keep on the road."
          value={value.costInflationPct}
          min={0}
          max={20}
          step={1}
          suffix="%"
          onChange={(v) => onChange({ ...value, costInflationPct: v })}
        />
      </div>
      {!isDefault ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(DEFAULT_SCENARIO)}>
          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset assumptions
        </Button>
      ) : null}
    </div>
  );
}
