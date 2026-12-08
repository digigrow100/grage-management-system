import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

const logoPromise = readFile(join(process.cwd(), "public/garage-birmingham-logo.png"));

export async function GET(
  _request: Request,
  context: { params: Promise<{ size: string }> }
) {
  const { size: requestedSize } = await context.params;
  if (requestedSize !== "192" && requestedSize !== "512") {
    return new Response("Not found", { status: 404 });
  }

  const size = Number(requestedSize);
  const logo = await logoPromise;
  const logoUrl = `data:image/png;base64,${logo.toString("base64")}`;

  return new ImageResponse(
    <div
      style={{
        alignItems: "center",
        backgroundColor: "#ffffff",
        display: "flex",
        height: "100%",
        justifyContent: "center",
        width: "100%",
      }}
    >
      {/* ImageResponse renders this asset to PNG, so next/image cannot be used here. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoUrl} alt="" width={Math.round(size * 0.78)} height={Math.round(size * 0.78)} />
    </div>,
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=3600" } }
  );
}
