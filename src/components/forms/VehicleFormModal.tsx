"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Car, Pencil, Plus } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { FieldGroup, FieldSection, TextInput } from "@/components/ui/Field";
import { addVehicle, updateVehicle, type VehicleInput } from "@/lib/supabase/mutations";
import type { Vehicle } from "@/lib/types";

export interface DvlaVehicleSummary {
  make?: string;
  colour?: string;
  fuelType?: string;
  yearOfManufacture?: number;
  monthOfFirstRegistration?: string;
  engineCapacity?: number;
  co2Emissions?: number;
  taxStatus?: string;
  taxDueDate?: string;
  motStatus?: string;
  dateOfLastV5CIssued?: string;
  typeApproval?: string;
  wheelplan?: string;
  euroStatus?: string;
  markedForExport?: boolean;
}

export function emptyDraft(registration = ""): VehicleInput {
  return {
    registration,
    make: "",
    model: "",
    year: undefined,
    colour: "",
    mileage: undefined,
    motDue: "",
    lastServiceDate: "",
  };
}

function draftFromVehicle(v: Vehicle): VehicleInput {
  return {
    registration: v.registration,
    make: v.make ?? "",
    model: v.model ?? "",
    year: v.year ?? undefined,
    colour: v.colour ?? "",
    mileage: v.mileage ?? undefined,
    motDue: v.motDue ?? "",
    lastServiceDate: v.lastServiceDate ?? "",
    vin: v.vin,
    fuelType: v.fuelType,
    engineCapacityCc: v.engineCapacityCc,
    co2Emissions: v.co2Emissions,
    taxStatus: v.taxStatus,
    taxDueDate: v.taxDueDate,
    motStatus: v.motStatus,
    monthOfFirstRegistration: v.monthOfFirstRegistration,
    dateOfLastV5cIssued: v.dateOfLastV5cIssued,
    typeApproval: v.typeApproval,
    wheelplan: v.wheelplan,
    euroStatus: v.euroStatus,
    markedForExport: v.markedForExport,
    dvlaLastCheckedAt: v.dvlaLastCheckedAt,
  };
}

export function applyDvlaResult(draft: VehicleInput, dvla: DvlaVehicleSummary): VehicleInput {
  return {
    ...draft,
    make: dvla.make || draft.make,
    colour: dvla.colour || draft.colour,
    year: dvla.yearOfManufacture ?? draft.year,
    fuelType: dvla.fuelType ?? draft.fuelType,
    engineCapacityCc: dvla.engineCapacity ?? draft.engineCapacityCc,
    co2Emissions: dvla.co2Emissions ?? draft.co2Emissions,
    taxStatus: dvla.taxStatus ?? draft.taxStatus,
    taxDueDate: dvla.taxDueDate ?? draft.taxDueDate,
    motStatus: dvla.motStatus ?? draft.motStatus,
    monthOfFirstRegistration: dvla.monthOfFirstRegistration ?? draft.monthOfFirstRegistration,
    dateOfLastV5cIssued: dvla.dateOfLastV5CIssued ?? draft.dateOfLastV5cIssued,
    typeApproval: dvla.typeApproval ?? draft.typeApproval,
    wheelplan: dvla.wheelplan ?? draft.wheelplan,
    euroStatus: dvla.euroStatus ?? draft.euroStatus,
    markedForExport: dvla.markedForExport ?? draft.markedForExport,
    dvlaLastCheckedAt: new Date().toISOString(),
  };
}

