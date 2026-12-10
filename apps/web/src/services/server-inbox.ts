import { Conversation, type ConversationRepository, type ConversationSnapshot } from "@inbox/core";

/**
 * Bridges the PWA to the server-side inbox (conversations that arrived through channel
 * webhooks such as Zalo OA). The server is the source of truth for channel conversations;
 * the local repo is a cache so the existing use cases (suggest, archive) keep working.
 */
export class ServerInbox {
  constructor(
    private readonly baseUrl: string,
    private readonly repo: ConversationRepository & { remove(id: string): void },
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  private url(path: string) {
    return `${this.baseUrl.replace(/\/$/, "")}/api${path}`;
  }

  private lastVersion: string | null = null;

  /** Cheap check (one small request); downloads conversations only when the server changed. */
  async poll(): Promise<number> {
    const res = await this.fetchImpl(this.url("/inbox/version"), { cache: "no-store" });
    if (!res.ok) return this.sync();
    const { version } = (await res.json()) as { version: string };
    if (version === this.lastVersion) return 0;
    const changed = await this.sync();
    this.lastVersion = version;
    return changed;
  }

  /** Pulls server conversations; returns how many were added or changed locally. */
  async sync(): Promise<number> {
    const res = await this.fetchImpl(this.url("/conversations"));
    if (!res.ok) throw new Error(`API ${res.status}`);
    const { conversations } = (await res.json()) as { conversations: ConversationSnapshot[] };
    let changed = 0;
    for (const s of conversations) {
      const local = await this.repo.findById(s.id);
      // Keep local state (read, suggestions) unless the server has a message we have not seen.
      if (local && s.messages.every((m) => local.hasMessage(m.id))) continue;
      await this.repo.save(Conversation.fromSnapshot(s));
      changed++;
    }
    // The server is the source of truth: drop demo/simulated chats cached on this device.
    const onServer = new Set(conversations.map((s) => s.id));
    for (const local of await this.repo.list()) {
      if (onServer.has(local.id)) continue;
      this.repo.remove(local.id);
      changed++;
    }
    return changed;
  }

  /** Sends through the server's channel gateway; null when the server does not own the thread. */
  async reply(conversationId: string, text: string): Promise<Conversation | null> {
    const res = await this.fetchImpl(
      this.url(`/conversations/${encodeURIComponent(conversationId)}/reply`),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      },
    );
    if (res.status === 404) return null;
    const body = (await res.json().catch(() => ({}))) as ConversationSnapshot & {
      message?: string;
    };
    if (!res.ok) throw new Error(body.message || `API ${res.status}`);
    const conversation = Conversation.fromSnapshot(body);
    await this.repo.save(conversation);
    return conversation;
  }

  /** Uploads a photo reply; null when the server does not own the thread (demo data). */
  async replyImage(conversationId: string, image: Blob): Promise<Conversation | null> {
    const form = new FormData();
    form.set("file", image, "photo.jpg");
    const res = await this.fetchImpl(
      this.url(`/conversations/${encodeURIComponent(conversationId)}/image`),
      { method: "POST", body: form },
    );
    if (res.status === 404) return null;
    const body = (await res.json().catch(() => ({}))) as ConversationSnapshot & {
      message?: string;
    };
    if (!res.ok) throw new Error(body.message || `API ${res.status}`);
    const conversation = Conversation.fromSnapshot(body);
    await this.repo.save(conversation);
    return conversation;
  }
}
