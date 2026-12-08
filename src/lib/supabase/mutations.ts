"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "./server";
import { getCurrentGarageId } from "./garage";
import { requirePermission, PermissionError } from "@/lib/permissions";
import type { Json } from "./database.types";
import type {
  EmployeeRole,
  InvoiceStatus,
  JobPriority,
  JobStatus,
  JobType,
  ProductType,
  PurchaseOrderStatus,
  ServiceDetails,
  VehicleHistory,
} from "@/lib/types";
import { JOB_TYPE_LABELS } from "@/lib/job-types";

export interface MutationResult {
  error?: string;
  id?: string;
}

export interface CustomerAddressInput {
  addressLine: string;
  addressLine2?: string;
  city: string;
  county?: string;
  postCode: string;
  countryCode?: string;
  googlePlaceId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface CustomerContactPrefsInput {
  emailOptIn?: boolean;
}

export interface AddCustomerInput extends CustomerAddressInput, CustomerContactPrefsInput {
  customerType?: "individual" | "business";
  fullName: string;
  firstName?: string;
  lastName?: string;
  businessName?: string;
  alternateContactName?: string;
  alternateContactPhone?: string;
  email: string;
  phone: string;
  vehicleRegistration?: string;
}

export async function addCustomer(input: AddCustomerInput): Promise<MutationResult> {
  try {
    await requirePermission("manageCustomers");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: customer, error } = await supabase
    .from("customers")
    .insert({
      garage_id: garageId,
      full_name: input.fullName,
      email: input.email,
      phone: input.phone,
      address_line: input.addressLine,
      address_line_2: input.addressLine2 || null,
      city: input.city,
      county: input.county || null,
      post_code: input.postCode,
      country_code: input.countryCode || "GB",
      google_place_id: input.googlePlaceId || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      customer_type: input.customerType ?? "individual",
      first_name: input.firstName || null,
      last_name: input.lastName || null,
      business_name: input.businessName || null,
      alternate_contact_name: input.alternateContactName || null,
      alternate_contact_phone: input.alternateContactPhone || null,
      email_opt_in: input.emailOptIn ?? true,
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  const registration = input.vehicleRegistration?.trim();
  if (registration) {
    const { error: vehicleError } = await supabase.from("vehicles").insert({
      garage_id: garageId,
      customer_id: customer.id,
      registration: registration.toUpperCase(),
    });
    if (vehicleError) return { error: vehicleError.message };
  }

  revalidatePath("/customers");
  revalidatePath("/");
  return { id: customer.id };
}

export interface CustomerDependencyCounts {
  vehicles: number;
  bookings: number;
  jobs: number;
  invoices: number;
}

export async function getCustomerDependencyCounts(
  id: string
): Promise<CustomerDependencyCounts> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const [vehicles, bookings, jobs, invoices] = await Promise.all([
    supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", id)
      .eq("garage_id", garageId),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", id)
      .eq("garage_id", garageId),
    supabase
      .from("job_cards")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", id)
      .eq("garage_id", garageId),
    supabase
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", id)
      .eq("garage_id", garageId),
  ]);

  const error = vehicles.error ?? bookings.error ?? jobs.error ?? invoices.error;
  if (error) throw new Error(error.message);

  return {
    vehicles: vehicles.count ?? 0,
    bookings: bookings.count ?? 0,
    jobs: jobs.count ?? 0,
    invoices: invoices.count ?? 0,
  };
}

function describeDependencyCounts(counts: CustomerDependencyCounts): string[] {
  return [
    counts.vehicles > 0 && `${counts.vehicles} vehicle${counts.vehicles === 1 ? "" : "s"}`,
    counts.bookings > 0 && `${counts.bookings} booking${counts.bookings === 1 ? "" : "s"}`,
    counts.jobs > 0 && `${counts.jobs} job${counts.jobs === 1 ? "" : "s"}`,
    counts.invoices > 0 && `${counts.invoices} invoice${counts.invoices === 1 ? "" : "s"}`,
  ].filter((p): p is string => Boolean(p));
}

export async function deleteCustomer(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageCustomers");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  let counts: CustomerDependencyCounts;
  try {
    counts = await getCustomerDependencyCounts(id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to check related records." };
  }

  const parts = describeDependencyCounts(counts);
  if (parts.length > 0) {
    return {
      error: `This customer still has ${parts.join(", ")} on record.`,
    };
  }

  const { error } = await supabase
    .from("customers")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/customers");
  revalidatePath("/");
  return {};
}

export async function deleteCustomerCascade(id: string): Promise<MutationResult> {
  try {
    await requirePermission("deleteTenantData");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: invoiceIds, error: invoiceIdsError } = await supabase
    .from("invoices")
    .select("id")
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (invoiceIdsError) return { error: invoiceIdsError.message };

  if (invoiceIds && invoiceIds.length > 0) {
    const { error } = await supabase
      .from("invoice_line_items")
      .delete()
      .in(
        "invoice_id",
        invoiceIds.map((i) => i.id)
      )
      .eq("garage_id", garageId);
    if (error) return { error: error.message };
  }

  const { error: invoicesError } = await supabase
    .from("invoices")
    .delete()
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (invoicesError) return { error: invoicesError.message };

  const { data: jobIds, error: jobIdsError } = await supabase
    .from("job_cards")
    .select("id")
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (jobIdsError) return { error: jobIdsError.message };

  if (jobIds && jobIds.length > 0) {
    const ids = jobIds.map((j) => j.id);
    const { error: labourError } = await supabase
      .from("job_labour_lines")
      .delete()
      .in("job_id", ids)
      .eq("garage_id", garageId);
    if (labourError) return { error: labourError.message };

    const { error: partsError } = await supabase
      .from("job_part_lines")
      .delete()
      .in("job_id", ids)
      .eq("garage_id", garageId);
    if (partsError) return { error: partsError.message };
  }

  const { error: jobsError } = await supabase
    .from("job_cards")
    .delete()
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (jobsError) return { error: jobsError.message };

  const { error: bookingsError } = await supabase
    .from("bookings")
    .delete()
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (bookingsError) return { error: bookingsError.message };

  const { error: vehiclesError } = await supabase
    .from("vehicles")
    .delete()
    .eq("customer_id", id)
    .eq("garage_id", garageId);
  if (vehiclesError) return { error: vehiclesError.message };

  const { error } = await supabase
    .from("customers")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);
  if (error) return { error: error.message };

  revalidatePath("/customers");
  revalidatePath("/jobs");
  revalidatePath("/diary");
  revalidatePath("/invoices");
  revalidatePath("/");
  return {};
}

export async function archiveCustomer(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageCustomers");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("customers")
    .update({ archived: true })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  revalidatePath("/");
  return {};
}

export async function restoreCustomer(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageCustomers");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("customers")
    .update({ archived: false })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  revalidatePath("/");
  return {};
}

export interface UpdateCustomerInput extends CustomerAddressInput, CustomerContactPrefsInput {
  customerType?: "individual" | "business";
  fullName: string;
  firstName?: string;
  lastName?: string;
  businessName?: string;
  alternateContactName?: string;
  alternateContactPhone?: string;
  email: string;
  phone: string;
  notes?: string;
}

export async function updateCustomer(
  id: string,
  input: UpdateCustomerInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageCustomers");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("customers")
    .update({
      full_name: input.fullName,
      email: input.email,
      phone: input.phone,
      address_line: input.addressLine,
      address_line_2: input.addressLine2 || null,
      city: input.city,
      county: input.county || null,
      post_code: input.postCode,
      country_code: input.countryCode || "GB",
      google_place_id: input.googlePlaceId || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      customer_type: input.customerType ?? "individual",
      first_name: input.firstName || null,
      last_name: input.lastName || null,
      business_name: input.businessName || null,
      alternate_contact_name: input.alternateContactName || null,
      alternate_contact_phone: input.alternateContactPhone || null,
      email_opt_in: input.emailOptIn ?? true,
      notes: input.notes || null,
    })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  return {};
}

export interface VehicleDvlaInput {
  vin?: string | null;
  fuelType?: string | null;
  engineCapacityCc?: number | null;
  co2Emissions?: number | null;
  taxStatus?: string | null;
  taxDueDate?: string | null;
  motStatus?: string | null;
  monthOfFirstRegistration?: string | null;
  dateOfLastV5cIssued?: string | null;
  typeApproval?: string | null;
  wheelplan?: string | null;
  euroStatus?: string | null;
  markedForExport?: boolean | null;
  dvlaLastCheckedAt?: string | null;
}

export interface VehicleInput extends VehicleDvlaInput {
  registration: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  colour?: string | null;
  mileage?: number | null;
  motDue?: string | null;
  lastServiceDate?: string | null;
}

function validateVehicleInput(input: VehicleInput): string | null {
  if (!input.registration.trim()) return "Registration number is required.";
  if (
    input.year != null &&
    (!Number.isInteger(input.year) || input.year < 1886 || input.year > new Date().getFullYear() + 1)
  ) return "Year must be a valid vehicle model year.";
  if (input.mileage != null && (!Number.isSafeInteger(input.mileage) || input.mileage < 0)) {
    return "Mileage must be a non-negative whole number.";
  }
  return null;
}

async function recordMileageIfChanged(
  supabase: Awaited<ReturnType<typeof createClient>>,
  garageId: string,
  vehicleId: string,
  previousMileage: number | null,
  nextMileage: number | null | undefined
) {
  if (nextMileage == null || nextMileage === previousMileage) return;
  await supabase.from("vehicle_mileage_history").insert({
    garage_id: garageId,
    vehicle_id: vehicleId,
    mileage: nextMileage,
  });
}

export async function addVehicle(
  customerId: string,
  input: VehicleInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageVehicles");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const validationError = validateVehicleInput(input);
  if (validationError) return { error: validationError };

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: vehicle, error } = await supabase
    .from("vehicles")
    .insert({
      garage_id: garageId,
      customer_id: customerId,
      registration: input.registration.trim().toUpperCase(),
      make: input.make || null,
      model: input.model || null,
      year: input.year ?? null,
      colour: input.colour || null,
      mileage: input.mileage ?? null,
      mot_due: input.motDue || null,
      last_service_date: input.lastServiceDate || null,
      vin: input.vin || null,
      fuel_type: input.fuelType || null,
      engine_capacity_cc: input.engineCapacityCc ?? null,
      co2_emissions: input.co2Emissions ?? null,
      tax_status: input.taxStatus || null,
      tax_due_date: input.taxDueDate || null,
      mot_status: input.motStatus || null,
      month_of_first_registration: input.monthOfFirstRegistration || null,
      date_of_last_v5c_issued: input.dateOfLastV5cIssued || null,
      type_approval: input.typeApproval || null,
      wheelplan: input.wheelplan || null,
      euro_status: input.euroStatus || null,
      marked_for_export: input.markedForExport ?? null,
      dvla_last_checked_at: input.dvlaLastCheckedAt || null,
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  await recordMileageIfChanged(supabase, garageId, vehicle.id, null, input.mileage);

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return { id: vehicle.id };
}

export async function updateVehicle(
  id: string,
  input: VehicleInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageVehicles");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const validationError = validateVehicleInput(input);
  if (validationError) return { error: validationError };

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: existing } = await supabase
    .from("vehicles")
    .select("customer_id, mileage")
    .eq("id", id)
    .eq("garage_id", garageId)
    .single();

  if (!existing) return { error: "Vehicle not found." };

  const { error } = await supabase
    .from("vehicles")
    .update({
      registration: input.registration.trim().toUpperCase(),
      make: input.make || null,
      model: input.model || null,
      year: input.year ?? null,
      colour: input.colour || null,
      mileage: input.mileage ?? null,
      mot_due: input.motDue || null,
      last_service_date: input.lastServiceDate || null,
      vin: input.vin || null,
      fuel_type: input.fuelType || null,
      engine_capacity_cc: input.engineCapacityCc ?? null,
      co2_emissions: input.co2Emissions ?? null,
      tax_status: input.taxStatus || null,
      tax_due_date: input.taxDueDate || null,
      mot_status: input.motStatus || null,
      month_of_first_registration: input.monthOfFirstRegistration || null,
      date_of_last_v5c_issued: input.dateOfLastV5cIssued || null,
      type_approval: input.typeApproval || null,
      wheelplan: input.wheelplan || null,
      euro_status: input.euroStatus || null,
      marked_for_export: input.markedForExport ?? null,
      dvla_last_checked_at: input.dvlaLastCheckedAt || null,
    })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  await recordMileageIfChanged(supabase, garageId, id, existing.mileage, input.mileage);

  revalidatePath(`/customers/${existing.customer_id}`);
  revalidatePath("/customers");
  return {};
}

export interface AddBookingInput {
  customerId: string;
  vehicleId?: string;
  jobType: JobType;
  date: string;
  time?: string;
  durationMinutes?: number;
  estPrice?: number;
  priority?: JobPriority;
  technician?: string;
  employeeId?: string;
  bay?: string;
  notes?: string;
  serviceDetails?: ServiceDetails | null;
  locationType?: "garage" | "customer_address" | "other";
  addressLine?: string;
  postCode?: string;
  googlePlaceId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export async function addBooking(
  input: AddBookingInput
): Promise<MutationResult & { jobId?: string }> {
  return saveBooking(input);
}

/** Revises a booking created by a wizard when the user returns to its first step. */
export async function updateBookingFromWizard(
  bookingId: string,
  input: AddBookingInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageBookings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const [supabase, garageId] = await Promise.all([createClient(), getCurrentGarageId()]);
  const { data: existing, error: existingError } = await supabase
    .from("bookings")
    .select("id, customer_id, status")
    .eq("id", bookingId)
    .eq("garage_id", garageId)
    .maybeSingle();
  if (existingError) return { error: existingError.message };
  if (!existing || existing.status !== "confirmed") {
    return { error: "Booking cannot be revised here." };
  }
  const { data: customer } = await supabase.from("customers")
    .select("id").eq("id", input.customerId).eq("garage_id", garageId).maybeSingle();
  if (!customer) return { error: "Customer not found in this garage." };
  if (input.vehicleId) {
    const { data: vehicle } = await supabase.from("vehicles")
      .select("id").eq("id", input.vehicleId).eq("customer_id", input.customerId)
      .eq("garage_id", garageId).maybeSingle();
    if (!vehicle) return { error: "Vehicle does not belong to this customer." };
  }

  const durationMinutes = input.durationMinutes ?? 60;
  const { data: window, error: windowError } = await supabase.rpc("compute_booking_window", {
    p_garage_id: garageId,
    p_date: input.date,
    p_time: input.time || "09:00",
    p_duration_minutes: durationMinutes,
  });
  if (windowError || !window) return { error: windowError?.message ?? "Could not check booking time." };
  const { data: conflict, error: conflictError } = await supabase.rpc("check_booking_conflict", {
    p_garage_id: garageId,
    p_employee_id: input.employeeId || null,
    p_starts_at: window.starts_at,
    p_ends_at: window.ends_at,
    p_exclude_booking_id: bookingId,
  });
  if (conflictError || conflict) return { error: conflictError?.message ?? conflict ?? "Booking time is unavailable." };

  const isMobile = input.locationType && input.locationType !== "garage";
  const { data: updated, error } = await supabase
    .from("bookings")
    .update({
      customer_id: input.customerId,
      vehicle_id: input.vehicleId || null,
      job_type: input.jobType,
      date: input.date,
      time: input.time || null,
      duration_minutes: durationMinutes,
      starts_at: window.starts_at,
      ends_at: window.ends_at,
      est_price: input.estPrice ?? null,
      technician: input.technician?.trim() || null,
      employee_id: input.employeeId?.trim() || null,
      bay: input.bay?.trim() || null,
      notes: input.notes || null,
      service_details: (input.serviceDetails as unknown as Json) ?? null,
      location_type: input.locationType ?? "garage",
      address_line: isMobile ? input.addressLine || null : null,
      post_code: isMobile ? input.postCode || null : null,
      google_place_id: isMobile ? input.googlePlaceId ?? null : null,
      latitude: isMobile ? input.latitude ?? null : null,
      longitude: isMobile ? input.longitude ?? null : null,
    })
    .eq("id", bookingId)
    .eq("garage_id", garageId)
    .select("id")
    .maybeSingle();
  if (error || !updated) return { error: error?.message ?? "Booking could not be updated." };

  const { error: jobError } = await supabase.from("job_cards")
    .update({
      customer_id: input.customerId,
      vehicle_id: input.vehicleId || null,
      priority: input.priority ?? "medium",
      technician: input.technician?.trim() || null,
      employee_id: input.employeeId?.trim() || null,
      description: JOB_TYPE_LABELS[input.jobType],
      due_date: input.date,
      notes: input.notes || null,
    })
    .eq("booking_id", bookingId)
    .eq("garage_id", garageId);
  if (jobError) return { error: jobError.message };
  revalidatePath("/diary");
  revalidatePath("/jobs");
  revalidatePath("/");
  return {};
}

async function saveBooking(
  input: AddBookingInput,
  requestId?: string
): Promise<MutationResult & { jobId?: string }> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const isMobile = input.locationType && input.locationType !== "garage";

  const { data, error } = await supabase.rpc("save_booking_with_job", {
    p_garage_id: garageId,
    p_booking: {
      customer_id: input.customerId,
      vehicle_id: input.vehicleId || null,
      job_type: input.jobType,
      date: input.date,
      time: input.time || null,
      duration_minutes: input.durationMinutes ?? 60,
      est_price: input.estPrice ?? null,
      technician: input.technician?.trim() || null,
      employee_id: input.employeeId?.trim() || null,
      bay: input.bay?.trim() || null,
      notes: input.notes || null,
      service_details: (input.serviceDetails as unknown as Json) ?? null,
      location_type: input.locationType ?? "garage",
      address_line: isMobile ? input.addressLine || null : null,
      post_code: isMobile ? input.postCode || null : null,
      google_place_id: isMobile ? input.googlePlaceId ?? null : null,
      latitude: isMobile ? input.latitude ?? null : null,
      longitude: isMobile ? input.longitude ?? null : null,
    },
    p_priority: input.priority ?? "medium",
    p_description: JOB_TYPE_LABELS[input.jobType],
    ...(requestId ? { p_request_id: requestId } : {}),
  }).single();

  if (error) return { error: error.message };

  revalidatePath("/diary");
  revalidatePath("/jobs");
  revalidatePath("/");
  return { id: data.booking_id, jobId: data.job_id };
}

export async function deleteBooking(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error: unlinkError } = await supabase
    .from("job_cards")
    .update({ booking_id: null })
    .eq("booking_id", id)
    .eq("garage_id", garageId);

  if (unlinkError) return { error: unlinkError.message };

  const { error } = await supabase
    .from("bookings")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/diary");
  revalidatePath("/jobs");
  revalidatePath("/");
  return {};
}

// ---- Public booking-request widget ----

export async function getBookingWidgetInfoByToken(
  token: string
): Promise<{ garageName: string; enabled: boolean } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("get_booking_widget_info", { p_token: token })
    .single();
  if (error || !data) return null;
  return { garageName: data.garage_name, enabled: data.enabled };
}

