import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuthContext } from "@/domain/auth/session";
import { publicSiteUrl } from "@/lib/public-site-url";

/**
 * "Become a partner" entry point. Redirects are built from the public site
 * origin: behind Railway's proxy `request.url` is the internal
 * http://localhost:8080 address, which sent visitors to a dead page.
 */
export async function GET() {
  const auth = await getAuthContext();
  if (auth) return NextResponse.redirect(new URL("/account/partnership", publicSiteUrl()));
  (await cookies()).set("innozanzi-return-to", "/account/partnership", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 86400,
  });
  return NextResponse.redirect(new URL("/register", publicSiteUrl()));
}
