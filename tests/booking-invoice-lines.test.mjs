import assert from "node:assert/strict";
import test from "node:test";
import { bookingInvoiceLines } from "../src/lib/invoices/booking-invoice-lines.ts";

test("booking price remains in invoice after labour and parts are added", () => {
  const lines = bookingInvoiceLines({
    jobTypeLabel: "Service",
    bookingPrice: "100",
    labourLines: [{ description: "Oil change", hours: 2, rate: 30 }],
    partLines: [{ description: "Oil filter", quantity: 1, unitPrice: 15 }],
  });
  assert.deepEqual(lines, [
    { description: "Service booking price", quantity: 1, unitPrice: 100 },
    { description: "Oil change", quantity: 2, unitPrice: 30 },
    { description: "Oil filter", quantity: 1, unitPrice: 15 },
  ]);
  assert.equal(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0), 175);
});

test("empty price and blank job items do not add invoice charges", () => {
  assert.deepEqual(bookingInvoiceLines({
    jobTypeLabel: "Service",
    bookingPrice: "",
    labourLines: [{ description: " ", hours: 1, rate: 0 }],
  }), []);
});