export interface SubmitBookingRequestInput {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  vehicleRegistration?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  jobType: JobType;
  preferredDate?: string;
  preferredTime?: string;
  notes?: string;
}

export async function submitBookingRequest(
  token: string,
  input: SubmitBookingRequestInput
): Promise<MutationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_booking_request", {
    p_token: token,
    p_customer_name: input.customerName,
    p_customer_email: input.customerEmail || "",
    p_customer_phone: input.customerPhone || "",
    p_vehicle_registration: input.vehicleRegistration || "",
    p_vehicle_make: input.vehicleMake || "",
    p_vehicle_model: input.vehicleModel || "",
    p_job_type: input.jobType,
    p_preferred_date: (input.preferredDate || null) as unknown as string,
    p_preferred_time: (input.preferredTime || null) as unknown as string,
    p_notes: input.notes || "",
  });

  if (error) return { error: error.message };
  return {};
}

// ---- Staff-side booking requests ----

export async function declineBookingRequest(
  id: string,
  reason?: string
): Promise<MutationResult> {
  try {
    await requirePermission("manageBookings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from("booking_requests")
    .update({
      status: "declined",
      decided_at: new Date().toISOString(),
      decided_by: user?.id ?? null,
      decline_reason: reason || null,
    })
    .eq("id", id)
    .eq("garage_id", garageId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) return { error: error.message };

  if (!data) return { error: "Booking request not found or already actioned." };

  revalidatePath("/booking-requests");
  return {};
}

export interface AcceptBookingRequestInput {
  customerId: string;
  date: string;
  time?: string;
  durationMinutes?: number;
  priority?: JobPriority;
  employeeId?: string;
  bay?: string;
}

export async function acceptBookingRequest(
  id: string,
  input: AcceptBookingRequestInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageBookings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: request, error: requestError } = await supabase
    .from("booking_requests")
    .select("*")
    .eq("id", id)
    .eq("garage_id", garageId)
    .eq("status", "pending")
    .single();

  if (requestError || !request) return { error: "Booking request not found or already actioned." };

  // A public request carries a registration, not a vehicle ID. Link the
  // selected customer's existing vehicle when the registration matches.
  let vehicleId: string | undefined;
  const registration = request.vehicle_registration?.trim().toUpperCase().replace(/\s+/g, "");
  if (registration) {
    const { data: vehicle, error: vehicleError } = await supabase
      .from("vehicles")
      .select("id")
      .eq("garage_id", garageId)
      .eq("customer_id", input.customerId)
      .eq("registration_normalized", registration)
      .maybeSingle();
    if (vehicleError) return { error: vehicleError.message };
    vehicleId = vehicle?.id;
  }

  const bookingResult = await saveBooking({
    customerId: input.customerId,
    vehicleId,
    jobType: request.job_type as JobType,
    date: input.date,
    time: input.time,
    durationMinutes: input.durationMinutes,
    priority: input.priority,
    employeeId: input.employeeId,
    bay: input.bay,
  }, id);
  if (bookingResult.error) return bookingResult;

  revalidatePath("/booking-requests");
  revalidatePath("/diary");
  return {};
}

export async function setBookingWidgetEnabled(enabled: boolean): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("garage_settings")
    .update({ booking_widget_enabled: enabled })
    .eq("id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  revalidatePath("/booking-requests");
  return {};
}

export async function regenerateBookingWidgetToken(): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const newToken =
    crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");

  const { error } = await supabase
    .from("garage_settings")
    .update({ booking_widget_token: newToken })
    .eq("id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export async function changeJobStatus(
  id: string,
  status: JobStatus,
  reason?: string
): Promise<MutationResult> {
  const [supabase, garageId] = await Promise.all([createClient(), getCurrentGarageId()]);
  const { error } = await supabase.rpc("change_garage_job_status", {
    p_garage: garageId, p_job: id, p_status: status, p_reason: reason,
  });
  if (error) return { error: error.message };

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/");
  return {};
}

export async function updateJobPriority(
  id: string,
  priority: JobPriority
): Promise<MutationResult> {
  try {
    await requirePermission("manageJobAssignments");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("job_cards")
    .update({ priority })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/");
  return {};
}

export async function updateJobTechnician(
  id: string,
  employeeId?: string | null
): Promise<MutationResult> {
  try {
    await requirePermission("manageJobAssignments");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  let technician: string | null = null;
  if (employeeId) {
    const { data, error } = await supabase.from("employees")
      .select("full_name").eq("garage_id", garageId).eq("id", employeeId).eq("active", true).maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: "Select an active employee from this garage." };
    technician = data.full_name;
  }

  const { data, error } = await supabase
    .from("job_cards")
    .update({
      technician,
      employee_id: employeeId || null,
    })
    .eq("id", id)
    .eq("garage_id", garageId)
    .select("id").maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "Job not found or access denied." };

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/");
  return {};
}

export interface JobDetailsInput {
  customerComplaint?: string;
  internalNotes?: string;
}

/**
 * Updates the non-status, non-technician job detail fields (customer
 * complaint, internal notes). Kept separate from changeJobStatus/
 * updateJobTechnician since technicians can edit these without needing
 * status-change permission.
 */
export async function updateJobDetails(
  id: string,
  input: JobDetailsInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageJobs");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data, error } = await supabase
    .from("job_cards")
    .update({
      customer_complaint: input.customerComplaint?.trim() || null,
      internal_notes: input.internalNotes?.trim() || null,
    })
    .eq("id", id)
    .eq("garage_id", garageId)
    .select("id").maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "Job not found or access denied." };

  revalidatePath(`/jobs/${id}`);
  return {};
}

