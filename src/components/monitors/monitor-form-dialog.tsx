"use client";

import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { DEFAULT_CONTEXT_SCORE } from "@/lib/constants";
import {
  createNotification,
  saveMonitor,
  updateMonitor,
} from "@/lib/data/repository";
import { notifyByEmail } from "@/lib/notifications/client";
import type {
  Monitor,
  NotificationChannel,
  NotificationFrequency,
} from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const monitorSchema = z.object({
  name: z.string().min(2, "Naam is verplicht (min. 2 tekens)"),
  query: z.string().min(1, "Zoekopdracht is verplicht"),
  minimumContextScore: z.number().min(0).max(100),
  notificationFrequency: z.enum(["direct", "daily", "weekly", "none"]),
  notificationChannel: z.enum(["email", "in_app", "both"]),
  email: z.string().optional(),
  isActive: z.boolean(),
});

type MonitorFormValues = {
  name: string;
  query: string;
  minimumContextScore: number;
  notificationFrequency: "direct" | "daily" | "weekly" | "none";
  notificationChannel: "email" | "in_app" | "both";
  email?: string;
  isActive: boolean;
};

const FREQUENCY_OPTIONS: Array<{
  value: NotificationFrequency;
  label: string;
}> = [
  { value: "direct", label: "Direct" },
  { value: "daily", label: "Dagelijks" },
  { value: "weekly", label: "Wekelijks" },
  { value: "none", label: "Geen meldingen" },
];

const CHANNEL_OPTIONS: Array<{ value: NotificationChannel; label: string }> = [
  { value: "email", label: "E-mail" },
  { value: "in_app", label: "In de app" },
  { value: "both", label: "E-mail en in de app" },
];

