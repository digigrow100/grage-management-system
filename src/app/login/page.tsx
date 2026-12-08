"use client";

import { Suspense, useActionState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Lock, Mail } from "lucide-react";
import { BrandMark } from "@/components/layout/BrandMark";
import { InstallAppButton } from "@/components/layout/InstallAppButton";
import { signIn, type AuthActionState } from "@/lib/supabase/actions";
import { FieldGroup, TextInput } from "@/components/ui/Field";

const initialState: AuthActionState = {};

function LoginForm() {
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/";
  const [state, formAction, pending] = useActionState(signIn, initialState);

  return (
    <form className="space-y-5" action={formAction}>
      <input type="hidden" name="next" value={next} />

      <FieldGroup label="Email" htmlFor="email" required>
        <TextInput
          id="email"
          name="email"
          type="email"
          icon={Mail}
          required
          autoComplete="email"
          placeholder="you@garage.com"
        />
      </FieldGroup>

      <FieldGroup label="Password" htmlFor="password" required>
        <TextInput
          id="password"
          name="password"
          type="password"
          icon={Lock}
          required
          autoComplete="current-password"
          placeholder="••••••••"
        />
      </FieldGroup>

      {state.error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm shadow-accent-600/30 transition-colors hover:bg-accent-700 disabled:opacity-60"
      >
        {pending ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-brand-950 px-4 py-8 lg:px-10">
      <div className="grid w-full max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center gap-3">
            <BrandMark size={48} />
            <div className="text-center">
              <p className="text-lg font-semibold text-white">My Garage CRM</p>
              <p className="text-sm text-slate-400">Sign in to your workshop console</p>
            </div>
          </div>

          <div className="rounded-2xl bg-white p-6 shadow-2xl shadow-slate-950/25">
            <Suspense fallback={null}>
              <LoginForm />
            </Suspense>
          </div>

          <p className="mt-5 text-center text-sm text-slate-400">
            No account yet?{" "}
            <Link href="/signup" className="font-medium text-white hover:underline">
              Create one
            </Link>
          </p>
          <div className="mt-2 flex justify-center rounded-lg bg-white">
            <InstallAppButton light />
          </div>
        </div>
        <div className="relative hidden h-[min(82vh,720px)] min-h-[520px] overflow-hidden rounded-3xl lg:block">
          <Image
            src="/garage-login-workshop.webp"
            alt="Mechanic inspecting a car in a modern workshop"
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
            priority
          />
        </div>
      </div>
    </div>
  );
}
