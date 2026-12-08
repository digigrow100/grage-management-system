"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, PermissionError } from "@/lib/permissions";
import { getCurrentGarageId } from "@/lib/supabase/garage";
import { createClient } from "@/lib/supabase/server";

// Base64 must also fit within the 4 MB Server Action request limit.
const MAX_PDF_BYTES = 2.5 * 1024 * 1024;

export type SendInvoiceResult = { accepted: boolean; error?: string; warning?: string };

export async function sendInvoiceEmail(
  invoiceId: string,
  expectedCustomerId: string,
  expectedRecipient: string,
  pdfBase64: string
): Promise<SendInvoiceResult> {
  try {
    await requirePermission("manageInvoices");
  } catch (error) {
    if (error instanceof PermissionError) return { accepted: false, error: error.message };
    throw error;
  }

  const garageId = await getCurrentGarageId();
  const token = process.env.HOSTINGER_INVOICE_MAIL_TOKEN;
  const mailboxId = process.env.HOSTINGER_INVOICE_MAILBOX_ID;
  if (!token || !mailboxId || garageId !== process.env.INVOICE_EMAIL_GARAGE_ID) {
    return { accepted: false, error: "Invoice email is not configured for this garage." };
  }

  if (!/^[0-9a-f-]{36}$/i.test(invoiceId) || typeof pdfBase64 !== "string" ||
      pdfBase64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(pdfBase64)) {
    return { accepted: false, error: "The invoice PDF is invalid or too large." };
  }
  const pdf = Buffer.from(pdfBase64, "base64");
  if (pdf.length > MAX_PDF_BYTES || pdf.subarray(0, 5).toString() !== "%PDF-") {
    return { accepted: false, error: "The invoice PDF is invalid or too large." };
  }

  const supabase = await createClient();
  const { data: invoice, error: invoiceError } = await supabase.from("invoices")
    .select("id, number, status, customer_id")
    .eq("id", invoiceId).eq("garage_id", garageId).maybeSingle();
  if (invoiceError) return { accepted: false, error: "Could not load the invoice." };
  if (!invoice || invoice.status === "estimate") {
    return { accepted: false, error: "This invoice cannot be emailed." };
  }
  if (invoice.customer_id !== expectedCustomerId) {
    return { accepted: false, error: "This invoice changed. Refresh the page before sending it." };
  }

  const { data: customer, error: customerError } = await supabase.from("customers")
    .select("email")
    .eq("id", invoice.customer_id).eq("garage_id", garageId).maybeSingle();
  if (customerError) return { accepted: false, error: "Could not load the customer." };
  const recipient = customer?.email?.trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return { accepted: false, error: "Add a valid email address to this customer first." };
  }
  if (recipient.toLowerCase() !== expectedRecipient.trim().toLowerCase()) {
    return { accepted: false, error: "The customer email changed. Refresh the page before sending." };
  }

  const { data: garage } = await supabase.from("garage_settings")
    .select("garage_name").eq("id", garageId).maybeSingle();
  const subject = `Invoice ${invoice.number} from ${garage?.garage_name ?? "Garage Birmingham"}`;
  let response: Response;
  try {
    response = await fetch(`https://api.mail.hostinger.com/api/v1/mailboxes/${encodeURIComponent(mailboxId)}/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: [recipient],
        displayName: garage?.garage_name ?? "Garage Birmingham",
        subject,
        text: `Please find invoice ${invoice.number} attached.\n\n${garage?.garage_name ?? "Garage Birmingham"}`,
        attachments: [{ filename: `${invoice.number.replace(/[^A-Za-z0-9_-]/g, "-")}.pdf`, content: pdfBase64, contentType: "application/pdf" }],
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { accepted: false, error: "Could not confirm whether the email was accepted. Check the mailbox before trying again." };
  }
  if (response.status !== 204) {
    return { accepted: false, error: "The email provider did not accept the invoice. Please try again later." };
  }

  if (invoice.status === "draft") {
    const { error: statusError } = await supabase.from("invoices")
      .update({ status: "sent" })
      .eq("id", invoiceId).eq("garage_id", garageId).eq("status", "draft");
    if (statusError) {
      return { accepted: true, warning: "Email accepted, but invoice status could not be updated." };
    }
  }
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  return { accepted: true };
}
