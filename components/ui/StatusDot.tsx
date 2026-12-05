import { cn } from "@/lib/utils";

export function StatusDot({
  status,
  pulse = false,
}: {
  status: "ok" | "error" | "untested" | "running";
  pulse?: boolean;
}) {
  const color = {
    ok: "bg-success",
    error: "bg-danger",
    untested: "bg-text-muted",
    running: "bg-info",
  }[status];

  return (
    <span className="relative inline-flex h-2 w-2">
      {pulse && (
        <span
          className={cn(
            "absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping",
            color
          )}
        />
      )}
      <span className={cn("relative inline-flex h-2 w-2 rounded-full", color)} />
    </span>
  );
}
