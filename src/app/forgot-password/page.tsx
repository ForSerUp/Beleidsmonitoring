"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import { resetPasswordLive } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z.object({
  email: z.string().email("Voer een geldig e-mailadres in"),
});

type FormValues = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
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
    if (isDemoMode()) {
      toast.success(`In demo-modus wordt geen e-mail verstuurd (${values.email}).`);
      return;
    }

    const result = await resetPasswordLive(values.email);
    if (!result.ok) {
      toast.error(result.error ?? "Versturen van resetlink mislukt");
      return;
    }
    toast.success(`Resetlink verzonden naar ${values.email}.`);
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
          <CardTitle className="text-3xl font-normal leading-[1.05] tracking-normal">
            Wachtwoord vergeten
          </CardTitle>
          <p className="text-sm text-slate-500">
            Ontvang een resetlink op uw e-mailadres.
          </p>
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
            <Button className="w-full" type="submit" disabled={isSubmitting}>
              Verstuur resetlink
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-slate-500">
            <Link href="/login" className="text-blue-700 hover:underline">
              Terug naar inloggen
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
