"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Car,
  FileText,
  Flag,
  Pencil,
  Percent,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { FieldGroup, Select, TextArea, TextInput } from "@/components/ui/Field";
import { appendJobPartLines, updateInvoice } from "@/lib/supabase/mutations";
import { formatCurrency } from "@/lib/format";
import type { Customer, Invoice, InvoiceStatus, Vehicle } from "@/lib/types";

interface DraftLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

let lineItemSeq = 0;
function newLineItem(): DraftLineItem {
  lineItemSeq += 1;
  return { id: `draft_${lineItemSeq}`, description: "", quantity: 1, unitPrice: 0 };
}

const STATUS_OPTIONS: InvoiceStatus[] = ["estimate", "draft", "sent", "paid", "overdue"];

export function EditInvoiceButton({
  invoice,
  customers,
  vehicles,
}: {
  invoice: Invoice;
  customers: Customer[];
  vehicles: Vehicle[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState(invoice.customerId);
  const [vatRate, setVatRate] = useState(invoice.vatRate);
  const [status, setStatus] = useState<InvoiceStatus>(invoice.status);
  const [lineItems, setLineItems] = useState<DraftLineItem[]>(() =>
    invoice.lineItems.length > 0
      ? invoice.lineItems.map((li) => ({
          id: li.id,
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
        }))
      : [newLineItem()]
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customerVehicles = useMemo(
    () => (customerId ? vehicles.filter((v) => v.customerId === customerId) : []),
    [customerId, vehicles]
  );

  const subtotal = lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  const vat = subtotal * (vatRate / 100);
  const total = subtotal + vat;

  function updateLineItem(id: string, patch: Partial<DraftLineItem>) {
    setLineItems((items) => items.map((li) => (li.id === id ? { ...li, ...patch } : li)));
  }

  function addLineItem() {
    setLineItems((items) => [...items, newLineItem()]);
  }

  function removeLineItem(id: string) {
    setLineItems((items) => (items.length > 1 ? items.filter((li) => li.id !== id) : items));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    // Lines added via "Add item" this session carry a client-only
    // draft_ id — anything else came from the invoice's existing record.
    // Captured before the save so a single linked job can be offered just
    // the new ones, not a duplicate of the whole invoice.
    const newLines = lineItems.filter((li) => li.id.startsWith("draft_") && li.description.trim());

    const formData = new FormData(e.currentTarget);
    const result = await updateInvoice(invoice.id, {
      customerId,
      vehicleId: String(formData.get("vehicle") ?? ""),
      invoiceDate: String(formData.get("invoiceDate") ?? ""),
      dueDate: String(formData.get("dueDate") ?? ""),
      vatRate,
      status,
      notes: String(formData.get("notes") ?? ""),
      lineItems: lineItems.map(({ description, quantity, unitPrice }) => ({
        description,
        quantity,
        unitPrice,
      })),
    });

    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    if (invoice.jobIds.length === 1 && newLines.length > 0) {
      if (
        window.confirm(
          `Add ${newLines.length} new item${newLines.length === 1 ? "" : "s"} to this invoice's linked job too?`
        )
      ) {
        await appendJobPartLines(
          invoice.jobIds[0],
          newLines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice }))
        );
      }
    }

    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
      >
        <Pencil size={15} /> Edit invoice
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit Invoice"
        subtitle={`Update details for ${invoice.number}`}
        icon={Pencil}
        maxWidth="max-w-2xl"
      >
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldGroup label="Customer" htmlFor="customer" required>
              <Select
                id="customer"
                name="customer"
                icon={User}
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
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
                defaultValue={invoice.vehicleId ?? ""}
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldGroup label="Invoice Date" htmlFor="invoiceDate" required>
              <TextInput
                id="invoiceDate"
                name="invoiceDate"
                type="date"
                icon={Calendar}
                required
                defaultValue={invoice.date}
              />
            </FieldGroup>

            <FieldGroup label="Due Date" htmlFor="dueDate" required>
              <TextInput
                id="dueDate"
                name="dueDate"
                type="date"
                icon={Calendar}
                required
                defaultValue={invoice.dueDate}
              />
            </FieldGroup>
          </div>

          <FieldGroup label="Status" htmlFor="status" required>
            <Select
              id="status"
              name="status"
              icon={Flag}
              required
              value={status}
              onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
              className="capitalize"
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s} className="capitalize">
                  {s}
                </option>
              ))}
            </Select>
          </FieldGroup>

          <div>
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
              {lineItems.map((li) => (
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
                        updateLineItem(li.id, { quantity: Number(e.target.value) || 0.01 })
                      }
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-3">
                    <TextInput
                      aria-label="Unit price"
                      type="number"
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
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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

          <FieldGroup label="Notes" htmlFor="notes">
            <div className="relative">
              <FileText size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <TextArea
                id="notes"
                name="notes"
                rows={3}
                className="pl-9"
                placeholder="Payment terms, thank you note, etc."
                defaultValue={invoice.notes ?? ""}
              />
            </div>
          </FieldGroup>

          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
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
