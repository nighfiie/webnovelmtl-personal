import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AdminHomepageLink } from "@/components/admin/AdminHomepageLink";

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  return <><div className="sticky top-0 z-40 flex justify-end border-b border-border bg-card px-4 py-2"><AdminHomepageLink /></div><Outlet /></>;
}
