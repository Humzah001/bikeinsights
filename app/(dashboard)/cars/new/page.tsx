"use client";

import { ArrowLeft } from "lucide-react";
import { BackNavButton } from "@/components/navigation/BackNavButton";
import { CarForm } from "@/components/cars/CarForm";

export default function NewCarPage() {
  return (
    <div className="space-y-4">
      <BackNavButton href="/cars/fleet">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to taxis
      </BackNavButton>
      <h1 className="text-2xl font-bold">Add taxi</h1>
      <CarForm />
    </div>
  );
}