/**
 * Records a mileage-in reading for a job and propagates it to the
 * vehicle's current mileage + vehicle_mileage_history (spec: mileage
 * changes must never silently lose history).
 */
export async function recordVehicleMileage(
  jobId: string,
  mileage: number
): Promise<MutationResult> {
  const [supabase, garageId] = await Promise.all([createClient(), getCurrentGarageId()]);
  const { error } = await supabase.rpc("record_garage_job_mileage", {
    p_garage: garageId, p_job: jobId, p_mileage: mileage,
  });
  if (error) return { error: error.message };

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/customers");
  return {};
}

export interface JobLinesInput {
  labourLines: { description: string; hours: number; rate: number }[];
  partLines: {
    partId?: string | null;
    description: string;
    quantity: number;
    unitPrice: number;
  }[];
}

export async function updateJobLines(jobId: string, input: JobLinesInput): Promise<MutationResult> {
  return saveJobLines(jobId, input, false);
}

/** Save wizard parts and make each new, directly entered part available in Inventory. */
export async function updateJobLinesAndCatalogParts(
  jobId: string,
  input: JobLinesInput
): Promise<MutationResult> {
  const customParts = input.partLines.filter((line) => !line.partId && line.description.trim());
  if (customParts.length > 0) {
    try {
      await requirePermission("manageStock");
    } catch (error) {
      if (error instanceof PermissionError) return { error: "Inventory access is required to add a new item." };
      throw error;
    }
  }

  const saved = await saveJobLines(jobId, input, false);
  if (saved.error || customParts.length === 0) return saved;

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const seen = new Set<string>();
  for (const line of customParts) {
    const name = line.description.trim();
    const key = name.toLocaleLowerCase("en-GB");
    if (seen.has(key)) continue;
    seen.add(key);

    const { data: existing, error: lookupError } = await supabase.from("parts")
      .select("id").eq("garage_id", garageId).eq("name", name).limit(1);
    if (lookupError) return { error: "Job items saved, but the Inventory item could not be checked. Try saving again." };
    if (existing?.length) continue;

    const sku = `AUTO-${createHash("sha256").update(`${garageId}:${key}`).digest("hex").slice(0, 20).toUpperCase()}`;
    const { error: insertError } = await supabase.from("parts").upsert({
      garage_id: garageId,
      sku,
      name,
      product_type: "part",
      stock_level: 0,
      reorder_level: 0,
      cost_price: 0,
      sell_price: line.unitPrice,
    }, { onConflict: "sku", ignoreDuplicates: true });
    if (insertError) return { error: "Job items saved, but the new Inventory item could not be added. Try saving again." };
  }

  revalidatePath("/inventory");
  return {};
}

