export const languages = ["pt", "en"] as const;

export type Language = (typeof languages)[number];

export const intentionStatuses = ["published", "archived"] as const;

export type IntentionStatus = (typeof intentionStatuses)[number];

export const archivedAfterDays = 180;

export const intentionTextLength = { min: 10, max: 1000 } as const;
