/** Labels and defaults for stay agreements, deposits and tasks (client-safe). */

export const AGREEMENT_STATUS_LABELS = { pending: "Not signed", signed: "Signed", void: "Void" } as const;
export type AgreementStatusValue = keyof typeof AGREEMENT_STATUS_LABELS;

export const DEPOSIT_STATUS_LABELS = { expected: "Expected", received: "Received", released: "Returned", partially_kept: "Partly kept", kept: "Kept", cancelled: "Not needed" } as const;
export type DepositStatusValue = keyof typeof DEPOSIT_STATUS_LABELS;

export const TASK_TYPE_LABELS = { turnover_clean: "Turnover clean", inspection: "Inspection", maintenance: "Maintenance", other: "Other" } as const;
export type TaskTypeValue = keyof typeof TASK_TYPE_LABELS;
export const TASK_STATUS_LABELS = { open: "To do", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;
export type TaskStatusValue = keyof typeof TASK_STATUS_LABELS;
export const TASK_PRIORITY_LABELS = { low: "Low", normal: "Normal", high: "High" } as const;
export type TaskPriorityValue = keyof typeof TASK_PRIORITY_LABELS;

export type ChecklistItem = { label: string; done: boolean };

/** The checklist every turnover clean starts with. Staff can tick, add or remove items per task. */
export const TURNOVER_CHECKLIST = [
  "Strip beds and start laundry",
  "Make beds with fresh linens",
  "Clean bathrooms and restock toiletries",
  "Clean kitchen, run dishwasher, empty fridge",
  "Vacuum and mop floors",
  "Take out trash and recycling",
  "Restock paper goods and coffee",
  "Check for damage or missing items",
  "Lock up and set the thermostat",
];

/**
 * Agreement wording used until the owner writes their own (Short-Term → Agreements).
 * Plain and general on purpose; it is not legal advice.
 */
export const DEFAULT_STAY_TERMS = `1. Use of the property. The guest may use the property for a private stay for the dates and number of guests above. No more people may stay overnight without the host's written approval.
2. Payment. The total is due by the payment due date in the confirmation. The host may cancel an unpaid booking after that date.
3. Security deposit. If a deposit is listed, it is refunded after check-out, less the cost of any damage, missing items, or extra cleaning beyond normal use. The host will explain any amount kept.
4. Care of the property. The guest will follow the house rules, keep the property in good condition, and report any damage or problem promptly.
5. Check-in and check-out. The guest will arrive and leave within the times above unless the host agrees otherwise in writing.
6. Access. The host or their staff may enter for urgent repairs or safety, with notice when possible.
7. Cancellation. Cancellations and refunds follow the cancellation policy below.
8. Liability. The guest is responsible for their guests and visitors. The host is not responsible for personal belongings left at the property.`;

export const taskDueText = (dueOn: string, dueTime: string | null, timeText: (s: string) => string, fmt: (s: string) => string) => `${fmt(dueOn)}${dueTime ? `, by ${timeText(dueTime)}` : ""}`;
