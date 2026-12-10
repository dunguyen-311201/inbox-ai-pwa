import { randomIncoming } from "@inbox/adapters";
import {
  ArchiveConversation,
  type Conversation,
  type InboxFilter,
  type InboxStats,
} from "@inbox/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { compressImage } from "./services/compress-image";
import { type Container, createContainer, seedIfEmpty } from "./services/container";
import type { Settings } from "./services/settings";

export type View = "inbox" | "focus" | "pulse";

export function useInbox(settings: Settings) {
  const container: Container = useMemo(() => createContainer(settings), [settings]);
  const [filter, setFilter] = useState<InboxFilter>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [queue, setQueue] = useState<Conversation[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [stats, setStats] = useState<InboxStats | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [view, setView] = useState<View>("inbox");
  const [busy, setBusy] = useState<"suggest" | "send" | "simulate" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => container.onAiError(setToast), [container]);

  const refresh = useCallback(async () => {
    const [list, open, s] = await Promise.all([
      container.list.execute(filter),
      container.list.execute({ status: "open" }),
      container.stats.execute(),
    ]);
    setConversations(list);
    setStats(s);
    // Keep the focus queue stable while the user swipes; only add new arrivals at the end.
    setQueue((prev) => {
      const fresh = open.filter((c) => c.classification?.category !== "spam");
      if (prev.length === 0) return fresh;
      const byId = new Map(fresh.map((c) => [c.id, c]));
      const kept = prev.map((c) => byId.get(c.id) ?? c);
      const added = fresh.filter((c) => !prev.some((p) => p.id === c.id));
      return [...kept, ...added];
    });
    setSelected(selectedId ? await container.repo.findById(selectedId) : null);
  }, [container, filter, selectedId]);

  useEffect(() => {
    // Server mode: only real conversations (sync also drops demo chats cached on this device).
    // Demo mode: seed sample chats when the inbox is empty.
    container
      .sync()
      .then(() => seedIfEmpty(container))
      .then(refresh);
  }, [container, refresh]);

  // Server mode: near-realtime. A tiny version check every 3 s while the app is visible,
  // and immediately when the user comes back to the tab/app.
  useEffect(() => {
    if (settings.mode !== "server") return;
    let running = false;
    const tick = async () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      try {
        if ((await container.poll()) > 0) await refresh();
      } finally {
        running = false;
      }
    };
    const t = setInterval(tick, 3_000);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [container, refresh, settings.mode]);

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

  const startFocus = () => {
    setQueue([]);
    setQueueIndex(0);
    setView("focus");
    setSelectedId(null);
    void refresh();
  };

  return {
    aiLabel: container.aiLabel,
    conversations,
    queue,
    queueIndex,
    setQueueIndex,
    stats,
    filter,
    setFilter,
    selected,
    open,
    view,
    setView,
    startFocus,
    busy,
    toast,
    clearToast: () => setToast(null),
    suggest: (id: string) =>
      run("suggest", () => container.suggest.execute({ conversationId: id })),
    send: (id: string, text: string) =>
      run("send", () => container.reply.execute({ conversationId: id, text })),
    /** Undefined when photos cannot be sent (demo mode). */
    sendImage: container.replyImage
      ? (id: string, file: File) =>
          run("send", async () => {
            const image = await compressImage(file);
            const sent = await container.replyImage?.(id, image);
            if (!sent) throw new Error("Hội thoại demo không gửi được ảnh.");
          })
      : undefined,
    sendAndNext: (id: string, text: string) =>
      run("send", async () => {
        await container.reply.execute({ conversationId: id, text });
        setToast("Đã gửi ✓");
        setQueueIndex((i) => i + 1);
      }),
    archive: (id: string) =>
      run("send", async () => {
        await new ArchiveConversation(container.repo).execute({ conversationId: id });
        setQueue((q) => q.filter((c) => c.id !== id));
      }),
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
      setQueue([]);
      await container.sync();
      await seedIfEmpty(container);
      await refresh();
    },
  };
}
