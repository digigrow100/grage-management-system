import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (
    path === "/api/vehicles/lookup" ||
    path === "/manifest.webmanifest" ||
    path === "/opengraph-image" ||
    path === "/api/app-icon/192" ||
    path === "/api/app-icon/512"
  ) return;
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
