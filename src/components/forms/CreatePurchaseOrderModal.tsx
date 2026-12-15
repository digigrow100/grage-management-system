"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, ClipboardList, PackagePlus, Plus, Trash2, Truck, Warehouse as WarehouseIcon } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { FieldGroup, Select, TextArea, TextInput } from "@/components/ui/Field";
import { createPurchaseOrder, type PurchaseOrderLineInput } from "@/lib/supabase/mutations";
import { formatCurrency } from "@/lib/format";
import type { Part, Supplier, Warehouse } from "@/lib/types";

interface DraftLine extends PurchaseOrderLineInput {
  id: string;
}

let lineSeq = 0;
function newLine(): DraftLine {
  lineSeq += 1;
  return { id: `draft_${lineSeq}`, partId: null, description: "", quantityOrdered: 1, unitCost: 0 };
}

export function CreatePurchaseOrderButton({
  suppliers,
  warehouses,
  parts,
}: {
  suppliers: Supplier[];
  warehouses: Warehouse[];
  parts: Part[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderDate, setOrderDate] = useState("");
  const [page, setPage] = useState<"details" | "items" | "review">("details");
  const [activeLineIndex, setActiveLineIndex] = useState(0);

  const total = lines.reduce((sum, l) => sum + l.quantityOrdered * l.unitCost, 0);

  function updateLine(id: string, patch: Partial<DraftLine>) {
    setLines((items) => items.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setActiveLineIndex(lines.length);
    setLines((items) => [...items, newLine()]);
  }

  function removeLine(id: string) {
    setLines((items) => (items.length > 1 ? items.filter((l) => l.id !== id) : items));
    setActiveLineIndex((index) => Math.max(0, Math.min(index, lines.length - 2)));
  }

  function selectPart(id: string, partId: string) {
    const part = parts.find((p) => p.id === partId);
    updateLine(id, {
      partId: partId || null,
      description: part ? part.name : "",
      unitCost: part ? part.costPrice : 0,
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const formData = new FormData(e.currentTarget);
    if (page === "details") {
      const expectedDate = String(formData.get("expectedDate") ?? "");
      if (orderDate && expectedDate && expectedDate < orderDate) { setError("Expected date must be on or after the order date."); return; }
      setPage("items");
      return;
    }
    if (lines.some((line) => !line.description.trim() || !Number.isInteger(line.quantityOrdered) || line.quantityOrdered < 1 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
      setPage("items");
      setError("Enter a description, valid quantity and cost for each item.");
      return;
    }
    if (page === "items") { setPage("review"); return; }
    setSubmitting(true);
    const result = await createPurchaseOrder({
      supplierId: String(formData.get("supplierId") ?? "") || null,
      warehouseId: String(formData.get("warehouseId") ?? "") || null,
      orderDate: String(formData.get("orderDate") ?? "") || undefined,
      expectedDate: String(formData.get("expectedDate") ?? "") || undefined,
      notes: String(formData.get("notes") ?? ""),
      lines: lines.map(({ partId, description, quantityOrdered, unitCost }) => ({
        partId,
        description,
        quantityOrdered,
        unitCost,
      })),
    });

    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    setOpen(false);
    setLines([newLine()]);
    setPage("details");
    setActiveLineIndex(0);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-lg bg-accent-600 px-3 py-2 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700"
      >
        <Plus size={15} /> New purchase order
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New Purchase Order"
        subtitle="Order stock from a supplier"
        icon={PackagePlus}
        maxWidth="max-w-2xl"
      >
        <form className="space-y-5" onSubmit={handleSubmit} noValidate>
          <div className={page === "details" ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : "hidden"}>
            <FieldGroup label="Supplier" htmlFor="supplierId">
              <Select id="supplierId" name="supplierId" icon={Truck} defaultValue="">
                <option value="">No supplier selected</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </FieldGroup>
            <FieldGroup label="Deliver to" htmlFor="warehouseId">
              <Select id="warehouseId" name="warehouseId" icon={WarehouseIcon} defaultValue={warehouses.find((w) => w.isDefault)?.id ?? ""}>
                <option value="">No warehouse selected</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </FieldGroup>
          </div>

          <div className={page === "details" ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : "hidden"}>
            <FieldGroup label="Order Date" htmlFor="orderDate">
              <TextInput id="orderDate" name="orderDate" type="date" icon={Calendar} value={orderDate} onChange={(event) => setOrderDate(event.target.value)} />
            </FieldGroup>
            <FieldGroup label="Expected Date" htmlFor="expectedDate">
              <TextInput id="expectedDate" name="expectedDate" type="date" icon={Calendar} min={orderDate || undefined} />
            </FieldGroup>
          </div>

          <div className={page === "items" ? "space-y-3" : "hidden"}>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Lines</p>
            {lines.slice(activeLineIndex, activeLineIndex + 1).map((line) => (
              <div key={line.id} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 p-3 sm:grid-cols-[1fr_2fr_80px_100px_auto] [&>select]:col-span-2 [&>input:nth-of-type(1)]:col-span-2 sm:[&>select]:col-span-1 sm:[&>input:nth-of-type(1)]:col-span-1">
                <Select
                  aria-label="Part"
                  value={line.partId ?? ""}
                  onChange={(e) => selectPart(line.id, e.target.value)}
                >
                  <option value="">Free text line</option>
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </Select>
                <TextInput
                  aria-label="Description"
                  value={line.description}
                  onChange={(e) => updateLine(line.id, { description: e.target.value })}
                  placeholder="Description"
                  required
                />
                <TextInput
                  aria-label="Quantity"
                  type="number"
                  min="1"
                  step="1"
                  value={line.quantityOrdered}
                  onChange={(e) => updateLine(line.id, { quantityOrdered: Number(e.target.value) })}
                />
                <TextInput
                  aria-label="Unit cost"
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.unitCost}
                  onChange={(e) => updateLine(line.id, { unitCost: Number(e.target.value) })}
                />
                <button
                  type="button"
                  onClick={() => removeLine(line.id)}
                  className="flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Remove line"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {lines.length > 1 ? (
              <div className="flex items-center justify-between text-xs text-slate-500">
                <button type="button" disabled={activeLineIndex === 0} onClick={() => setActiveLineIndex((index) => index - 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Previous item</button>
                <span>Item {activeLineIndex + 1} of {lines.length}</span>
                <button type="button" disabled={activeLineIndex >= lines.length - 1} onClick={() => setActiveLineIndex((index) => index + 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Next item</button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={addLine}
              className="flex items-center gap-1.5 text-sm font-medium text-accent-600 hover:text-accent-700"
            >
              <Plus size={14} /> Add line
            </button>
          </div>

          <div className={page === "review" ? "flex justify-end text-sm text-slate-600" : "hidden"}>
            Total: <span className="ml-1 font-semibold text-slate-900">{formatCurrency(total)}</span>
          </div>

          <FieldGroup label="Notes" htmlFor="notes" className={page === "review" ? "" : "hidden"}>
            <div className="relative">
              <ClipboardList size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <TextArea id="notes" name="notes" rows={2} className="pl-9" />
            </div>
          </FieldGroup>

          {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

          <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-20px_rgba(15,23,42,.35)] backdrop-blur-sm [&>button]:min-h-11 [&>button]:flex-1 sm:sticky sm:inset-x-auto sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4 sm:[&>button]:flex-none">
            <button
              type="button"
              onClick={() => { if (page === "review") setPage("items"); else if (page === "items") setPage("details"); else { setOpen(false); setPage("details"); } }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              {page === "details" ? "Cancel" : "Back"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 disabled:opacity-60"
            >
              {submitting ? "Creating..." : page === "review" ? "Create Purchase Order" : "Next"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
