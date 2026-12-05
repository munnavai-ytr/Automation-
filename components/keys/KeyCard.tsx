"use client";

import { useState } from "react";
import { StatusDot } from "@/components/ui/StatusDot";
import { PROVIDER_LABELS } from "@/lib/ai/providers";
import { timeAgo } from "@/lib/utils";
import { Trash2, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import type { ApiKeyRow } from "@/types/database";

export function KeyCard({
  keyRow,
  onDeleted,
  onToggleActive,
  onTestOne,
  testing,
}: {
  keyRow: ApiKeyRow;
  onDeleted: () => void;
  onToggleActive: (active: boolean) => void;
  onTestOne: () => void;
  testing: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    if (!confirm(`Delete this ${PROVIDER_LABELS[keyRow.provider]} key?`)) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/keys/${keyRow.id}`, { method: "DELETE" });
      if (res.ok) onDeleted();
    } finally {
      setDeleting(false);
    }
  }

  const statusCounts = keyRow.selected_models.reduce(
    (acc, model) => {
      const status = keyRow.model_status?.[model]?.status ?? "untested";
      acc[status] = (acc[status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  return (
    <div className="card overflow-hidden">
      <div className="p-4 flex items-center gap-3">
        <StatusDot
          status={
            keyRow.last_test_status === "ok"
              ? "ok"
              : keyRow.last_test_status === "error"
              ? "error"
              : "untested"
          }
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-text-primary truncate">
              {keyRow.label || PROVIDER_LABELS[keyRow.provider]}
            </span>
            <span className="badge-muted text-[10px] px-2 py-0.5">
              {PROVIDER_LABELS[keyRow.provider]}
            </span>
            {!keyRow.is_active && (
              <span className="badge-muted text-[10px] px-2 py-0.5">
                paused
              </span>
            )}
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            {keyRow.selected_models.length} model
            {keyRow.selected_models.length !== 1 ? "s" : ""}
            {statusCounts.ok ? ` · ${statusCounts.ok} ok` : ""}
            {statusCounts.error ? ` · ${statusCounts.error} failing` : ""}
            {keyRow.last_tested_at ? ` · tested ${timeAgo(keyRow.last_tested_at)}` : " · never tested"}
          </p>
        </div>

        <button
          onClick={onTestOne}
          disabled={testing}
          className="btn-ghost text-xs"
        >
          {testing ? <Loader2 size={14} className="animate-spin" /> : "Test"}
        </button>

        <button
          onClick={() => onToggleActive(!keyRow.is_active)}
          className="btn-ghost text-xs"
        >
          {keyRow.is_active ? "Pause" : "Resume"}
        </button>

        <button
          onClick={handleDelete}
          disabled={deleting}
          className="p-2 text-text-muted hover:text-danger rounded-lg hover:bg-danger/10 transition-colors"
        >
          <Trash2 size={15} />
        </button>

        <button
          onClick={() => setExpanded(!expanded)}
          className="p-2 text-text-muted hover:text-text-primary rounded-lg hover:bg-bg-overlay transition-colors"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {expanded && (
        <div className="px-4 pb-4 border-t border-border-subtle pt-3">
          <div className="space-y-1.5">
            {keyRow.selected_models.map((model) => {
              const status = keyRow.model_status?.[model];
              return (
                <div
                  key={model}
                  className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-bg-overlay"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusDot
                      status={
                        status?.status === "ok"
                          ? "ok"
                          : status?.status === "error"
                          ? "error"
                          : "untested"
                      }
                    />
                    <span className="text-xs font-mono text-text-secondary truncate">
                      {model}
                    </span>
                  </div>
                  {status?.status === "error" && (
                    <span className="text-xs text-danger truncate max-w-xs" title={status.error ?? ""}>
                      {status.error}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
