import type { Notification, UserProfile } from "@/lib/types";

export const DEMO_USER: UserProfile = {
  id: "demo-user",
  fullName: "Demo Gebruiker",
  email: "demo@beleidsmonitor.nl",
  organisation: "MVO Nederland",
  createdAt: "2025-08-01T10:00:00.000Z",
};

export const SEED_NOTIFICATIONS: Notification[] = [
  {
    id: "notif-001",
    userId: "demo-user",
    monitorId: "mon-001",
    type: "monitor_match",
    title: "Nieuwe match: Biodiversiteit",
    message:
      "Kamerbrief over voortgang natuurherstel en versterking van biodiversiteit scoort 86 op uw monitor Biodiversiteit.",
    status: "unread",
    sentAt: "2026-07-14T09:10:00.000Z",
    createdAt: "2026-07-14T09:10:00.000Z",
  },
  {
    id: "notif-002",
    userId: "demo-user",
    monitorId: "mon-003",
    type: "monitor_match",
    title: "Nieuwe match: Duurzaam inkopen",
    message:
      "Internetconsultatie ontwerpbesluit duurzaam inkopen biobased producten is relevant voor uw monitor.",
    status: "unread",
    sentAt: "2026-06-01T08:15:00.000Z",
    createdAt: "2026-06-01T08:15:00.000Z",
  },
  {
    id: "notif-003",
    userId: "demo-user",
    monitorId: "mon-002",
    type: "monitor_match",
    title: "Wekelijkse samenvatting: Circulaire economie",
    message:
      "Er zijn 2 nieuwe documenten gevonden die aansluiten bij uw monitor Circulaire economie.",
    status: "read",
    sentAt: "2026-07-27T08:05:00.000Z",
    createdAt: "2026-07-27T08:05:00.000Z",
  },
  {
    id: "notif-004",
    userId: "demo-user",
    monitorId: null,
    type: "system",
    title: "Welkom bij Beleidsmonitor",
    message:
      "U werkt in demonstratiemodus met voorbeelddata. Koppel later live bronnen via Instellingen.",
    status: "read",
    sentAt: "2025-08-01T10:05:00.000Z",
    createdAt: "2025-08-01T10:05:00.000Z",
  },
  {
    id: "notif-005",
    userId: "demo-user",
    monitorId: "mon-004",
    type: "monitor_match",
    title: "Nieuwe match: Europese duurzaamheidswetgeving",
    message:
      "Schriftelijke vragen over CSRD en CSDDD matchen met uw monitor Europese duurzaamheidswetgeving.",
    status: "unread",
    sentAt: "2026-03-03T09:30:00.000Z",
    createdAt: "2026-03-03T09:30:00.000Z",
  },
];
