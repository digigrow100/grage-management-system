export interface BookingInvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
}

export function bookingInvoiceLines({
  jobTypeLabel,
  bookingPrice,
  labourLines = [],
  partLines = [],
}: {
  jobTypeLabel: string;
  bookingPrice: number | string;
  labourLines?: { description: string; hours: number; rate: number }[];
  partLines?: { description: string; quantity: number; unitPrice: number }[];
}): BookingInvoiceLine[] {
  const price = Number(bookingPrice);
  return [
    ...(Number.isFinite(price) && price > 0
      ? [{ description: `${jobTypeLabel} booking price`, quantity: 1, unitPrice: price }]
      : []),
    ...labourLines.filter((line) => line.description.trim()).map((line) => ({
      description: line.description,
      quantity: line.hours,
      unitPrice: line.rate,
    })),
    ...partLines.filter((line) => line.description.trim()).map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    })),
  ];
}