export async function appendJobPartLines(
  jobId: string,
  items: JobLinesInput["partLines"]
): Promise<MutationResult> {
  const partLines = items.filter((item) => item.description.trim());
  if (partLines.length === 0) return {};
  return saveJobLines(jobId, { labourLines: [], partLines }, true);
}

async function saveJobLines(jobId: string, input: JobLinesInput, append: boolean): Promise<MutationResult> {
  const [supabase, garageId] = await Promise.all([createClient(), getCurrentGarageId()]);
  const { error } = await supabase.rpc("save_garage_job_lines", {
    p_garage: garageId,
    p_job: jobId,
    p_labour: input.labourLines.filter((line) => line.description.trim()),
    p_parts: input.partLines.filter((line) => line.description.trim()),
    p_append: append,
  });
  if (error) return { error: error.message };

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/inventory");
  revalidatePath("/");
  return {};
}

/**
 * Posts the net change in inventory-linked part quantities on a job to the
 * stock_movements ledger (parts.stock_level is kept in sync by a DB
 * trigger). Only rows with a part_id count — ad-hoc/description-only part
 * lines aren't tracked in inventory. Net decreases in quantity (more used)
 * post a "sale"; net increases (parts removed from the job) post a "return".
 */
async function applyJobPartStockDelta(
  supabase: Awaited<ReturnType<typeof createClient>>,
  garageId: string,
  jobId: string,
  previousLines: { part_id: string | null; quantity: number }[],
  nextLines: { partId?: string | null; quantity: number }[]
): Promise<string | null> {
  const before = new Map<string, number>();
  for (const line of previousLines) {
    if (!line.part_id) continue;
    before.set(line.part_id, (before.get(line.part_id) ?? 0) + line.quantity);
  }

  const after = new Map<string, number>();
  for (const line of nextLines) {
    if (!line.partId) continue;
    after.set(line.partId, (after.get(line.partId) ?? 0) + line.quantity);
  }

  const partIds = new Set([...before.keys(), ...after.keys()]);
  const movements = [...partIds]
    .map((partId) => {
      const delta = (after.get(partId) ?? 0) - (before.get(partId) ?? 0);
      if (delta === 0) return null;
      return {
        garage_id: garageId,
        part_id: partId,
        movement_type: delta > 0 ? "sale" : "return",
        quantity: -delta,
        reference_type: "job",
        reference_id: jobId,
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  if (movements.length === 0) return null;

  const { error } = await supabase.from("stock_movements").insert(movements);
  return error ? error.message : null;
}

export async function deleteJobCard(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageJobAssignments");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const [{ data: job, error: jobError }, { data: invoiceLinks, error: linksError }, { data: legacyLinks, error: legacyError }] =
    await Promise.all([
      supabase.from("job_cards").select("booking_id").eq("id", id).eq("garage_id", garageId).maybeSingle(),
      supabase.from("invoice_jobs").select("job_id").eq("job_id", id).eq("garage_id", garageId).limit(1),
      supabase.from("invoices").select("id").eq("job_id", id).eq("garage_id", garageId).limit(1),
    ]);
  if (jobError || linksError || legacyError) return { error: "Could not verify job links." };
  if (!job) return { error: "Job not found or access denied." };
  if (job.booking_id) return { error: "Cancel this job to keep its booking history." };
  if (invoiceLinks.length || legacyLinks.length) return { error: "A job linked to an invoice cannot be deleted." };

  const { error: labourError } = await supabase
    .from("job_labour_lines")
    .delete()
    .eq("job_id", id)
    .eq("garage_id", garageId);

  if (labourError) return { error: labourError.message };

  // Give back any inventory-linked stock the job's part lines had
  // consumed, mirroring updateJobLines removing a part line.
  const { data: existingPartLines, error: existingPartsError } = await supabase
    .from("job_part_lines")
    .select("part_id, quantity")
    .eq("job_id", id)
    .eq("garage_id", garageId)
    .not("part_id", "is", null);

  if (existingPartsError) return { error: existingPartsError.message };

  const stockError = await applyJobPartStockDelta(supabase, garageId, id, existingPartLines ?? [], []);
  if (stockError) return { error: stockError };

  const { error: partsError } = await supabase
    .from("job_part_lines")
    .delete()
    .eq("job_id", id)
    .eq("garage_id", garageId);

  if (partsError) return { error: partsError.message };

  const { error } = await supabase
    .from("job_cards")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/jobs");
  revalidatePath("/inventory");
  revalidatePath("/");
  return {};
}

export interface InvoiceInput {
  customerId: string;
  vehicleId: string;
  invoiceDate: string;
  dueDate: string;
  vatRate: number;
  status?: InvoiceStatus;
  notes?: string;
  lineItems: { description: string; quantity: number; unitPrice: number }[];
  jobIds?: string[];
}

export async function addInvoice(input: InvoiceInput): Promise<MutationResult> {
  return saveInvoice(input, null);
}

async function saveInvoice(input: InvoiceInput, id: string | null): Promise<MutationResult> {
  const validDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!validDate(input.invoiceDate) || !validDate(input.dueDate)) {
    return { error: "Enter valid invoice and due dates." };
  }
  if (input.dueDate < input.invoiceDate) {
    return { error: "Due date cannot be before invoice date." };
  }
  if (!Number.isFinite(input.vatRate) || input.vatRate < 0 || input.vatRate > 100) {
    return { error: "VAT rate must be between 0 and 100%." };
  }
  const lineItems = input.lineItems.filter((item) => item.description.trim());
  if (lineItems.length === 0) return { error: "Add at least one invoice item." };
  if (lineItems.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0 ||
    !Number.isFinite(item.unitPrice) || item.unitPrice < 0)) {
    return { error: "Invoice quantities must be positive and prices cannot be negative." };
  }
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const { jobIds, ...fields } = input;
  const { data: invoiceId, error } = await supabase.rpc("save_garage_invoice", {
    p_garage: garageId,
    p_id: id,
    p_input: {
      ...fields,
      lineItems,
    },
    p_job_ids: jobIds ?? [],
  });
  if (error) return { error: error.message };

  revalidatePath("/invoices");
  if (id) revalidatePath(`/invoices/${id}`);
  revalidatePath("/");
  return { id: invoiceId };
}

/**
 * Appends new line items to an already-created invoice without touching
 * its existing lines — used when a new item is added to a job that's
 * already linked to exactly one invoice and the user chooses to mirror it
 * onto the invoice too.
 */
export async function appendInvoiceLineItems(
  invoiceId: string,
  items: { description: string; quantity: number; unitPrice: number }[]
): Promise<MutationResult> {
  try {
    await requirePermission("manageInvoices");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const rows = items.filter((i) => i.description.trim());
  if (rows.length === 0) return {};

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: invoice, error: invoiceError } = await supabase
    .from("invoices")
    .select("id")
    .eq("id", invoiceId)
    .eq("garage_id", garageId)
    .maybeSingle();
  if (invoiceError) return { error: invoiceError.message };
  if (!invoice) return { error: "Invoice not found." };

  const { error } = await supabase.from("invoice_line_items").insert(
    rows.map((i) => ({
      garage_id: garageId,
      invoice_id: invoiceId,
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unitPrice,
    }))
  );
  if (error) return { error: error.message };

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${invoiceId}`);
  return {};
}

export async function updateInvoice(
  id: string,
  input: InvoiceInput
): Promise<MutationResult> {
  return saveInvoice(input, id);
}

export async function convertEstimateToInvoice(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("invoices")
    .update({ status: "sent" })
    .eq("id", id)
    .eq("garage_id", garageId)
    .eq("status", "estimate");

  if (error) return { error: error.message };

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${id}`);
  revalidatePath("/");
  return {};
}

