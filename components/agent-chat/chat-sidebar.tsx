'use client';

import * as React from 'react';
import { Check, MessageSquare, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { TaskRecord } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import { formatTimeShort } from '@/components/keys-models/provider-meta';

export interface ChatSidebarProps {
  tasks: TaskRecord[];
  loading: boolean;
  activeTaskId: string | null;
  creating: boolean;
  onSelectTask: (taskId: string) => void;
  onNewChat: () => void;
  onRenameTask: (taskId: string, newTitle: string) => Promise<boolean>;
  onDeleteTask: (task: TaskRecord) => void;
  onCloseMobile?: () => void;
}

export function ChatSidebar({
  tasks,
  loading,
  activeTaskId,
  creating,
  onSelectTask,
  onNewChat,
  onRenameTask,
  onDeleteTask,
  onCloseMobile,
}: ChatSidebarProps) {
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draftTitle, setDraftTitle] = React.useState('');
  const [savingRename, setSavingRename] = React.useState(false);

  function startEditing(task: TaskRecord) {
    setEditingId(task.id);
    setDraftTitle(task.title);
  }

  function cancelEditing() {
    setEditingId(null);
    setDraftTitle('');
  }

  async function submitRename(taskId: string) {
    const trimmed = draftTitle.trim();
    if (!trimmed || savingRename) {
      cancelEditing();
      return;
    }
    setSavingRename(true);
    const ok = await onRenameTask(taskId, trimmed);
    setSavingRename(false);
    if (ok) {
      setEditingId(null);
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#0a0f1a]/95">
      <div className="flex items-center justify-between gap-2.5 border-b border-white/[0.07] px-3.5 py-3">
        <Button
          size="sm"
          onClick={onNewChat}
          loading={creating}
          className="h-10 flex-1 justify-center rounded-xl"
        >
          <Plus className="h-4 w-4" />
          <span>New chat</span>
        </Button>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close chat list"
            className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-1.5">
        {loading ? (
          <div className="space-y-2 p-1" aria-label="Loading chats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-2.5">
            <MessageSquare className="mx-auto h-5 w-5 text-slate-500" />
            <p className="text-xs text-slate-400 leading-relaxed">
              No chats yet. Start a new conversation to test model failover.
            </p>
          </div>
        ) : (
          tasks.map((task) => {
            const isActive = task.id === activeTaskId;
            const isEditing = editingId === task.id;

            if (isEditing) {
              return (
                <div
                  key={task.id}
                  className="flex min-h-[54px] items-center gap-1.5 rounded-xl border border-indigo-400/45 bg-indigo-500/[0.12] px-3 py-2"
                >
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void submitRename(task.id);
                      } else if (e.key === 'Escape') {
                        cancelEditing();
                      }
                    }}
                    maxLength={120}
                    autoFocus
                    disabled={savingRename}
                    aria-label="Rename chat"
                    className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-100 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void submitRename(task.id)}
                    disabled={savingRename}
                    aria-label="Save chat name"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-emerald-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditing}
                    disabled={savingRename}
                    aria-label="Cancel rename"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={task.id}
                className={cn(
                  'group flex min-h-[54px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-all duration-150',
                  isActive
                    ? 'border-indigo-400/30 bg-indigo-500/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'border-transparent text-slate-300 hover:bg-white/[0.045] hover:text-white'
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="min-w-0 flex-1 py-0.5 text-left cursor-pointer focus-visible:outline-none"
                >
                  <p
                    className={cn(
                      'truncate text-[13.5px] leading-snug',
                      isActive ? 'font-semibold text-white' : 'font-medium'
                    )}
                  >
                    {task.title}
                  </p>
                  <p
                    className={cn(
                      'mt-0.5 text-[11px] tabular-nums',
                      isActive ? 'text-indigo-200/75' : 'text-slate-500'
                    )}
                  >
                    {formatTimeShort(task.last_message_at ?? task.updated_at)}
                  </p>
                </button>

                <div
                  className={cn(
                    'flex items-center gap-0.5 shrink-0 transition-opacity',
                    isActive
                      ? 'opacity-100'
                      : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => startEditing(task)}
                    aria-label={`Rename ${task.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task)}
                    aria-label={`Delete ${task.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-500/15 hover:text-red-300 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
