import { notFound } from "next/navigation";
import { TopBar } from "@/components/layout/TopBar";
import {
  getCreditNotesForInvoice,
  getCustomer,
  getCustomers,
  getGarageSettings,
  getInvoice,
  getInvoicePaymentTotal,
  getJobCards,
  getVehicle,
  getVehicles,
} from "@/lib/supabase/queries";
import { hasPermission } from "@/lib/permissions";
import { getCurrentGarageId } from "@/lib/supabase/garage";
import { invoiceTotals } from "@/lib/totals";
import { InvoiceView } from "@/components/invoices/InvoiceView";
import { CreditNotesList } from "@/components/invoices/CreditNotesList";
import { LinkedJobsList } from "@/components/invoices/LinkedJobsList";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const invoice = await getInvoice(id);
  if (!invoice) notFound();

  const paymentDetails = hasPermission("manageInvoices").then(async (canManage) => ({
    canManage,
    paid: canManage && invoice.status !== "estimate" && invoice.status !== "paid"
      ? await getInvoicePaymentTotal(invoice.id)
      : 0,
  }));
  const [customer, vehicle, customers, vehicles, garage, creditNotes, allJobs, payment, currentGarageId] = await Promise.all([
    getCustomer(invoice.customerId),
    invoice.vehicleId ? getVehicle(invoice.vehicleId) : Promise.resolve(undefined),
    getCustomers(),
    getVehicles(),
    getGarageSettings(),
    getCreditNotesForInvoice(invoice.id),
    invoice.jobIds.length > 0 ? getJobCards() : Promise.resolve([]),
    paymentDetails,
    getCurrentGarageId(),
  ]);
  const totals = invoiceTotals(invoice);
  const linkedJobs = allJobs.filter((j) => invoice.jobIds.includes(j.id));

  return (
    <>
      <TopBar title={invoice.number} subtitle="Invoice detail — A4" />
      <main className="flex-1 space-y-4 overflow-y-auto bg-slate-100 p-4 sm:p-6">
        <InvoiceView
          invoice={invoice}
          customer={customer}
          vehicle={vehicle}
          totals={totals}
          customers={customers}
          vehicles={vehicles}
          garage={garage}
          canManage={payment.canManage}
          emailSendingEnabled={currentGarageId === process.env.INVOICE_EMAIL_GARAGE_ID}
          balance={Math.round(Math.max(0, totals.total - payment.paid) * 100) / 100}
        />
        <div className="mx-auto max-w-3xl space-y-4">
          <LinkedJobsList jobs={linkedJobs} />
          <CreditNotesList creditNotes={creditNotes} invoiceId={invoice.id} />
        </div>
        <div className="h-24 sm:hidden" aria-hidden="true" />
      </main>
    </>
  );
}
