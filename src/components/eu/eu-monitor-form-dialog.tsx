"use client";

import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { createNotification } from "@/lib/data/repository";
import {
  EU_DEFAULT_CONTEXT_SCORE,
  EU_NOTIFICATION_EVENT_LABELS,
  EU_NOTIFICATION_EVENTS,
} from "@/lib/eu/constants";
import { createEuMonitor, updateEuMonitor } from "@/lib/eu/store";
import { notifyByEmail } from "@/lib/notifications/client";
import type {
  EuNotificationEvent,
  Monitor,
  NotificationChannel,
  NotificationFrequency,
} from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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

type EuMonitorFormValues = {
  name: string;
  query: string;
  minimumContextScore: number;
  notificationFrequency: "direct" | "daily" | "weekly" | "none";
  notificationChannel: "email" | "in_app" | "both";
  email?: string;
  isActive: boolean;
};

const FREQUENCY_OPTIONS: Array<{ value: NotificationFrequency; label: string }> = [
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

export function EuMonitorFormDialog({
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
  const storeQuery = useEuDashboardStore((s) => s.query);
  const minimumContextScore = useEuDashboardStore((s) => s.minimumContextScore);
  const institutions = useEuDashboardStore((s) => s.institutions);
  const documentTypes = useEuDashboardStore((s) => s.documentTypes);
  const policyAreas = useEuDashboardStore((s) => s.policyAreas);
  const euSources = useEuDashboardStore((s) => s.euSources);
  const legislativeStages = useEuDashboardStore((s) => s.legislativeStages);
  const procedureTypes = useEuDashboardStore((s) => s.procedureTypes);
  const euStatuses = useEuDashboardStore((s) => s.euStatuses);
  const committees = useEuDashboardStore((s) => s.committees);

  const form = useForm<EuMonitorFormValues>({
    resolver: zodResolver(monitorSchema) as never,
    defaultValues: {
      name: "",
      query: defaultQuery ?? storeQuery,
      minimumContextScore: EU_DEFAULT_CONTEXT_SCORE,
      notificationFrequency: "daily",
      notificationChannel: "both",
      email: "demo@beleidsmonitor.nl",
      isActive: true,
    },
  });

  const eventState = useForm<{ events: EuNotificationEvent[] }>({
    defaultValues: { events: monitor?.notificationEventTypes ?? [] },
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
      eventState.reset({ events: monitor.notificationEventTypes ?? [] });
    } else {
      form.reset({
        name: "",
        query: defaultQuery ?? storeQuery,
        minimumContextScore,
        notificationFrequency: "daily",
        notificationChannel: "both",
        email: "demo@beleidsmonitor.nl",
        isActive: true,
      });
      eventState.reset({ events: [] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultQuery, monitor, open]);

  const filtersSummary = useMemo(() => {
    const parts: string[] = [];
    if (institutions.length) parts.push(`${institutions.length} instelling(en)`);
    if (documentTypes.length) parts.push(`${documentTypes.length} documenttype(s)`);
    if (policyAreas.length) parts.push(`${policyAreas.length} beleidsgebied(en)`);
    if (euSources.length) parts.push(`${euSources.length} bron(nen)`);
    if (legislativeStages.length) parts.push(`${legislativeStages.length} wetgevingsfase(n)`);
    if (procedureTypes.length) parts.push(`${procedureTypes.length} proceduretype(s)`);
    if (euStatuses.length) parts.push(`${euStatuses.length} status(sen)`);
    if (committees.length) parts.push(`${committees.length} commissie(s)`);
    return parts.length > 0 ? parts.join(" · ") : "Geen extra filters — alle EU-contexten";
  }, [
    committees,
    documentTypes,
    euSources,
    euStatuses,
    institutions,
    legislativeStages,
    policyAreas,
    procedureTypes,
  ]);

  function buildFiltersFromStore() {
    return [
      ...institutions.map((value) => ({ filterType: "organisation" as const, filterValue: value })),
      ...documentTypes.map((value) => ({ filterType: "document_type" as const, filterValue: value })),
      ...policyAreas.map((value) => ({ filterType: "topic" as const, filterValue: value })),
      ...committees.map((value) => ({ filterType: "committee" as const, filterValue: value })),
      ...euSources.map((value) => ({ filterType: "eu_source" as const, filterValue: value })),
      ...legislativeStages.map((value) => ({ filterType: "legislative_stage" as const, filterValue: value })),
      ...procedureTypes.map((value) => ({ filterType: "procedure_type" as const, filterValue: value })),
      ...euStatuses.map((value) => ({ filterType: "eu_status" as const, filterValue: value })),
    ];
  }

  function notifyMonitorSaved(savedMonitor: Monitor, isNew: boolean) {
    createNotification({
      monitorId: savedMonitor.id,
      type: "system",
      title: isNew
        ? `EU-monitor aangemaakt: ${savedMonitor.name}`
        : `EU-monitor bijgewerkt: ${savedMonitor.name}`,
      message: `Meldingsfrequentie: ${savedMonitor.notificationFrequency}. Kanaal: ${savedMonitor.notificationChannel}.`,
    });

    if (
      savedMonitor.notificationEmail &&
      (savedMonitor.notificationChannel === "email" || savedMonitor.notificationChannel === "both")
    ) {
      void notifyByEmail({
        to: savedMonitor.notificationEmail,
        subject: `Beleidsmonitor EU: monitor "${savedMonitor.name}" ${isNew ? "aangemaakt" : "bijgewerkt"}`,
        message: `Uw Europese monitor "${savedMonitor.name}" is ${isNew ? "aangemaakt" : "bijgewerkt"}.\n\nZoekopdracht: ${savedMonitor.query}`,
      }).then((result) => {
        if (result.simulated) {
          toast.message("E-mailbevestiging gesimuleerd (geen RESEND_API_KEY/SMTP ingesteld).");
        }
      });
    }
  }

  function onSubmit(values: EuMonitorFormValues) {
    const email = values.email && values.email.length > 0 ? values.email : null;
    const events = eventState.getValues("events");

    if (monitor) {
      const updated = updateEuMonitor(monitor.id, {
        name: values.name,
        query: values.query,
        minimumContextScore: values.minimumContextScore,
        notificationFrequency: values.notificationFrequency,
        notificationChannel: values.notificationChannel,
        notificationEmail: email,
        isActive: values.isActive,
        notificationEventTypes: events,
        filters: buildFiltersFromStore().map((f, i) => ({
          id: `${monitor.id}-f-${i}`,
          monitorId: monitor.id,
          filterType: f.filterType,
          filterValue: f.filterValue,
        })),
      });
      if (updated) {
        toast.success("EU-monitor bijgewerkt");
        notifyMonitorSaved(updated, false);
        onOpenChange(false);
      } else {
        toast.error("Bijwerken mislukt");
      }
      return;
    }

    const created = createEuMonitor({
      name: values.name,
      query: values.query,
      minimumContextScore: values.minimumContextScore,
      notificationFrequency: values.notificationFrequency,
      notificationChannel: values.notificationChannel,
      notificationEmail: email,
      notificationEventTypes: events,
      filters: buildFiltersFromStore(),
    });

    if (!values.isActive) {
      updateEuMonitor(created.id, { isActive: false });
    }

    toast.success(`EU-monitor "${created.name}" opgeslagen`);
    notifyMonitorSaved(created, true);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>{monitor ? "EU-monitor bewerken" : "Nieuwe EU-monitor"}</DialogTitle>
            <Badge className="border-0 bg-indigo-600 text-white">Europese Unie</Badge>
          </div>
          <DialogDescription>
            Ontvang meldingen wanneer nieuwe Europese documenten of dossierontwikkelingen
            matchen op deze zoekopdracht en EU-filters.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
          <div className="space-y-1.5">
            <Label htmlFor="eu-monitor-name">Naam</Label>
            <Input id="eu-monitor-name" placeholder="Bijv. CSDDD & ketenverantwoordelijkheid" {...form.register("name")} />
            {form.formState.errors.name && (
              <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="eu-monitor-query">Zoekopdracht</Label>
            <Textarea id="eu-monitor-query" rows={4} {...form.register("query")} />
            {form.formState.errors.query && (
              <p className="text-xs text-red-600">{form.formState.errors.query.message}</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-xs font-semibold text-slate-700">Huidige EU-filters</p>
            <p className="mt-1 text-xs text-slate-500">{filtersSummary}</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="eu-monitor-score">Minimale contextscore</Label>
            <Input
              id="eu-monitor-score"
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
                onValueChange={(value) => form.setValue("notificationFrequency", value as NotificationFrequency)}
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
                onValueChange={(value) => form.setValue("notificationChannel", value as NotificationChannel)}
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
            <Label htmlFor="eu-monitor-email">E-mail voor meldingen</Label>
            <Input id="eu-monitor-email" type="email" placeholder="naam@organisatie.nl" {...form.register("email")} />
          </div>

          <div className="space-y-1.5">
            <Label>EU-gebeurtenissen voor meldingen</Label>
            <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2.5 sm:grid-cols-2">
              {EU_NOTIFICATION_EVENTS.map((eventType) => (
                <label key={eventType} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={eventState.watch("events").includes(eventType)}
                    onCheckedChange={(checked) => {
                      const current = eventState.getValues("events");
                      eventState.setValue(
                        "events",
                        checked
                          ? [...current, eventType]
                          : current.filter((e) => e !== eventType),
                      );
                    }}
                  />
                  <span className="text-xs text-slate-700">{EU_NOTIFICATION_EVENT_LABELS[eventType]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-800">Actief</p>
              <p className="text-xs text-slate-500">Gepauzeerde monitors zoeken niet mee</p>
            </div>
            <Switch checked={form.watch("isActive")} onCheckedChange={(checked) => form.setValue("isActive", checked)} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuleren
            </Button>
            <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700">
              {monitor ? "Opslaan" : "EU-monitor aanmaken"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
