"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { APP_NAME } from "@/lib/constants";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import { signInLive } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z.object({
  email: z.string().email("Voer een geldig e-mailadres in"),
  password: z.string().min(6, "Minimaal 6 tekens"),
});

type FormValues = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();

  useEffect(() => {
    if (isAuthSkipped()) {
      router.replace("/");
    }
  }, [router]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    // Demo credentials only work when the app is actually running in demo
    // mode (no Supabase configured, or NEXT_PUBLIC_DEMO_MODE=true). Prefilling
    // them in live mode leads straight to a confusing "invalid credentials"
    // error, so leave the fields empty against a real Supabase project.
    defaultValues: isDemoMode()
      ? { email: "demo@beleidsmonitor.nl", password: "demo123" }
      : { email: "", password: "" },
  });

  async function onSubmit(values: FormValues) {
    if (isAuthSkipped()) {
      router.push("/");
      return;
    }
    if (isDemoMode()) {
      toast.success("Demo-modus gestart.");
      router.push("/");
      return;
    }

    const result = await signInLive(values.email, values.password);
    if (!result.ok) {
      toast.error(result.error ?? "Inloggen mislukt");
      return;
    }
    toast.success("Ingelogd.");
    router.push("/");
    router.refresh();
  }

  if (isAuthSkipped()) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-fu-grey p-4 text-sm text-slate-600">
        Auth overgeslagen — doorverwijzen naar de app…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-fu-grey p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-navy text-sm font-bold text-white">
            BM
          </div>
          <CardTitle className="text-3xl font-normal leading-[1.05] tracking-normal">
            Inloggen bij {APP_NAME}
          </CardTitle>
          <p className="text-sm text-slate-500">
            {isDemoMode()
              ? "Geen Supabase-configuratie gevonden — u kunt direct verder in demo-modus."
              : "Log in met uw account."}
          </p>
          {!isDemoMode() && (
            <p className="text-xs text-slate-400">
              Nog geen account? Gebruik{" "}
              <Link href="/register" className="underline hover:text-slate-600">
                /register
              </Link>{" "}
              om er een aan te maken. De demo-inloggegevens werken alleen als
              NEXT_PUBLIC_DEMO_MODE=true staat.
            </p>
          )}
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mailadres</Label>
              <Input id="email" type="email" {...register("email")} />
              {errors.email && (
                <p className="text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Wachtwoord</Label>
              <Input id="password" type="password" {...register("password")} />
              {errors.password && (
                <p className="text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>
            <Button className="w-full" type="submit" disabled={isSubmitting}>
              {isDemoMode() ? "Doorgaan in demo-modus" : "Inloggen"}
            </Button>
          </form>
          <div className="mt-4 space-y-2 text-center text-sm text-slate-500">
            <div>
              <Link href="/forgot-password" className="text-blue-700 hover:underline">
                Wachtwoord vergeten?
              </Link>
            </div>
            <div>
              Nog geen account?{" "}
              <Link href="/register" className="text-blue-700 hover:underline">
                Registreren
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
