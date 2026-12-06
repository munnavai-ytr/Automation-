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
    <div className="flex h-full flex-col bg-[#0a0f1a]/90">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5">
        <Button
          size="sm"
          onClick={onNewChat}
          loading={creating}
          className="flex-1 justify-center"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New chat</span>
        </Button>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close chat list"
            className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {loading ? (
          <div className="space-y-2 p-1.5" aria-label="Loading chats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div className="px-3 py-8 text-center space-y-2">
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
                  className="flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/[0.1] p-2"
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
                    className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void submitRename(task.id)}
                    disabled={savingRename}
                    aria-label="Save chat name"
                    className="rounded-md p-1 text-emerald-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditing}
                    disabled={savingRename}
                    aria-label="Cancel rename"
                    className="rounded-md p-1 text-slate-400 hover:bg-white/[0.08] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={task.id}
                className={cn(
                  'group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all duration-150',
                  isActive
                    ? 'border-white/[0.1] bg-white/[0.07] text-white'
                    : 'border-transparent text-slate-300 hover:bg-white/[0.04] hover:text-white'
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
                >
                  <p className="truncate text-xs font-medium">{task.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {formatTimeShort(task.last_message_at ?? task.updated_at)}
                  </p>
                </button>

                <div
                  className={cn(
                    'flex items-center gap-0.5 shrink-0 transition-opacity',
                    isActive
                      ? 'opacity-100'
                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => startEditing(task)}
                    aria-label={`Rename ${task.title}`}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task)}
                    aria-label={`Delete ${task.title}`}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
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