export function MonitorFormDialog({
  open,
  onOpenChange,
  monitor = null,
  defaultQuery,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  monitor?: Monitor | null;
  defaultQuery?: string;
}) {
  const storeQuery = useDashboardStore((s) => s.query);
  const minimumContextScore = useDashboardStore((s) => s.minimumContextScore);
  const organisations = useDashboardStore((s) => s.organisations);
  const documentTypes = useDashboardStore((s) => s.documentTypes);
  const topics = useDashboardStore((s) => s.topics);
  const politicalParties = useDashboardStore((s) => s.politicalParties);
  const politicians = useDashboardStore((s) => s.politicians);
  const committees = useDashboardStore((s) => s.committees);

  const form = useForm<MonitorFormValues>({
    // Zod 4 + RHF resolver typing is stricter than needed here
    resolver: zodResolver(monitorSchema) as never,
    defaultValues: {
      name: "",
      query: defaultQuery ?? storeQuery,
      minimumContextScore: DEFAULT_CONTEXT_SCORE,
      notificationFrequency: "daily",
      notificationChannel: "both",
      email: "",
      isActive: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (monitor) {
      form.reset({
        name: monitor.name,
        query: monitor.query,
        minimumContextScore: monitor.minimumContextScore,
        notificationFrequency: monitor.notificationFrequency,
        notificationChannel: monitor.notificationChannel,
        email: monitor.notificationEmail ?? "",
        isActive: monitor.isActive,
      });
    } else {
      form.reset({
        name: "",
        query: defaultQuery ?? storeQuery,
        minimumContextScore,
        notificationFrequency: "daily",
        notificationChannel: "both",
        email: "",
        isActive: true,
      });
    }
  }, [
    defaultQuery,
    form,
    minimumContextScore,
    monitor,
    open,
    storeQuery,
  ]);

  const filtersSummary = useMemo(() => {
    const parts: string[] = [];
    if (organisations.length) {
      parts.push(`${organisations.length} organisatie(s)`);
    }
    if (documentTypes.length) {
      parts.push(`${documentTypes.length} documenttype(s)`);
    }
    if (topics.length) {
      parts.push(`${topics.length} thema(’s)`);
    }
    if (politicalParties.length) {
      parts.push(`${politicalParties.length} partij(en)`);
    }
    if (politicians.length) {
      parts.push(`${politicians.length} persoon/personen`);
    }
    if (committees.length) {
      parts.push(`${committees.length} commissie(s)`);
    }
    return parts.length > 0
      ? parts.join(" · ")
      : "Geen extra filters — alle contexten";
  }, [
    committees,
    documentTypes,
    organisations,
    politicalParties,
    politicians,
    topics,
  ]);

  function buildFiltersFromStore() {
    return [
      ...organisations.map((value) => ({
        filterType: "organisation" as const,
        filterValue: value,
      })),
      ...documentTypes.map((value) => ({
        filterType: "document_type" as const,
        filterValue: value,
      })),
      ...topics.map((value) => ({
        filterType: "topic" as const,
        filterValue: value,
      })),
      ...politicalParties.map((value) => ({
        filterType: "political_party" as const,
        filterValue: value,
      })),
      ...politicians.map((value) => ({
        filterType: "politician" as const,
        filterValue: value,
      })),
      ...committees.map((value) => ({
        filterType: "committee" as const,
        filterValue: value,
      })),
    ];
  }

  function notifyMonitorSaved(savedMonitor: Monitor, isNew: boolean) {
    createNotification({
      monitorId: savedMonitor.id,
      type: "system",
      title: isNew ? `Monitor aangemaakt: ${savedMonitor.name}` : `Monitor bijgewerkt: ${savedMonitor.name}`,
      message: `Meldingsfrequentie: ${savedMonitor.notificationFrequency}. Kanaal: ${savedMonitor.notificationChannel}.`,
    });

    if (
      savedMonitor.notificationEmail &&
      (savedMonitor.notificationChannel === "email" ||
        savedMonitor.notificationChannel === "both")
    ) {
      void notifyByEmail({
        to: savedMonitor.notificationEmail,
        subject: `Beleidsmonitor: monitor "${savedMonitor.name}" ${isNew ? "aangemaakt" : "bijgewerkt"}`,
        message: `Uw monitor "${savedMonitor.name}" is ${isNew ? "aangemaakt" : "bijgewerkt"}.\n\nZoekopdracht: ${savedMonitor.query}\nMeldingsfrequentie: ${savedMonitor.notificationFrequency}`,
      }).then((result) => {
        if (result.simulated) {
          toast.message("E-mailbevestiging gesimuleerd (geen RESEND_API_KEY/SMTP ingesteld).");
        }
      });
    }
  }

  function onSubmit(values: MonitorFormValues) {
    const email =
      values.email && values.email.length > 0 ? values.email : null;

    if (monitor) {
      const updated = updateMonitor(monitor.id, {
        name: values.name,
        query: values.query,
        minimumContextScore: values.minimumContextScore,
        notificationFrequency: values.notificationFrequency,
        notificationChannel: values.notificationChannel,
        notificationEmail: email,
        isActive: values.isActive,
        filters: buildFiltersFromStore().map((f, i) => ({
          id: `${monitor.id}-f-${i}`,
          monitorId: monitor.id,
          filterType: f.filterType,
          filterValue: f.filterValue,
        })),
      });
      if (updated) {
        toast.success("Monitor bijgewerkt");
        notifyMonitorSaved(updated, false);
        onOpenChange(false);
      } else {
        toast.error("Bijwerken mislukt");
      }
      return;
    }

    const created = saveMonitor({
      name: values.name,
      query: values.query,
      minimumContextScore: values.minimumContextScore,
      notificationFrequency: values.notificationFrequency,
      notificationChannel: values.notificationChannel,
      notificationEmail: email,
      filters: buildFiltersFromStore(),
    });

    if (!values.isActive) {
      updateMonitor(created.id, { isActive: false });
    }

    toast.success(`Monitor “${created.name}” opgeslagen`);
    notifyMonitorSaved(created, true);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {monitor ? "Monitor bewerken" : "Nieuwe monitor"}
          </DialogTitle>
          <DialogDescription>
            Ontvang meldingen wanneer nieuwe documenten matchen op deze
            zoekopdracht.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
          <div className="space-y-1.5">
            <Label htmlFor="monitor-name">Naam</Label>
            <Input
              id="monitor-name"
              placeholder="Bijv. Biodiversiteit LVVN"
              {...form.register("name")}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-red-600">
                {form.formState.errors.name.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="monitor-query">Zoekopdracht</Label>
            <Textarea
              id="monitor-query"
              rows={4}
              {...form.register("query")}
            />
            {form.formState.errors.query && (
              <p className="text-xs text-red-600">
                {form.formState.errors.query.message}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Huidige filters
            </p>
            <p className="mt-1 text-xs text-slate-500">{filtersSummary}</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="monitor-score">Minimale contextscore</Label>
            <Input
              id="monitor-score"
              type="number"
              min={0}
              max={100}
              {...form.register("minimumContextScore", { valueAsNumber: true })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Meldingsfrequentie</Label>
              <Select
                value={form.watch("notificationFrequency")}
                onValueChange={(value) =>
                  form.setValue(
                    "notificationFrequency",
                    value as NotificationFrequency,
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FREQUENCY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Kanaal</Label>
              <Select
                value={form.watch("notificationChannel")}
                onValueChange={(value) =>
                  form.setValue(
                    "notificationChannel",
                    value as NotificationChannel,
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNEL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="monitor-email">E-mail voor meldingen</Label>
            <Input
              id="monitor-email"
              type="email"
              placeholder="naam@organisatie.nl"
              {...form.register("email")}
            />
            {form.formState.errors.email && (
              <p className="text-xs text-red-600">
                {form.formState.errors.email.message}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-800">Actief</p>
              <p className="text-xs text-slate-500">
                Gepauzeerde monitors zoeken niet mee
              </p>
            </div>
            <Switch
              checked={form.watch("isActive")}
              onCheckedChange={(checked) => form.setValue("isActive", checked)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Annuleren
            </Button>
            <Button type="submit">
              {monitor ? "Opslaan" : "Monitor aanmaken"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
