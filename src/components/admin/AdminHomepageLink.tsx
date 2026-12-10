import { Link } from "@tanstack/react-router";
import { Home } from "lucide-react";

export function AdminHomepageLink() {
  return <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-foreground hover:text-primary"><Home className="h-4 w-4" /> Homepage</Link>;
}
