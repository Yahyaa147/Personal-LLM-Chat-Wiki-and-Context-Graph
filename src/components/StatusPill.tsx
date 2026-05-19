import clsx from "clsx";

type StatusPillProps = {
  tone?: "neutral" | "success" | "warning" | "danger";
  children: React.ReactNode;
};

export function StatusPill({ tone = "neutral", children }: StatusPillProps) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium",
        tone === "neutral" && "bg-slate-100 text-slate-600",
        tone === "success" && "bg-emerald-50 text-emerald-700",
        tone === "warning" && "bg-amber-50 text-amber-700",
        tone === "danger" && "bg-red-50 text-red-700"
      )}
    >
      {children}
    </span>
  );
}
