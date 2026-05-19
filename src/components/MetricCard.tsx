import clsx from "clsx";

type MetricCardProps = {
  label: string;
  value: string;
  actionLabel?: string;
  onClick?: () => void;
};

export function MetricCard({ actionLabel, label, onClick, value }: MetricCardProps) {
  const className = clsx(
    "rounded-lg border border-line bg-white p-3 text-left transition",
    onClick && "cursor-pointer hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
  );

  const content = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-950">{value}</p>
      {actionLabel ? <p className="mt-2 text-xs font-semibold text-slate-600">{actionLabel}</p> : null}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {content}
      </button>
    );
  }

  return (
    <div className={className}>
      {content}
    </div>
  );
}
