import Link from "next/link";
import { TopBar } from "@/components/layout/TopBar";
import { Card } from "@/components/ui/Card";
import { getCustomers, getVehicles } from "@/lib/supabase/queries";
import { formatDate } from "@/lib/format";

export default async function VehiclesPage() {
  const [vehicles, customers] = await Promise.all([getVehicles(), getCustomers()]);
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const sortedVehicles = [...vehicles].sort((a, b) => a.registration.localeCompare(b.registration));

  return (
    <>
      <TopBar title="Vehicles" subtitle={`${vehicles.length} vehicles on record`} />
      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th className="px-5 py-3 font-medium">Registration</th>
                  <th className="px-5 py-3 font-medium">Vehicle</th>
                  <th className="px-5 py-3 font-medium">Customer</th>
                  <th className="px-5 py-3 font-medium">Mileage</th>
                  <th className="px-5 py-3 font-medium">MOT due</th>
                </tr>
              </thead>
              <tbody>
                {sortedVehicles.map((vehicle) => {
                  const customer = customerById.get(vehicle.customerId);
                  return (
                    <tr key={vehicle.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-3 font-medium text-slate-900">
                        <Link className="hover:text-accent-600" href={`/customers/${vehicle.customerId}`}>
                          {vehicle.registration}
                        </Link>
                      </td>
                      <td className="px-5 py-3 text-slate-600">{[vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(" ") || "—"}</td>
                      <td className="px-5 py-3 text-slate-600">
                        {customer ? <Link className="hover:text-accent-600" href={`/customers/${customer.id}`}>{customer.name}</Link> : "—"}
                      </td>
                      <td className="px-5 py-3 text-slate-600">{vehicle.mileage == null ? "—" : vehicle.mileage.toLocaleString("en-GB")}</td>
                      <td className="px-5 py-3 text-slate-600">{vehicle.motDue ? formatDate(vehicle.motDue) : "—"}</td>
                    </tr>
                  );
                })}
                {sortedVehicles.length === 0 ? (
                  <tr><td colSpan={5} className="px-5 py-10 text-center text-slate-500">No vehicles on record yet.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      </main>
    </>
  );
}