/**
 * Quick status change from the invoice preview — draft/sent/paid only,
 * never "estimate" (that has its own convert flow).
 */
export async function updateInvoiceStatus(
  id: string,
  status: Exclude<InvoiceStatus, "estimate">
): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("invoices")
    .update({ status })
    .eq("id", id)
    .eq("garage_id", garageId)
    .neq("status", "estimate");

  if (error) return { error: error.message };

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${id}`);
  revalidatePath("/");
  return {};
}

export async function recordInvoicePayment(
  id: string,
  input: { amount: number; date: string; method: string; reference?: string }
): Promise<MutationResult> {
  try {
    await requirePermission("manageInvoices");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const [supabase, garageId] = await Promise.all([createClient(), getCurrentGarageId()]);
  const { data: invoice, error: invoiceError } = await supabase
    .from("invoices")
    .select("id")
    .eq("id", id)
    .eq("garage_id", garageId)
    .maybeSingle();
  if (invoiceError) return { error: invoiceError.message };
  if (!invoice) return { error: "Invoice not found." };

  const { error } = await supabase.rpc("record_invoice_payment", {
    p_invoice: id,
    p_amount: input.amount,
    p_date: input.date,
    p_method: input.method,
    p_reference: input.reference?.trim() || undefined,
  });
  if (error) return { error: error.message };

  revalidatePath(`/invoices/${id}`);
  revalidatePath("/invoices");
  revalidatePath("/accounting");
  revalidatePath("/reports");
  revalidatePath("/");
  return {};
}

export async function deleteInvoice(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error: lineItemsError } = await supabase
    .from("invoice_line_items")
    .delete()
    .eq("invoice_id", id)
    .eq("garage_id", garageId);

  if (lineItemsError) return { error: lineItemsError.message };

  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/invoices");
  revalidatePath("/");
  return {};
}

// ---- Credit notes ----

export interface CreditNoteLineInput {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface CreditNoteInput {
  invoiceId: string;
  customerId: string;
  date?: string;
  reason?: string;
  vatRate: number;
  notes?: string;
  lineItems: CreditNoteLineInput[];
}

export async function createCreditNote(
  input: CreditNoteInput
): Promise<MutationResult & { id?: string }> {
  try {
    await requirePermission("manageInvoices");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  if (input.lineItems.length === 0) {
    return { error: "Add at least one line before issuing a credit note." };
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: creditNote, error } = await supabase
    .from("credit_notes")
    .insert({
      garage_id: garageId,
      invoice_id: input.invoiceId,
      customer_id: input.customerId,
      date: input.date || undefined,
      reason: input.reason || null,
      vat_rate: input.vatRate,
      notes: input.notes || null,
      status: "issued",
      created_by: user?.id ?? null,
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  const { error: linesError } = await supabase.from("credit_note_line_items").insert(
    input.lineItems
      .filter((line) => line.description.trim())
      .map((line) => ({
        garage_id: garageId,
        credit_note_id: creditNote.id,
        description: line.description,
        quantity: line.quantity,
        unit_price: line.unitPrice,
      }))
  );

  if (linesError) return { error: linesError.message };

  revalidatePath(`/invoices/${input.invoiceId}`);
  return { id: creditNote.id };
}

export async function voidCreditNote(id: string, invoiceId: string): Promise<MutationResult> {
  try {
    await requirePermission("manageInvoices");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("credit_notes")
    .update({ status: "void" })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath(`/invoices/${invoiceId}`);
  return {};
}

export interface PartInput {
  sku: string;
  name: string;
  supplier?: string;
  supplierId?: string | null;
  category?: string;
  productType?: ProductType;
  stockLevel: number;
  reorderLevel: number;
  costPrice: number;
  sellPrice: number;
  defaultWarehouseId?: string | null;
  tyreWidth?: number | null;
  tyreProfile?: number | null;
  tyreRimSize?: number | null;
  tyreLoadIndex?: string | null;
  tyreSpeedRating?: string | null;
}

function validatePartInput(input: PartInput): string | null {
  if (!input.name.trim() || !input.sku.trim()) return "Part name and SKU are required.";
  if (!Number.isSafeInteger(input.stockLevel) || input.stockLevel < 0 ||
      !Number.isSafeInteger(input.reorderLevel) || input.reorderLevel < 0) {
    return "Stock and reorder levels must be non-negative whole numbers.";
  }
  if (!Number.isFinite(input.costPrice) || input.costPrice < 0 ||
      !Number.isFinite(input.sellPrice) || input.sellPrice < 0) {
    return "Cost and sell prices must be non-negative amounts.";
  }
  if (input.productType === "tyre") {
    if ([input.tyreWidth, input.tyreProfile].some((value) =>
      value != null && (!Number.isSafeInteger(value) || value <= 0)) ||
      (input.tyreRimSize != null && (!Number.isFinite(input.tyreRimSize) || input.tyreRimSize <= 0))) {
      return "Tyre width, profile and rim size must be positive numbers.";
    }
  }
  return null;
}

function partWriteFields(input: PartInput) {
  return {
    sku: input.sku,
    name: input.name,
    supplier: input.supplier || null,
    supplier_id: input.supplierId || null,
    category: input.category || null,
    product_type: input.productType ?? "part",
    reorder_level: input.reorderLevel,
    cost_price: input.costPrice,
    sell_price: input.sellPrice,
    default_warehouse_id: input.defaultWarehouseId || null,
    tyre_width: input.tyreWidth ?? null,
    tyre_profile: input.tyreProfile ?? null,
    tyre_rim_size: input.tyreRimSize ?? null,
    tyre_load_index: input.tyreLoadIndex || null,
    tyre_speed_rating: input.tyreSpeedRating || null,
  };
}

export async function addPart(input: PartInput): Promise<MutationResult> {
  const validationError = validatePartInput(input);
  if (validationError) return { error: validationError };
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("parts").insert({
    garage_id: garageId,
    stock_level: input.stockLevel,
    ...partWriteFields(input),
  });

  if (error) return { error: error.message };

  revalidatePath("/inventory");
  revalidatePath("/");
  return {};
}

export async function updatePart(
  id: string,
  input: PartInput
): Promise<MutationResult> {
  const validationError = validatePartInput(input);
  if (validationError) return { error: validationError };
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("parts")
    .update({ ...partWriteFields(input), stock_level: input.stockLevel })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/inventory");
  revalidatePath("/");
  return {};
}

export async function deletePart(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("parts")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/inventory");
  revalidatePath("/");
  return {};
}

// ---- Stock adjustments ----

export interface StockAdjustmentInput {
  partId: string;
  warehouseId?: string | null;
  quantity: number;
  notes?: string;
}

export async function adjustStock(
  input: StockAdjustmentInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  if (input.quantity === 0) return { error: "Quantity must not be zero." };

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("stock_movements").insert({
    garage_id: garageId,
    part_id: input.partId,
    warehouse_id: input.warehouseId || null,
    movement_type: "adjustment",
    quantity: input.quantity,
    notes: input.notes || null,
  });

  if (error) return { error: error.message };

  revalidatePath("/inventory");
  return {};
}

// ---- Suppliers ----

export interface SupplierInput {
  name: string;
  accountNumber?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  postcode?: string;
  notes?: string;
}

function supplierWriteFields(input: SupplierInput) {
  return {
    name: input.name,
    account_number: input.accountNumber || null,
    contact_name: input.contactName || null,
    email: input.email || null,
    phone: input.phone || null,
    address_line_1: input.addressLine1 || null,
    address_line_2: input.addressLine2 || null,
    city: input.city || null,
    postcode: input.postcode || null,
    notes: input.notes || null,
  };
}

export async function addSupplier(input: SupplierInput): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("suppliers").insert({
    garage_id: garageId,
    ...supplierWriteFields(input),
  });

  if (error) return { error: error.message };
  revalidatePath("/suppliers");
  revalidatePath("/inventory");
  return {};
}

export async function updateSupplier(
  id: string,
  input: SupplierInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("suppliers")
    .update(supplierWriteFields(input))
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/suppliers");
  revalidatePath("/inventory");
  return {};
}

export async function deleteSupplier(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("suppliers")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/suppliers");
  return {};
}

// ---- Warehouses ----

export interface WarehouseInput {
  name: string;
  isDefault?: boolean;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  postcode?: string;
  notes?: string;
}

function warehouseWriteFields(input: WarehouseInput) {
  return {
    name: input.name,
    is_default: input.isDefault ?? false,
    address_line_1: input.addressLine1 || null,
    address_line_2: input.addressLine2 || null,
    city: input.city || null,
    postcode: input.postcode || null,
    notes: input.notes || null,
  };
}

export async function addWarehouse(input: WarehouseInput): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("warehouses").insert({
    garage_id: garageId,
    ...warehouseWriteFields(input),
  });

  if (error) return { error: error.message };
  revalidatePath("/warehouses");
  return {};
}

export async function updateWarehouse(
  id: string,
  input: WarehouseInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("warehouses")
    .update(warehouseWriteFields(input))
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/warehouses");
  return {};
}

export async function deleteWarehouse(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("warehouses")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/warehouses");
  return {};
}

// ---- Purchase orders ----

export interface PurchaseOrderLineInput {
  partId?: string | null;
  description: string;
  quantityOrdered: number;
  unitCost: number;
}

export interface PurchaseOrderInput {
  supplierId?: string | null;
  warehouseId?: string | null;
  orderDate?: string;
  expectedDate?: string;
  notes?: string;
  lines: PurchaseOrderLineInput[];
}

export async function createPurchaseOrder(
  input: PurchaseOrderInput
): Promise<MutationResult & { id?: string }> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  if (input.lines.length === 0) {
    return { error: "Add at least one line before creating a purchase order." };
  }
  if (input.orderDate && input.expectedDate && input.expectedDate < input.orderDate) {
    return { error: "Expected date cannot be before order date." };
  }
  if (input.lines.some((line) => !line.description.trim() ||
      !Number.isSafeInteger(line.quantityOrdered) || line.quantityOrdered <= 0 ||
      !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
    return { error: "Each line needs a description, positive whole-number quantity and non-negative cost." };
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: po, error } = await supabase
    .from("purchase_orders")
    .insert({
      garage_id: garageId,
      supplier_id: input.supplierId || null,
      warehouse_id: input.warehouseId || null,
      order_date: input.orderDate || null,
      expected_date: input.expectedDate || null,
      notes: input.notes || null,
      status: "draft",
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  const { error: linesError } = await supabase.from("purchase_order_lines").insert(
    input.lines.map((line) => ({
      garage_id: garageId,
      purchase_order_id: po.id,
      part_id: line.partId || null,
      description: line.description,
      quantity_ordered: line.quantityOrdered,
      unit_cost: line.unitCost,
    }))
  );

  if (linesError) return { error: linesError.message };

  revalidatePath("/purchase-orders");
  return { id: po.id };
}

export async function updatePurchaseOrderStatus(
  id: string,
  status: PurchaseOrderStatus
): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("purchase_orders")
    .update({ status })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/purchase-orders");
  revalidatePath(`/purchase-orders/${id}`);
  return {};
}

export async function receivePurchaseOrderLine(
  lineId: string,
  quantity: number,
  unitCost?: number
): Promise<MutationResult> {
  try {
    await requirePermission("manageStock");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("receive_purchase_order_line", {
    p_line_id: lineId,
    p_quantity: quantity,
    p_unit_cost: unitCost,
  });

  if (error) return { error: error.message };
  revalidatePath("/purchase-orders");
  revalidatePath("/inventory");
  return {};
}

// ---- VHC (Vehicle Health Check) ----

export interface StartVhcCheckInput {
  jobId: string;
  templateId?: string | null;
  technicianId?: string | null;
}

export async function startVhcCheck(
  input: StartVhcCheckInput
): Promise<MutationResult & { id?: string }> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: check, error } = await supabase
    .from("vhc_checks")
    .insert({
      garage_id: garageId,
      job_id: input.jobId,
      template_id: input.templateId || null,
      technician_id: input.technicianId || null,
      status: "in_progress",
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  if (input.templateId) {
    const { data: templateItems, error: templateItemsError } = await supabase
      .from("vhc_template_items")
      .select("*")
      .eq("template_id", input.templateId)
      .eq("garage_id", garageId)
      .order("sort_order", { ascending: true });

    if (templateItemsError) return { error: templateItemsError.message };

    if (templateItems && templateItems.length > 0) {
      const { error: itemsError } = await supabase.from("vhc_items").insert(
        templateItems.map((item) => ({
          garage_id: garageId,
          vhc_check_id: check.id,
          category: item.category,
          label: item.label,
          sort_order: item.sort_order,
        }))
      );
      if (itemsError) return { error: itemsError.message };
    }
  }

  revalidatePath(`/jobs/${input.jobId}`);
  return { id: check.id };
}

export interface VhcItemDraftInput {
  category?: string;
  label: string;
}

export async function addVhcItem(
  vhcCheckId: string,
  jobId: string,
  input: VhcItemDraftInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("vhc_items").insert({
    garage_id: garageId,
    vhc_check_id: vhcCheckId,
    category: input.category || "General",
    label: input.label,
  });

  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  return {};
}

export interface UpdateVhcItemInput {
  result?: string;
  notes?: string;
}

export async function updateVhcItem(
  itemId: string,
  jobId: string,
  input: UpdateVhcItemInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("vhc_items")
    .update({
      ...(input.result !== undefined ? { result: input.result } : {}),
      ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
    })
    .eq("id", itemId)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  return {};
}

export async function addVhcItemPhoto(
  itemId: string,
  jobId: string,
  path: string
): Promise<MutationResult> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data: item, error: fetchError } = await supabase
    .from("vhc_items")
    .select("photo_paths")
    .eq("id", itemId)
    .eq("garage_id", garageId)
    .single();

  if (fetchError) return { error: fetchError.message };

  const { error } = await supabase
    .from("vhc_items")
    .update({ photo_paths: [...(item.photo_paths ?? []), path] })
    .eq("id", itemId)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  return {};
}

export async function completeVhcCheck(
  vhcCheckId: string,
  jobId: string
): Promise<MutationResult> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("vhc_checks")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", vhcCheckId)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  return {};
}

export interface VhcTemplateItemDraftInput {
  category: string;
  label: string;
  sortOrder: number;
}

export interface VhcTemplateInput {
  name: string;
  isDefault?: boolean;
  items: VhcTemplateItemDraftInput[];
}

export async function saveVhcTemplate(
  input: VhcTemplateInput,
  templateId?: string
): Promise<MutationResult & { id?: string }> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  let id = templateId;
  if (id) {
    const { data: updated, error } = await supabase
      .from("vhc_templates")
      .update({ name: input.name, is_default: input.isDefault ?? false })
      .eq("id", id)
      .eq("garage_id", garageId)
      .select("id")
      .maybeSingle();
    if (error) return { error: error.message };
    if (!updated) return { error: "Template not found." };

    const { error: deleteError } = await supabase
      .from("vhc_template_items")
      .delete()
      .eq("template_id", id)
      .eq("garage_id", garageId);
    if (deleteError) return { error: deleteError.message };
  } else {
    const { data: template, error } = await supabase
      .from("vhc_templates")
      .insert({ garage_id: garageId, name: input.name, is_default: input.isDefault ?? false })
      .select("id")
      .single();
    if (error) return { error: error.message };
    id = template.id;
  }

  if (input.items.length > 0) {
    const { error: itemsError } = await supabase.from("vhc_template_items").insert(
      input.items.map((item) => ({
        garage_id: garageId,
        template_id: id,
        category: item.category,
        label: item.label,
        sort_order: item.sortOrder,
      }))
    );
    if (itemsError) return { error: itemsError.message };
  }

  revalidatePath("/settings");
  return { id };
}

export async function deleteVhcTemplate(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageVhc");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("vhc_templates")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/settings");
  return {};
}

// ---- Feedback ----

export async function sendFeedbackRequest(
  jobId: string,
  customerId: string
): Promise<MutationResult & { token?: string }> {
  try {
    await requirePermission("manageFeedback");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data, error } = await supabase
    .rpc("create_feedback_request", {
      p_job_id: jobId,
      p_customer_id: customerId,
      p_garage_id: garageId,
    })
    .single();

  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/feedback");
  return { token: data.token };
}

export interface OpenFeedbackRequestResult {
  requestStatus: string;
  expired: boolean;
  garageName: string | null;
  customerName: string | null;
  vehicleLabel: string | null;
  alreadyResponded: boolean;
}

export async function openFeedbackRequestByToken(
  token: string
): Promise<OpenFeedbackRequestResult | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_feedback_request", { p_token: token }).single();
  if (error) return null;
  return {
    requestStatus: data.request_status,
    expired: data.expired,
    garageName: data.garage_name,
    customerName: data.customer_name,
    vehicleLabel: data.vehicle_label,
    alreadyResponded: data.already_responded,
  };
}

export async function submitFeedbackResponseByToken(
  token: string,
  npsScore: number,
  comment?: string
): Promise<MutationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_feedback_response", {
    p_token: token,
    p_nps_score: npsScore,
    p_comment: comment,
  });
  if (error) return { error: error.message };
  return {};
}

// ---- Vehicle service history ----

export async function generateVehicleHistoryLink(
  vehicleId: string
): Promise<MutationResult & { token?: string }> {
  try {
    await requirePermission("manageVehicles");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data, error } = await supabase
    .rpc("create_vehicle_history_link", { p_vehicle_id: vehicleId, p_garage_id: garageId })
    .single();

  if (error) return { error: error.message };
  return { token: data.token };
}

export async function getVehicleHistoryByToken(token: string): Promise<VehicleHistory> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_vehicle_history_by_token", { p_token: token });
  if (error || !data) return { valid: false };
  return data as unknown as VehicleHistory;
}

export interface EmployeeInput {
  fullName: string;
  role: EmployeeRole;
  email?: string;
  phone?: string;
  hourlyRate: number;
  active: boolean;
}

export async function addEmployee(input: EmployeeInput): Promise<MutationResult> {
  try {
    await requirePermission("manageEmployees");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("employees").insert({
    garage_id: garageId,
    full_name: input.fullName,
    role: input.role,
    email: input.email || null,
    phone: input.phone || null,
    hourly_rate: input.hourlyRate,
    active: input.active,
  });

  if (error) return { error: error.message };

  revalidatePath("/employees");
  return {};
}

export async function updateEmployee(
  id: string,
  input: EmployeeInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageEmployees");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("employees")
    .update({
      full_name: input.fullName,
      role: input.role,
      email: input.email || null,
      phone: input.phone || null,
      hourly_rate: input.hourlyRate,
      active: input.active,
    })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/employees");
  return {};
}

export async function deleteEmployee(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageEmployees");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("employees")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/employees");
  return {};
}

// ---- Employee leave ----

export interface LeaveRequestInput {
  employeeId: string;
  leaveType: "annual" | "sick" | "unpaid" | "other";
  startsOn: string;
  endsOn: string;
  notes?: string;
}

export async function requestLeave(input: LeaveRequestInput): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let canRequest = false;
  try {
    await requirePermission("manageEmployees");
    canRequest = true;
  } catch (err) {
    if (!(err instanceof PermissionError)) throw err;
  }

  if (!canRequest && user) {
    const { data: employee } = await supabase
      .from("employees")
      .select("user_id")
      .eq("id", input.employeeId)
      .eq("garage_id", garageId)
      .maybeSingle();
    canRequest = employee?.user_id === user.id;
  }

  if (!canRequest) {
    return { error: "You can only request leave for yourself." };
  }

  if (input.endsOn < input.startsOn) {
    return { error: "End date must be on or after the start date." };
  }

  const { error } = await supabase.from("employee_leave").insert({
    garage_id: garageId,
    employee_id: input.employeeId,
    leave_type: input.leaveType,
    starts_on: input.startsOn,
    ends_on: input.endsOn,
    notes: input.notes || null,
    requested_by: user?.id ?? null,
    status: "requested",
  });

  if (error) return { error: error.message };
  revalidatePath("/leave");
  return {};
}

export async function decideLeave(
  id: string,
  decision: "approved" | "rejected"
): Promise<MutationResult> {
  try {
    await requirePermission("manageLeave");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("employee_leave")
    .update({
      status: decision,
      approved_by: user?.id ?? null,
      decided_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("garage_id", garageId)
    .eq("status", "requested");

  if (error) return { error: error.message };
  revalidatePath("/leave");
  return {};
}

export async function cancelLeave(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let canCancel = false;
  try {
    await requirePermission("manageLeave");
    canCancel = true;
  } catch (err) {
    if (!(err instanceof PermissionError)) throw err;
  }

  if (!canCancel && user) {
    const { data: leave } = await supabase
      .from("employee_leave")
      .select("requested_by")
      .eq("id", id)
      .eq("garage_id", garageId)
      .maybeSingle();
    canCancel = leave?.requested_by === user.id;
  }

  if (!canCancel) {
    return { error: "You can only cancel your own leave requests." };
  }

  const { error } = await supabase
    .from("employee_leave")
    .update({ status: "cancelled" })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };
  revalidatePath("/leave");
  return {};
}

export interface ReminderInput {
  customerId?: string;
  vehicleId?: string;
  title: string;
  dueDate: string;
  notes?: string;
  reminderType?: "mot" | "service" | "booking" | "general";
  channel?: "in_app" | "email" | "sms";
}

export async function addReminder(input: ReminderInput): Promise<MutationResult> {
  try {
    await requirePermission("manageReminders");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.from("reminders").insert({
    garage_id: garageId,
    customer_id: input.customerId || null,
    vehicle_id: input.vehicleId || null,
    title: input.title,
    due_date: input.dueDate,
    notes: input.notes || null,
    reminder_type: input.reminderType ?? "general",
    channel: input.channel ?? "in_app",
    status: "scheduled",
    scheduled_at: new Date(input.dueDate).toISOString(),
    created_by: user?.id ?? null,
  });

  if (error) return { error: error.message };

  revalidatePath("/reminders");
  revalidatePath("/");
  return {};
}

export async function toggleReminderDone(
  id: string,
  done: boolean
): Promise<MutationResult> {
  try {
    await requirePermission("manageReminders");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("reminders")
    .update({ done, status: done ? "completed" : "scheduled" })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/reminders");
  revalidatePath("/");
  return {};
}

export async function cancelReminder(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageReminders");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("reminders")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/reminders");
  return {};
}

export async function retryReminder(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageReminders");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("reminders")
    .update({ status: "scheduled", error_message: null })
    .eq("id", id)
    .eq("garage_id", garageId)
    .eq("status", "failed");

  if (error) return { error: error.message };

  revalidatePath("/reminders");
  return {};
}

export async function deleteReminder(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageReminders");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("reminders")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/reminders");
  revalidatePath("/");
  return {};
}

export interface ReminderSettingsInput {
  reminderType: "mot" | "service" | "booking" | "general";
  enabled: boolean;
  daysBefore?: number;
  hoursBefore?: number;
  emailEnabled: boolean;
}

export async function updateReminderSettings(
  input: ReminderSettingsInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("reminder_settings").upsert(
    {
      garage_id: garageId,
      reminder_type: input.reminderType,
      enabled: input.enabled,
      days_before: input.daysBefore ?? null,
      hours_before: input.hoursBefore ?? null,
      email_enabled: input.emailEnabled,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "garage_id,reminder_type" }
  );

  if (error) return { error: error.message };

  revalidatePath("/settings");
  revalidatePath("/reminders");
  return {};
}

/**
 * Idempotent: only transitions in_app reminders from 'scheduled' to 'sent'
 * once their scheduled_at has passed — the WHERE status='scheduled' guard
 * means running this twice never double-processes a reminder. email/sms
 * reminders are left untouched: no provider is configured, so there is no
 * real send to perform yet, and this deliberately does not fabricate one.
 */
export async function processDueReminders(): Promise<MutationResult & { processed?: number }> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { data, error } = await supabase
    .from("reminders")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("garage_id", garageId)
    .eq("channel", "in_app")
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
    .select("id");

  if (error) return { error: error.message };

  // No revalidatePath() here deliberately: this runs during the reminders
  // page's own render (not a Server Action), where revalidatePath isn't
  // supported — and it's unnecessary anyway, since that page fetches fresh
  // reminders in the same request right after calling this.
  return { processed: data?.length ?? 0 };
}

export interface GarageSettingsInput {
  garageName: string;
  addressLine: string;
  city: string;
  postCode: string;
  vatNumber: string;
  defaultVatRate: number;
  invoicePrefix: string;
  contactEmail?: string;
  contactPhone?: string;
  timezone?: string;
  currency?: string;
  vatMode?: "not_registered" | "inclusive" | "exclusive";
  defaultLabourRate?: number;
}

export async function updateGarageSettings(
  id: string,
  input: GarageSettingsInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  if (id !== garageId) {
    return { error: "You can only edit the currently selected garage." };
  }

  if (!input.garageName.trim()) return { error: "Garage name is required." };
  if (!Number.isFinite(input.defaultVatRate) || input.defaultVatRate < 0 || input.defaultVatRate > 100) {
    return { error: "Default VAT rate must be between 0 and 100%." };
  }
  if (!Number.isFinite(input.defaultLabourRate ?? 0) || (input.defaultLabourRate ?? 0) < 0) {
    return { error: "Default labour rate cannot be negative." };
  }
  const timezone = input.timezone?.trim() || "Europe/London";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: timezone });
  } catch {
    return { error: "Enter a valid IANA timezone, such as Europe/London." };
  }
  const currency = input.currency?.trim().toUpperCase() || "GBP";
  if (!Intl.supportedValuesOf("currency").includes(currency)) {
    return { error: "Enter a valid three-letter currency code." };
  }

  const payload = {
    garage_name: input.garageName.trim(),
    address_line: input.addressLine,
    city: input.city,
    post_code: input.postCode,
    vat_number: input.vatNumber,
    default_vat_rate: input.defaultVatRate,
    invoice_prefix: input.invoicePrefix,
    contact_email: input.contactEmail || null,
    contact_phone: input.contactPhone || null,
    timezone,
    currency,
    vat_mode: input.vatMode || "not_registered",
    default_labour_rate: input.defaultLabourRate ?? 0,
  };

  const { error } = await supabase
    .from("garage_settings")
    .update(payload)
    .eq("id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  revalidatePath("/");
  return {};
}

// ---- Estimates ----

export interface EstimateLineInput {
  lineType: "labour" | "part" | "other";
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface EstimateInput {
  customerId: string;
  vehicleId?: string;
  issueDate: string;
  validUntil?: string;
  vatRate: number;
  notes?: string;
  lines: EstimateLineInput[];
}

function estimateTotals(lines: EstimateLineInput[], vatRate: number) {
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const vatTotal = subtotal * (vatRate / 100);
  return { subtotal, vatTotal, total: subtotal + vatTotal };
}

export async function createEstimate(input: EstimateInput): Promise<MutationResult> {
  if (!input.customerId) return { error: "Select a customer." };
  if (!input.issueDate || Number.isNaN(Date.parse(input.issueDate))) {
    return { error: "Enter a valid issue date." };
  }
  if (input.validUntil && (Number.isNaN(Date.parse(input.validUntil)) || input.validUntil < input.issueDate)) {
    return { error: "Valid until must be on or after the issue date." };
  }
  if (!Number.isFinite(input.vatRate) || input.vatRate < 0 || input.vatRate > 100) {
    return { error: "VAT rate must be between 0 and 100%." };
  }
  if (input.lines.length === 0 || input.lines.some((line) =>
    !line.description.trim() || !Number.isFinite(line.quantity) || line.quantity <= 0 ||
    !Number.isFinite(line.unitPrice) || line.unitPrice < 0
  )) {
    return { error: "Each estimate line needs a description, positive quantity and non-negative price." };
  }
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const lines = input.lines.filter((l) => l.description.trim());
  const { subtotal, vatTotal, total } = estimateTotals(lines, input.vatRate);

  const { data: estimate, error } = await supabase
    .from("estimates")
    .insert({
      garage_id: garageId,
      customer_id: input.customerId,
      vehicle_id: input.vehicleId || null,
      issue_date: input.issueDate,
      valid_until: input.validUntil || null,
      notes: input.notes || null,
      subtotal,
      vat_total: vatTotal,
      total,
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  if (lines.length > 0) {
    const { error: linesError } = await supabase.from("estimate_lines").insert(
      lines.map((l, index) => ({
        garage_id: garageId,
        estimate_id: estimate.id,
        line_type: l.lineType,
        description: l.description,
        quantity: l.quantity,
        unit_price: l.unitPrice,
        line_total: l.quantity * l.unitPrice,
        sort_order: index,
      }))
    );
    if (linesError) return { error: linesError.message };
  }

  revalidatePath("/estimates");
  return {};
}

export async function updateEstimateStatus(
  id: string,
  status: "draft" | "sent" | "accepted" | "declined" | "expired"
): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("estimates")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("garage_id", garageId)
    .neq("status", "booked");

  if (error) return { error: error.message };

  revalidatePath("/estimates");
  revalidatePath(`/estimates/${id}`);
  return {};
}

export async function deleteEstimate(id: string): Promise<MutationResult> {
  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("estimates")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId)
    .neq("status", "booked");

  if (error) return { error: error.message };

  revalidatePath("/estimates");
  return {};
}

export interface ConvertEstimateInput {
  date: string;
  time?: string;
  durationMinutes?: number;
  employeeId?: string;
  jobType?: JobType;
}

/**
 * Converts an estimate into a booking + job card, preserving every line as
 * a snapshot. Runs as a single database transaction (convert_estimate_to_booking,
 * migration 0023) so it can never partially apply and an estimate can never
 * be converted twice, even under concurrent requests — the DB function
 * locks the estimate row for the duration of the call.
 */
export async function convertEstimateToBooking(
  estimateId: string,
  input: ConvertEstimateInput
): Promise<MutationResult & { jobId?: string }> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("convert_estimate_to_booking", {
    p_estimate_id: estimateId,
    p_date: input.date,
    p_time: input.time || "09:00:00",
    p_duration_minutes: input.durationMinutes ?? 60,
    p_employee_id: input.employeeId || null,
    p_job_type: input.jobType ?? "other",
  });

  if (error) return { error: error.message };

  revalidatePath("/estimates");
  revalidatePath(`/estimates/${estimateId}`);
  revalidatePath("/diary");
  revalidatePath("/jobs");
  return { jobId: data ?? undefined };
}

// ---- Garage opening hours, closures, calendar behaviour, service catalogue ----

export interface OpeningHoursDayInput {
  weekday: number;
  isClosed: boolean;
  is24Hours: boolean;
  opensAt: string | null;
  closesAt: string | null;
}

export async function updateOpeningHours(
  days: OpeningHoursDayInput[]
): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("garage_opening_hours").upsert(
    days.map((d) => ({
      garage_id: garageId,
      weekday: d.weekday,
      is_closed: d.isClosed,
      is_24_hours: d.is24Hours,
      opens_at: d.is24Hours || d.isClosed ? null : d.opensAt,
      closes_at: d.is24Hours || d.isClosed ? null : d.closesAt,
      updated_at: new Date().toISOString(),
    })),
    { onConflict: "garage_id,weekday" }
  );

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export interface CalendarSettingsInput {
  calendarStartHour: number;
  calendarEndHour: number;
  calendarSlotMinutes: number;
  allowOverlappingJobs: boolean;
  smartGapMinutes: number;
}

export async function updateCalendarSettings(
  input: CalendarSettingsInput
): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  if (!Number.isInteger(input.calendarStartHour) || !Number.isInteger(input.calendarEndHour) ||
      input.calendarStartHour < 0 || input.calendarStartHour > 23 ||
      input.calendarEndHour < 1 || input.calendarEndHour > 24 ||
      input.calendarEndHour <= input.calendarStartHour) {
    return { error: "The day must end after it starts (hours 0–24)." };
  }
  if (![15, 30, 60].includes(input.calendarSlotMinutes)) {
    return { error: "Choose a 15, 30, or 60 minute calendar slot." };
  }
  if (!Number.isInteger(input.smartGapMinutes) || input.smartGapMinutes < 0) {
    return { error: "The gap between jobs must be zero or more minutes." };
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("garage_settings")
    .update({
      calendar_start_hour: input.calendarStartHour,
      calendar_end_hour: input.calendarEndHour,
      calendar_slot_minutes: input.calendarSlotMinutes,
      allow_overlapping_jobs: input.allowOverlappingJobs,
      smart_gap_minutes: input.smartGapMinutes,
    })
    .eq("id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  revalidatePath("/diary");
  return {};
}

export interface ClosureInput {
  startsAt: string;
  endsAt: string;
  title?: string;
  closureType?: string;
}

export async function addClosure(input: ClosureInput): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const startsAt = new Date(input.startsAt).getTime();
  const endsAt = new Date(input.endsAt).getTime();
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
    return { error: "Closure must end after it starts." };
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase.from("garage_closures").insert({
    garage_id: garageId,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    title: input.title || null,
    closure_type: input.closureType || "custom",
  });

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export async function deleteClosure(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("garage_closures")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export interface ServiceInput {
  name: string;
  description?: string;
  category?: string;
  defaultDurationMinutes: number;
  defaultLabourPrice?: number;
  vatRate?: number;
  active: boolean;
}

export async function upsertService(
  input: ServiceInput,
  id?: string
): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const payload = {
    garage_id: garageId,
    name: input.name,
    description: input.description || null,
    category: input.category || null,
    default_duration_minutes: input.defaultDurationMinutes,
    default_labour_price: input.defaultLabourPrice ?? null,
    vat_rate: input.vatRate ?? null,
    active: input.active,
  };

  const { error } = id
    ? await supabase.from("service_catalogue").update(payload).eq("id", id).eq("garage_id", garageId)
    : await supabase.from("service_catalogue").insert(payload);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}

export async function deleteService(id: string): Promise<MutationResult> {
  try {
    await requirePermission("manageGarageSettings");
  } catch (err) {
    if (err instanceof PermissionError) return { error: err.message };
    throw err;
  }

  const supabase = await createClient();
  const garageId = await getCurrentGarageId();

  const { error } = await supabase
    .from("service_catalogue")
    .delete()
    .eq("id", id)
    .eq("garage_id", garageId);

  if (error) return { error: error.message };

  revalidatePath("/settings");
  return {};
}
