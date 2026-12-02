import type { Message } from "@inbox/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** How long the bot "types" before its reply appears: longer answers take a bit longer. */
export const typingMs = (text: string) => Math.min(1500, 500 + text.length * 6);

/** Distance from the bottom (px) under which the reader counts as "following" the chat. */
const FOLLOW_PX = 120;

const isBot = (m: Message) => m.direction === "outbound" && m.sentBy === "bot";

const smooth = (): ScrollBehavior =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";

/**
 * Chat-app behaviour for messages that arrive while a conversation is open:
 * - history shows at once; new messages are marked `fresh` (slide-in animation);
 * - a new bot reply is held behind a short "typing…" indicator, one at a time, in order;
 * - the view follows new messages only if the reader is at the bottom (or just sent one);
 *   otherwise it counts them for a "N tin mới" button instead of yanking the scroll.
 */
export function useChatFeed(conversationId: string, messages: readonly Message[]) {
  const listRef = useRef<HTMLDivElement>(null);
  const known = useRef({ conversationId, ids: new Set(messages.map((m) => m.id)) });
  const initial = useRef(known.current.ids);
  const queue = useRef<Message[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const following = useRef(true);
  const shownCount = useRef(messages.length);
  const mounted = useRef(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [typing, setTyping] = useState(false);
  const [unseen, setUnseen] = useState(0);

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTo?.({ top: list.scrollHeight, behavior });
    following.current = true;
    setUnseen(0);
  }, []);

  const pump = useCallback(() => {
    if (timer.current) return;
    const next = queue.current.shift();
    if (!next) {
      setTyping(false);
      return;
    }
    setTyping(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHidden((prev) => {
        const s = new Set(prev);
        s.delete(next.id);
        return s;
      });
      pump();
    }, typingMs(next.text));
  }, []);

  const idsKey = messages.map((m) => m.id).join("|");

  // Layout effect: new bot replies are hidden before the browser paints them.
  useLayoutEffect(() => {
    const k = known.current;
    if (k.conversationId !== conversationId) {
      known.current = { conversationId, ids: new Set(messages.map((m) => m.id)) };
      initial.current = known.current.ids;
      queue.current = [];
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      following.current = true;
      shownCount.current = messages.length;
      setHidden(new Set());
      setTyping(false);
      setUnseen(0);
      const list = listRef.current;
      list?.scrollTo?.({ top: list.scrollHeight });
      return;
    }
    const added = messages.filter((m) => !k.ids.has(m.id));
    if (!added.length) return;
    for (const m of added) k.ids.add(m.id);
    const bots = added.filter(isBot);
    if (bots.length) {
      queue.current.push(...bots);
      setHidden((prev) => new Set([...prev, ...bots.map((m) => m.id)]));
      pump();
    }
  }, [conversationId, idsKey, pump]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const visible = messages.filter((m) => !hidden.has(m.id));
  const last = visible[visible.length - 1];

  // Follow (or count) whatever just became visible, including the typing indicator.
  useEffect(() => {
    const grew = visible.length - shownCount.current;
    shownCount.current = visible.length;
    const ownReply = grew > 0 && last?.direction === "outbound" && !last.sentBy;
    if (!mounted.current) {
      mounted.current = true;
      scrollToBottom("auto");
    } else if (following.current || ownReply) {
      scrollToBottom(smooth());
    } else if (grew > 0) {
      setUnseen((n) => n + grew);
    }
  }, [visible.length, typing, conversationId]);

  const onScroll = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    following.current = list.scrollHeight - list.scrollTop - list.clientHeight < FOLLOW_PX;
    if (following.current) setUnseen(0);
  }, []);

  return {
    listRef,
    visible,
    typing,
    unseen,
    isFresh: (id: string) => !initial.current.has(id),
    onScroll,
    jumpToLatest: () => scrollToBottom(smooth()),
  };
}
