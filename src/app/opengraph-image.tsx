import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Garage Birmingham garage management app";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), "public/garage-birmingham-logo.png"));
  const logoUrl = `data:image/png;base64,${logo.toString("base64")}`;

  return new ImageResponse(
    <div
      style={{
        alignItems: "center",
        backgroundColor: "#071631",
        color: "#ffffff",
        display: "flex",
        height: "100%",
        padding: 72,
        width: "100%",
      }}
    >
      <div
        style={{
          alignItems: "center",
          backgroundColor: "#ffffff",
          borderRadius: 40,
          display: "flex",
          height: 220,
          justifyContent: "center",
          width: 220,
        }}
      >
        <img src={logoUrl} alt="" width={190} height={190} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginLeft: 52 }}>
        <div style={{ color: "#8eacff", fontSize: 28, fontWeight: 700, letterSpacing: 4 }}>
          MY GARAGE CRM
        </div>
        <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.08, marginTop: 16 }}>
          Garage Birmingham
        </div>
        <div style={{ color: "#cbd5e1", fontSize: 30, marginTop: 22 }}>
          Customers · Bookings · Jobs · Invoices
        </div>
      </div>
    </div>,
    size
  );
}
