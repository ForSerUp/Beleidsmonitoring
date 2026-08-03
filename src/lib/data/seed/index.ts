export { SEED_DOCUMENTS } from "./documents";
export { SEED_MONITORS } from "./monitors";
export { SEED_LISTS, SEED_LIST_DOCUMENTS } from "./lists";
export { SEED_NOTIFICATIONS, DEMO_USER } from "./notifications";

import { SEED_DOCUMENTS } from "./documents";
import { SEED_MONITORS } from "./monitors";
import { SEED_LISTS, SEED_LIST_DOCUMENTS } from "./lists";
import { SEED_NOTIFICATIONS, DEMO_USER } from "./notifications";
import type {
  Document,
  ListDocument,
  Monitor,
  Notification,
  SavedList,
  UserFeedback,
  UserProfile,
} from "@/lib/types";

export interface SeedSnapshot {
  documents: Document[];
  monitors: Monitor[];
  lists: SavedList[];
  listDocuments: ListDocument[];
  notifications: Notification[];
  user: UserProfile;
  feedback: UserFeedback[];
}

/** Deep-clone seed data for a mutable demo store. */
export function cloneSeedData(): SeedSnapshot {
  return {
    documents: structuredClone(SEED_DOCUMENTS),
    monitors: structuredClone(SEED_MONITORS),
    lists: structuredClone(SEED_LISTS),
    listDocuments: structuredClone(SEED_LIST_DOCUMENTS),
    notifications: structuredClone(SEED_NOTIFICATIONS),
    user: structuredClone(DEMO_USER),
    feedback: [],
  };
}

/** Empty catalog for guest live mode (no seed, sync fills documents). */
export function cloneGuestData(): SeedSnapshot {
  return {
    documents: [],
    monitors: [],
    lists: [],
    listDocuments: [],
    notifications: [],
    user: {
      id: "guest",
      fullName: "Gast",
      email: "",
      organisation: null,
      createdAt: new Date().toISOString(),
    },
    feedback: [],
  };
}
