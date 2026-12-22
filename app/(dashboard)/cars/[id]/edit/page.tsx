"use client";

import { use, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { BackNavButton } from "@/components/navigation/BackNavButton";
import { CarForm } from "@/components/cars/CarForm";
import { FleetLoadState } from "@/components/cars/shared";
import { carDisplayName, type Car } from "@/lib/car-types";
import { userFacingApiError } from "@/lib/user-facing-error";

export default function EditCarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [car, setCar] = useState<Car | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/cars/${id}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(userFacingApiError(json?.error, "Could not load the car"));
        setCar(json as Car);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!car) return <FleetLoadState title="Edit taxi" loading={!error} error={error} />;

  return (
    <div className="space-y-4">
      <BackNavButton href={`/cars/${id}`}>
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to report
      </BackNavButton>
      <h1 className="text-2xl font-bold">Edit {carDisplayName(car)}</h1>
      <CarForm car={car} />
    </div>
  );
}
