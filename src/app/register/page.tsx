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
import { signUpLive } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z
  .object({
    fullName: z.string().min(2, "Naam is verplicht"),
    organisation: z.string().optional(),
    email: z.string().email("Voer een geldig e-mailadres in"),
    password: z.string().min(6, "Minimaal 6 tekens"),
    confirmPassword: z.string().min(6),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Wachtwoorden komen niet overeen",
    path: ["confirmPassword"],
  });

type FormValues = z.infer<typeof schema>;

export default function RegisterPage() {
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
  });

  async function onSubmit(values: FormValues) {
    if (isAuthSkipped()) {
      router.push("/");
      return;
    }
    if (isDemoMode()) {
      toast.success("Account gesimuleerd. U gaat verder in demo-modus.");
      router.push("/");
      return;
    }

    const result = await signUpLive(
      values.email,
      values.password,
      values.fullName,
      values.organisation || null,
    );
    if (!result.ok) {
      toast.error(result.error ?? "Registreren mislukt");
      return;
    }
    if (result.needsEmailConfirmation) {
      toast.success(
        "Account aangemaakt. Bevestig uw e-mailadres via de link die we hebben verstuurd voordat u inlogt.",
      );
      router.push("/login");
      return;
    }
    toast.success("Account aangemaakt.");
    router.push("/");
    router.refresh();
  }

  if (isAuthSkipped()) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-fu-grey p-4 text-sm text-slate-600">
        Registratie niet nodig — doorverwijzen naar de app…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-fu-grey p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-3xl font-normal leading-[1.05] tracking-normal">
            Account aanmaken
          </CardTitle>
          <p className="text-sm text-slate-500">
            Maak een {APP_NAME}-account aan voor uw organisatie.
          </p>
          {!isDemoMode() && (
            <p className="text-xs text-slate-400">
              Na registratie ontvangt u mogelijk een bevestigingsmail. Klik de link
              voordat u inlogt. Staat &quot;Confirm email&quot; uit in Supabase Dashboard
              → Authentication → Providers → Email? Dan kunt u direct na registratie
              inloggen.
            </p>
          )}
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={handleSubmit(onSubmit)}>
            <div className="space-y-1.5">
              <Label htmlFor="fullName">Volledige naam</Label>
              <Input id="fullName" {...register("fullName")} />
              {errors.fullName && (
                <p className="text-xs text-red-600">{errors.fullName.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="organisation">Organisatie</Label>
              <Input id="organisation" {...register("organisation")} />
            </div>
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
            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword">Bevestig wachtwoord</Label>
              <Input
                id="confirmPassword"
                type="password"
                {...register("confirmPassword")}
              />
              {errors.confirmPassword && (
                <p className="text-xs text-red-600">
                  {errors.confirmPassword.message}
                </p>
              )}
            </div>
            <Button className="w-full" type="submit" disabled={isSubmitting}>
              Registreren
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-slate-500">
            Al een account?{" "}
            <Link href="/login" className="text-blue-700 hover:underline">
              Inloggen
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
