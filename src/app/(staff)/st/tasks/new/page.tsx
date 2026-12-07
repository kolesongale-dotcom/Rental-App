import type { Metadata } from "next";
import { Home } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { taskFormDeps } from "@/server/st/tasks";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { NewTaskForm } from "@/components/st/ops-widgets";
import { EmptyState, PageBody, PageHeader, Section } from "@/components/st/ui";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "tasks.manage")) return <NoAccess />;
  const deps = await taskFormDeps(ctx);
  const wanted = (await searchParams).unit;
  const initial = deps.units.find((u) => u.id === wanted)?.id ?? (deps.units.length === 1 ? deps.units[0].id : "");
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Tasks", href: "/st/tasks" }, { title: "New" }]} />
      <PageHeader back={{ href: "/st/tasks", label: "Tasks" }} title="New task" description="Work on a short-term unit: an extra clean, an inspection, a repair." />
      <PageBody>
        {deps.units.length ? (
          <NewTaskForm units={deps.units} assignees={deps.assignees} today={deps.today} initialUnit={initial} />
        ) : (
          <Section><EmptyState icon={Home} title="No short-term units" description="You don't have access to any short-term units." /></Section>
        )}
      </PageBody>
    </>
  );
}
