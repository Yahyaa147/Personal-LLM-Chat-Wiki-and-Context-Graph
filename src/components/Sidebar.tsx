import { Archive, BarChart3, BrainCircuit, Database, History, Network, Search, Settings, Sparkles, Star, Upload } from "lucide-react";
import clsx from "clsx";

export type ViewKey = "import" | "imports" | "ask" | "graph" | "ml" | "conversations" | "favorites" | "search" | "stats" | "settings";

type SidebarProps = {
  activeView: ViewKey;
  conversationCount: number;
  onNavigate: (view: ViewKey) => void;
};

const items = [
  { key: "import", label: "Import", icon: Upload },
  { key: "imports", label: "Imports", icon: History },
  { key: "ask", label: "Ask", icon: BrainCircuit },
  { key: "graph", label: "Graph", icon: Network },
  { key: "ml", label: "ML Topics", icon: Sparkles },
  { key: "conversations", label: "Conversations", icon: Archive },
  { key: "favorites", label: "Favorites", icon: Star },
  { key: "search", label: "Search", icon: Search },
  { key: "stats", label: "Stats", icon: BarChart3 },
  { key: "settings", label: "Settings", icon: Settings }
] satisfies { key: ViewKey; label: string; icon: typeof Upload }[];

export function Sidebar({ activeView, conversationCount, onNavigate }: SidebarProps) {
  return (
    <aside className="flex h-screen w-72 shrink-0 flex-col border-r border-line bg-white px-4 py-5">
      <div className="flex items-center gap-3 px-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink text-white">
          <Database size={19} aria-hidden="true" />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-wide">Context Graph</p>
          <p className="text-xs text-slate-500">Local chat archive</p>
        </div>
      </div>

      <nav className="mt-8 space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.key === activeView;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              className={clsx(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition",
                isActive
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
              )}
            >
              <Icon size={18} aria-hidden="true" />
              <span className="min-w-0 flex-1">{item.label}</span>
              {item.key === "conversations" && conversationCount > 0 ? (
                <span
                  className={clsx(
                    "rounded-full px-2 py-0.5 text-xs",
                    isActive ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500"
                  )}
                >
                  {conversationCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto rounded-lg border border-line bg-mist p-3 text-xs leading-5 text-slate-600">
        <p className="font-medium text-slate-800">Local-first</p>
        <p>Imports are stored on this device only.</p>
      </div>
    </aside>
  );
}