export function VehicleFields({
  draft,
  setDraft,
}: {
  draft: VehicleInput;
  setDraft: (next: VehicleInput) => void;
}) {
  return (
    <FieldSection title="Vehicle details">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FieldGroup label="Make" htmlFor="make">
          <TextInput
            id="make"
            value={draft.make ?? ""}
            onChange={(e) => setDraft({ ...draft, make: e.target.value })}
          />
        </FieldGroup>
        <FieldGroup label="Model" htmlFor="model">
          <TextInput
            id="model"
            value={draft.model ?? ""}
            onChange={(e) => setDraft({ ...draft, model: e.target.value })}
          />
        </FieldGroup>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FieldGroup label="Colour" htmlFor="colour">
          <TextInput
            id="colour"
            value={draft.colour ?? ""}
            onChange={(e) => setDraft({ ...draft, colour: e.target.value })}
          />
        </FieldGroup>
        <FieldGroup label="Year" htmlFor="year">
          <TextInput
            id="year"
            type="number"
            min={1886}
            max={new Date().getFullYear() + 1}
            step={1}
            value={draft.year ?? ""}
            onChange={(e) =>
              setDraft({ ...draft, year: e.target.value ? Number(e.target.value) : undefined })
            }
          />
        </FieldGroup>
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
        <FieldGroup label="Mileage" htmlFor="mileage">
          <TextInput
            id="mileage"
            type="number"
            min={0}
            step={1}
            value={draft.mileage ?? ""}
            onChange={(e) =>
              setDraft({
                ...draft,
                mileage: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          />
        </FieldGroup>
        <FieldGroup label="MOT due" htmlFor="motDue">
          <TextInput
            id="motDue"
            type="date"
            value={draft.motDue ?? ""}
            onChange={(e) => setDraft({ ...draft, motDue: e.target.value })}
          />
        </FieldGroup>
      </div>
      {draft.fuelType || draft.taxStatus || draft.motStatus ? (
        <div className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <p className="font-medium">DVLA data on file</p>
          <p>
            {[draft.fuelType, draft.taxStatus && `Tax: ${draft.taxStatus}`, draft.motStatus && `MOT: ${draft.motStatus}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      ) : null}
    </FieldSection>
  );
}

export function AddVehicleButton({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<VehicleInput>(emptyDraft());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await addVehicle(customerId, {
      ...draft,
      registration: String(formData.get("registration") ?? draft.registration),
      make: String(formData.get("make") ?? draft.make ?? ""),
      model: String(formData.get("model") ?? draft.model ?? ""),
      colour: String(formData.get("colour") ?? draft.colour ?? ""),
    });

    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    setOpen(false);
    setDraft(emptyDraft());
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
      >
        <Plus size={13} /> Add vehicle
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add Vehicle"
        subtitle="Enter the vehicle details"
        icon={Car}
        maxWidth="max-w-lg"
      >
        <form className="space-y-6" onSubmit={handleSubmit}>
          <FieldSection title="Registration">
            <FieldGroup label="Registration number" htmlFor="registration" required>
              <TextInput
                id="registration"
                name="registration"
                required
                className="uppercase"
                value={draft.registration}
                onChange={(e) => setDraft({ ...draft, registration: e.target.value })}
                placeholder="LM19 XYZ"
              />
            </FieldGroup>
          </FieldSection>

          <VehicleFields draft={draft} setDraft={setDraft} />

          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
          ) : null}

          <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-20px_rgba(15,23,42,.35)] backdrop-blur-sm [&>button]:min-h-11 [&>button]:flex-1 sm:sticky sm:inset-x-auto sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4 sm:[&>button]:flex-none">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 disabled:opacity-60"
            >
              {submitting ? "Adding..." : "Add Vehicle"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function EditVehicleButton({ vehicle }: { vehicle: Vehicle }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<VehicleInput>(() => draftFromVehicle(vehicle));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await updateVehicle(vehicle.id, {
      ...draft,
      registration: String(formData.get("registration") ?? draft.registration),
      make: String(formData.get("make") ?? draft.make ?? ""),
      model: String(formData.get("model") ?? draft.model ?? ""),
      colour: String(formData.get("colour") ?? draft.colour ?? ""),
    });

    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
      >
        <Pencil size={12} /> Edit
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit Vehicle"
        subtitle="Update this vehicle's record"
        icon={Car}
        maxWidth="max-w-lg"
      >
        <form className="space-y-6" onSubmit={handleSubmit}>
          <FieldSection title="Registration">
            <FieldGroup label="Registration number" htmlFor="registration" required>
              <TextInput
                id="registration"
                name="registration"
                required
                className="uppercase"
                value={draft.registration}
                onChange={(e) => setDraft({ ...draft, registration: e.target.value })}
                placeholder="LM19 XYZ"
              />
            </FieldGroup>
          </FieldSection>

          <VehicleFields draft={draft} setDraft={setDraft} />

          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
          ) : null}

          <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-20px_rgba(15,23,42,.35)] backdrop-blur-sm [&>button]:min-h-11 [&>button]:flex-1 sm:sticky sm:inset-x-auto sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4 sm:[&>button]:flex-none">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
