import type { Tone } from "./ui";
import type { AgreementStatusValue, DepositStatusValue, TaskStatusValue } from "@/lib/stays/ops";

export const AGREEMENT_TONE: Record<AgreementStatusValue, Tone> = { pending: "warning", signed: "success", void: "neutral" };
export const DEPOSIT_TONE: Record<DepositStatusValue, Tone> = { expected: "warning", received: "info", released: "success", partially_kept: "danger", kept: "danger", cancelled: "neutral" };
export const TASK_TONE: Record<TaskStatusValue, Tone> = { open: "warning", in_progress: "info", done: "success", cancelled: "neutral" };
