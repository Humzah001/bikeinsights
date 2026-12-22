export type CarStatus = "active" | "off_road" | "sold" | "retired";
export type CarFuelType = "petrol" | "diesel" | "hybrid" | "electric" | "other";
export type CarPaymentMethod = "cash" | "bank" | "card" | "other";
export type CarCostType = "investment" | "repair" | "maintenance" | "expense";

export interface Car {
  id: string;
  /** Short label used across the app, e.g. "Prius 07". */
  name: string;
  /** Taxi / private-hire licence plate number. */
  plate_number: string;
  /** Vehicle registration ("car number"). */
  registration_number: string;
  make: string;
  model: string;
  colour: string;
  fuel_type: CarFuelType;
  /** First registration year + month — drives the licensed-life end date. */
  reg_year: number;
  reg_month: number;
  /** Licensing authority max vehicle age (default 10 years). */
  max_age_years: number;
  purchase_date: string | null;
  purchase_price: number;
  /** Expected resale / scrap value when the car ages out. */
  residual_value: number;
  /** Rent assumed for projections when no driver is assigned. */
  default_weekly_rent: number;
  /** Manual weekly running-cost estimate; null = derive from history. */
  est_weekly_running_cost: number | null;
  /** Taxi plate renewal fee, paid every year on plate_expiry. 0 = not set. */
  yearly_plate_fee: number;
  plate_expiry: string | null;
  mot_expiry: string | null;
  insurance_expiry: string | null;
  mileage: number | null;
  status: CarStatus;
  notes: string;
  created_at: string;
}

export interface CarAssignment {
  id: string;
  car_id: string;
  driver_name: string;
  driver_phone: string;
  driver_email: string;
  licence_number: string;
  start_date: string;
  /** null = current driver. */
  end_date: string | null;
  weekly_rent: number;
  deposit: number;
  deposit_returned: boolean;
  notes: string;
  created_at: string;
}

export interface CarPayment {
  id: string;
  car_id: string;
  assignment_id: string | null;
  driver_name: string;
  amount: number;
  paid_on: string;
  /** First day of the rental week this is for; null = oldest unpaid week. */
  due_on: string | null;
  method: CarPaymentMethod;
  notes: string;
  created_at: string;
}

export interface CarCost {
  id: string;
  /** null = fleet-wide overhead. */
  car_id: string | null;
  type: CarCostType;
  category: string;
  description: string;
  amount: number;
  date: string;
  vendor: string;
  odometer: number | null;
  notes: string;
  created_at: string;
}

export interface CarFleetData {
  cars: Car[];
  assignments: CarAssignment[];
  payments: CarPayment[];
  costs: CarCost[];
}

export const CAR_STATUS_LABELS: Record<CarStatus, string> = {
  active: "In service",
  off_road: "Off road",
  sold: "Sold",
  retired: "Retired",
};

export const CAR_FUEL_LABELS: Record<CarFuelType, string> = {
  petrol: "Petrol",
  diesel: "Diesel",
  hybrid: "Hybrid",
  electric: "Electric",
  other: "Other",
};

export const CAR_PAYMENT_METHOD_LABELS: Record<CarPaymentMethod, string> = {
  cash: "Cash",
  bank: "Bank transfer",
  card: "Card",
  other: "Other",
};

export const CAR_COST_TYPE_LABELS: Record<CarCostType, string> = {
  investment: "Investment",
  repair: "Repair",
  maintenance: "Maintenance",
  expense: "Running expense",
};

/** Suggested categories per cost type (category is free text in the DB). */
export const CAR_COST_CATEGORIES: Record<CarCostType, { value: string; label: string }[]> = {
  investment: [
    { value: "vehicle_extra", label: "Vehicle purchase extras" },
    { value: "conversion", label: "Taxi conversion / livery" },
    { value: "licence_fee", label: "Plate / licence fee" },
    { value: "meter_equipment", label: "Meter / camera / equipment" },
    { value: "other", label: "Other" },
  ],
  repair: [
    { value: "mechanical", label: "Mechanical" },
    { value: "bodywork", label: "Bodywork" },
    { value: "electrical", label: "Electrical" },
    { value: "accident", label: "Accident damage" },
    { value: "tyres", label: "Tyres" },
    { value: "other", label: "Other" },
  ],
  maintenance: [
    { value: "service", label: "Service" },
    { value: "mot", label: "NCT / inspection" },
    { value: "tyres", label: "Tyres" },
    { value: "brakes", label: "Brakes" },
    { value: "battery", label: "Battery" },
    { value: "other", label: "Other" },
  ],
  expense: [
    { value: "insurance", label: "Insurance" },
    { value: "plate_renewal", label: "Taxi plate (yearly)" },
    { value: "road_tax", label: "Road tax" },
    { value: "finance", label: "Finance / loan" },
    { value: "fuel", label: "Fuel / charging" },
    { value: "cleaning", label: "Cleaning" },
    { value: "fines", label: "Fines / PCNs" },
    { value: "admin", label: "Admin / accountant" },
    { value: "other", label: "Other" },
  ],
};

export function carCostCategoryLabel(type: CarCostType, category: string): string {
  const hit = CAR_COST_CATEGORIES[type]?.find((c) => c.value === category);
  if (hit) return hit.label;
  return category ? category.replace(/_/g, " ") : "Other";
}

export function carDisplayName(car: Pick<Car, "name" | "make" | "model" | "registration_number">): string {
  return car.name.trim() || [car.make, car.model].filter(Boolean).join(" ") || car.registration_number || "Car";
}
