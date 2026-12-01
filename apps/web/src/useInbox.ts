import { randomIncoming } from "@inbox/adapters";
import type { Conversation, InboxFilter, InboxStats } from "@inbox/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Container, createContainer, seedIfEmpty } from "./services/container";
import type { Settings } from "./services/settings";

export function useInbox(settings: Settings) {
  const container: Container = useMemo(() => createContainer(settings), [settings]);
  const [filter, setFilter] = useState<InboxFilter>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stats, setStats] = useState<InboxStats | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [busy, setBusy] = useState<"suggest" | "send" | "simulate" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => container.onAiError(setToast), [container]);

  const refresh = useCallback(async () => {
    const [list, s] = await Promise.all([
      container.list.execute(filter),
      container.stats.execute(),
    ]);
    setConversations(list);
    setStats(s);
    setSelected(selectedId ? await container.repo.findById(selectedId) : null);
  }, [container, filter, selectedId]);

  useEffect(() => {
    seedIfEmpty(container).then(refresh);
  }, [container, refresh]);

  const open = useCallback(
    async (id: string | null) => {
      setSelectedId(id);
      if (id) {
        const c = await container.repo.findById(id);
        if (c && c.unreadCount > 0) {
          c.markRead();
          await container.repo.save(c);
        }
      }
    },
    [container],
  );

  const run = useCallback(
    async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
      setBusy(kind);
      try {
        await fn();
      } catch (e) {
        setToast((e as Error).message);
      } finally {
        setBusy(null);
        await refresh();
      }
    },
    [refresh],
  );

  return {
    aiLabel: container.aiLabel,
    conversations,
    stats,
    filter,
    setFilter,
    selected,
    open,
    busy,
    toast,
    clearToast: () => setToast(null),
    suggest: (id: string) =>
      run("suggest", () => container.suggest.execute({ conversationId: id })),
    send: (id: string, text: string) =>
      run("send", () => container.reply.execute({ conversationId: id, text })),
    simulate: () =>
      run("simulate", async () => {
        const r = await container.receive.execute(randomIncoming());
        setToast(
          `Tin mới từ ${r.conversation.customer.displayName} → ${r.conversation.classification?.category ?? "chưa phân loại"}`,
        );
      }),
    resetDemo: async () => {
      container.repo.clear();
      setSelectedId(null);
      await seedIfEmpty(container);
      await refresh();
    },
  };
}
