"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Car,
  CheckSquare,
  ClipboardList,
  FileText,
  Percent,
  Plus,
  PoundSterling,
  Receipt,
  Square,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { FieldGroup, Select, TextArea, TextInput } from "@/components/ui/Field";
import { addInvoice } from "@/lib/supabase/mutations";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { todayInGarageTimezone } from "@/lib/garage-date";
import { bookingInvoiceLines } from "@/lib/invoices/booking-invoice-lines";
import { JOB_TYPE_LABELS } from "@/lib/job-types";
import type { Booking, Customer, JobCard, Vehicle } from "@/lib/types";

const DEFAULT_VAT_RATE = 20;

interface DraftLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  jobId?: string;
}

let lineItemSeq = 0;
function newLineItem(jobId?: string, description = "", quantity = 1, unitPrice = 0): DraftLineItem {
  lineItemSeq += 1;
  return { id: `draft_${lineItemSeq}`, description, quantity, unitPrice, jobId };
}

const INVOICEABLE_STATUSES: JobCard["status"][] = ["completed", "vehicle_released"];

export function CreateInvoiceButton({
  customers,
  vehicles,
  jobs = [],
  bookings = [],
  mode = "invoice",
  defaultVatRate = DEFAULT_VAT_RATE,
}: {
  customers: Customer[];
  vehicles: Vehicle[];
  jobs?: JobCard[];
  bookings?: Booking[];
  mode?: "invoice" | "estimate";
  defaultVatRate?: number;
}) {
  const isEstimate = mode === "estimate";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [vatRate, setVatRate] = useState(defaultVatRate);
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([newLineItem()]);
  const [selectedJobIds, setSelectedJobIds] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invoiceDate, setInvoiceDate] = useState("");
  const [page, setPage] = useState<"details" | "items" | "review">("details");
  const [activeLineIndex, setActiveLineIndex] = useState(0);
  const [jobPage, setJobPage] = useState(0);

  const customerVehicles = useMemo(
    () => (customerId ? vehicles.filter((v) => v.customerId === customerId) : []),
    [customerId, vehicles]
  );

  const invoiceableJobs = useMemo(
    () =>
      customerId
        ? jobs.filter(
            (j) =>
              j.customerId === customerId &&
              INVOICEABLE_STATUSES.includes(j.status) &&
              !j.invoiceId
          )
        : [],
    [customerId, jobs]
  );

  const subtotal = lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const vat = subtotal * (vatRate / 100);
  const total = subtotal + vat;

  function updateLineItem(id: string, patch: Partial<DraftLineItem>) {
    setLineItems((items) => items.map((li) => (li.id === id ? { ...li, ...patch } : li)));
  }

  function addLineItem() {
    setLineItems((items) => {
      setActiveLineIndex(items.length);
      return [...items, newLineItem()];
    });
  }

  function removeLineItem(id: string) {
    setLineItems((items) => (items.length > 1 ? items.filter((li) => li.id !== id) : items));
    setActiveLineIndex((index) => Math.max(0, index - 1));
  }

  function toggleJob(job: JobCard) {
    setSelectedJobIds((ids) => {
      const next = new Set(ids);
      if (next.has(job.id)) {
        next.delete(job.id);
        setLineItems((items) => {
          const remaining = items.filter((li) => li.jobId !== job.id);
          return remaining.length > 0 ? remaining : [newLineItem()];
        });
      } else {
        next.add(job.id);
        const booking = bookings.find((item) => item.id === job.bookingId);
        const jobLines: DraftLineItem[] = bookingInvoiceLines({
          jobTypeLabel: booking ? JOB_TYPE_LABELS[booking.jobType] : "Job",
          bookingPrice: booking?.estPrice ?? 0,
          labourLines: job.labourLines,
          partLines: job.partLines,
        }).map((line) => newLineItem(job.id, line.description, line.quantity, line.unitPrice));
        setLineItems((items) => {
          const withoutBlank = items.filter((li) => li.description.trim() || li.jobId);
          return [...withoutBlank, ...(jobLines.length > 0 ? jobLines : [newLineItem(job.id)])];
        });
      }
      return next;
    });
  }

  function reset() {
    setCustomerId("");
    setVatRate(defaultVatRate);
    setLineItems([newLineItem()]);
    setSelectedJobIds(new Set());
    setPage("details");
    setActiveLineIndex(0);
    setJobPage(0);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (page === "details") {
      setPage("items");
      return;
    }
    const invalidLineIndex = lineItems.findIndex((line) => !line.description.trim() || !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.unitPrice) || line.unitPrice < 0);
    if (invalidLineIndex >= 0) {
      setActiveLineIndex(invalidLineIndex);
      setPage("items");
      setError("Add a description, positive quantity and valid price for each item.");
      return;
    }
    if (page === "items") {
      setPage("review");
      return;
    }
    setSubmitting(true);

    const formData = new FormData(e.currentTarget);
    const result = await addInvoice({
      customerId,
      vehicleId: String(formData.get("vehicle") ?? ""),
      invoiceDate: String(formData.get("invoiceDate") ?? ""),
      dueDate: String(formData.get("dueDate") ?? ""),
      vatRate,
      status: isEstimate ? "estimate" : "draft",
      notes: String(formData.get("notes") ?? ""),
      lineItems: lineItems.map(({ description, quantity, unitPrice }) => ({
        description,
        quantity,
        unitPrice,
      })),
      jobIds: isEstimate ? undefined : [...selectedJobIds],
    });

    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    setOpen(false);
    reset();
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setInvoiceDate(todayInGarageTimezone()); setOpen(true); }}
        className={
          isEstimate
            ? "flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 sm:gap-2 sm:px-3.5 sm:py-2 sm:text-sm"
            : "flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-accent-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 sm:gap-2 sm:px-3.5 sm:py-2 sm:text-sm"
        }
      >
        <Plus size={15} /> {isEstimate ? "New estimate" : "New invoice"}
      </button>

      <Modal
        open={open}
        onClose={() => { setOpen(false); reset(); }}
        title={isEstimate ? "Create Estimate" : "Create Invoice"}
        subtitle={page === "details" ? "Customer and dates" : page === "items" ? "Add invoice items" : "Review totals and notes"}
        icon={isEstimate ? ClipboardList : Receipt}
        maxWidth="max-w-2xl"
      >
        <form className="invoice-form space-y-5" data-invoice-page={page} onSubmit={handleSubmit}>
          <div className="invoice-details grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldGroup label="Customer" htmlFor="customer" required>
              <Select
                id="customer"
                name="customer"
                icon={User}
                required
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setSelectedJobIds(new Set());
                  setLineItems([newLineItem()]);
                  setActiveLineIndex(0);
                  setJobPage(0);
                }}
              >
                <option value="" disabled>
                  Select a customer
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FieldGroup>

            <FieldGroup label="Vehicle" htmlFor="vehicle" required>
              <Select
                id="vehicle"
                name="vehicle"
                icon={Car}
                required
                disabled={!customerId}
                defaultValue=""
              >
                <option value="" disabled>
                  {customerId ? "Select a vehicle" : "Select a customer first"}
                </option>
                {customerVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration} · {v.make ?? ""} {v.model ?? ""}
                  </option>
                ))}
              </Select>
            </FieldGroup>
          </div>

          <div className="invoice-details grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldGroup label="Invoice Date" htmlFor="invoiceDate" required>
              <TextInput id="invoiceDate" name="invoiceDate" type="date" icon={Calendar} value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} required />
            </FieldGroup>

            <FieldGroup label="Due Date" htmlFor="dueDate" required>
              <TextInput id="dueDate" name="dueDate" type="date" icon={Calendar} required />
            </FieldGroup>
          </div>

          {!isEstimate && customerId && invoiceableJobs.length > 0 ? (
            <div className="invoice-details">
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Completed jobs to invoice
              </label>
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                {invoiceableJobs.slice(jobPage * 3, jobPage * 3 + 3).map((job) => {
                  const selected = selectedJobIds.has(job.id);
                  return (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => toggleJob(job)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                        selected ? "bg-accent-50 text-accent-900" : "hover:bg-white"
                      )}
                    >
                      {selected ? (
                        <CheckSquare size={16} className="shrink-0 text-accent-600" />
                      ) : (
                        <Square size={16} className="shrink-0 text-slate-400" />
                      )}
                      <Wrench size={14} className="shrink-0 text-slate-400" />
                      <span className="flex-1 truncate">
                        {job.jobNumber ?? job.description ?? "Job"}
                      </span>
                      <span className="shrink-0 text-xs text-slate-400">
                        {job.completedAt ? formatDate(job.completedAt) : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
              {invoiceableJobs.length > 3 ? (
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <button type="button" disabled={jobPage === 0} onClick={() => setJobPage((current) => current - 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Previous jobs</button>
                  <span>{jobPage + 1} / {Math.ceil(invoiceableJobs.length / 3)}</span>
                  <button type="button" disabled={(jobPage + 1) * 3 >= invoiceableJobs.length} onClick={() => setJobPage((current) => current + 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Next jobs</button>
                </div>
              ) : null}
            </div>
          ) : null}

          {page === "items" ? <div className="invoice-items">
            <div className="mb-2.5 flex items-center justify-between">
              <label className="text-sm font-medium text-slate-700">Line Items</label>
              <button
                type="button"
                onClick={addLineItem}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent-600 transition-colors hover:bg-accent-50"
              >
                <Plus size={14} /> Add item
              </button>
            </div>
            <div className="space-y-2.5">
              {lineItems.slice(activeLineIndex, activeLineIndex + 1).map((li) => (
                <div
                  key={li.id}
                  className="grid grid-cols-2 items-end gap-3 rounded-xl sm:grid-cols-12 border border-slate-200 bg-slate-50/60 p-2.5"
                >
                  <div className="col-span-2 sm:col-span-6">
                    <TextInput
                      aria-label="Description"
                      placeholder="Description"
                      value={li.description}
                      onChange={(e) => updateLineItem(li.id, { description: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <TextInput
                      aria-label="Quantity"
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={li.quantity}
                      onChange={(e) =>
                        updateLineItem(li.id, { quantity: Number(e.target.value) || 1 })
                      }
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-3">
                    <TextInput
                      aria-label="Unit price"
                      type="number"
                      icon={PoundSterling}
                      min="0"
                      step="0.01"
                      placeholder="Unit price"
                      value={li.unitPrice}
                      onChange={(e) =>
                        updateLineItem(li.id, { unitPrice: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLineItem(li.id)}
                      disabled={lineItems.length === 1}
                      className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {lineItems.length > 1 ? (
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <button type="button" disabled={activeLineIndex === 0} onClick={() => setActiveLineIndex((index) => index - 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Previous item</button>
                <span>Item {activeLineIndex + 1} of {lineItems.length}</span>
                <button type="button" disabled={activeLineIndex >= lineItems.length - 1} onClick={() => setActiveLineIndex((index) => index + 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Next item</button>
              </div>
            ) : null}
          </div> : null}

          <div className="invoice-review grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldGroup label="VAT Rate (%)" htmlFor="vatRate">
              <TextInput
                id="vatRate"
                name="vatRate"
                type="number"
                icon={Percent}
                min="0"
                max="100"
                step="1"
                value={vatRate}
                onChange={(e) => setVatRate(Number(e.target.value) || 0)}
              />
            </FieldGroup>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span>{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>VAT</span>
                <span>{formatCurrency(vat)}</span>
              </div>
              <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
                <span>Total</span>
                <span>{formatCurrency(total)}</span>
              </div>
            </div>
          </div>

          <FieldGroup label="Notes" htmlFor="notes" className="invoice-review">
            <div className="relative">
              <FileText size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <TextArea
                id="notes"
                name="notes"
                rows={3}
                className="pl-9"
                placeholder="Payment terms, thank you note, etc."
              />
            </div>
          </FieldGroup>

          {error ? (
            <p className="invoice-error rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <div className="wizard-footer fixed inset-x-0 bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-20px_rgba(15,23,42,.35)] backdrop-blur-sm [&>button]:min-h-11 [&>button]:flex-1 sm:sticky sm:inset-x-auto sm:-mx-6 sm:-mb-6 sm:py-4 sm:[&>button]:flex-none">
            <button
              type="button"
              onClick={() => { if (page === "review") setPage("items"); else if (page === "items") setPage("details"); else { setOpen(false); reset(); } }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              {page === "details" ? "Cancel" : "Back"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 disabled:opacity-60"
            >
              {submitting
                ? "Creating..."
                : page !== "review"
                  ? "Next"
                : isEstimate
                  ? "Create Estimate"
                  : "Create Invoice"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
