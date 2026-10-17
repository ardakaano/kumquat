import { cn } from "@/lib/utils";

export function Bar({ value, className, tone = "primary", label }: { value: number; className?: string; tone?: "primary" | "success" | "warning"; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label} className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", tone === "primary" && "bg-primary", tone === "success" && "bg-success", tone === "warning" && "bg-warning")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
