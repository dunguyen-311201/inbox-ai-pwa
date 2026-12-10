import {
  FallbackClassifier,
  FallbackSuggester,
  KeyValueConversationRepository,
  type KeyValueStore,
  MockChannelGateway,
  RandomIds,
  RuleBasedClassifier,
  SystemClock,
  seedMessages,
  TemplateReplySuggester,
} from "@inbox/adapters";
import {
  type Conversation,
  type ConversationRepository,
  GenerateReplySuggestions,
  GetInboxStats,
  ListInbox,
  type MessageClassifier,
  ReceiveIncomingMessage,
  type ReplySuggester,
  SendReply,
} from "@inbox/core";
import { HttpClassifier, HttpSuggester } from "./http-adapters";
import { ServerInbox } from "./server-inbox";
import type { Settings } from "./settings";

export interface Container {
  repo: ConversationRepository & { clear(): void };
  /** Server mode shows only real channel conversations: no demo seed data. */
  serverMode: boolean;
  receive: ReceiveIncomingMessage;
  suggest: GenerateReplySuggestions;
  reply: { execute(input: { conversationId: string; text: string }): Promise<Conversation> };
  /** Sends a photo through the server (server mode only). */
  replyImage?: (conversationId: string, image: Blob) => Promise<Conversation | null>;
  /** Pulls conversations from the server inbox (server mode); returns how many changed. */
  sync: () => Promise<number>;
  /** Cheap change check for near-realtime updates; 0 when nothing new. */
  poll: () => Promise<number>;
  list: ListInbox;
  stats: GetInboxStats;
  aiLabel: string;
  onAiError: (cb: (msg: string) => void) => void;
}

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

function browserStore(): KeyValueStore {
  try {
    localStorage.setItem("inbox-ai:probe", "1");
    return localStorage;
  } catch {
    return memoryStore();
  }
}

/** Composition root for the PWA: picks adapters for the selected AI mode. */
export function createContainer(
  settings: Settings,
  store: KeyValueStore = browserStore(),
): Container {
  let errorListener: (msg: string) => void = () => {};
  const onError = (err: unknown) =>
    errorListener(`AI lỗi, đã dùng chế độ dự phòng: ${(err as Error)?.message ?? err}`);

  const rules = new RuleBasedClassifier();
  const templates = new TemplateReplySuggester();
  let classifier: MessageClassifier = rules;
  let suggester: ReplySuggester = templates;
  let aiLabel = "Demo (luật + mẫu câu)";

  if (settings.mode === "server") {
    classifier = new FallbackClassifier(new HttpClassifier(settings.apiBaseUrl), rules, onError);
    suggester = new FallbackSuggester(new HttpSuggester(settings.apiBaseUrl), templates, onError);
    aiLabel = "Claude qua server";
  } else if (settings.mode === "claude-direct" && settings.apiKey) {
    // Lazy-load the Anthropic SDK (~500 kB) only for users who pick this mode.
    const claude = import("@inbox/adapters/claude").then((m) => {
      const client = m.createClaudeClient({ apiKey: settings.apiKey, browser: true });
      const opts = { model: settings.model };
      return {
        classifier: new m.ClaudeMessageClassifier(client, opts),
        suggester: new m.ClaudeReplySuggester(client, opts),
      };
    });
    const lazyClassifier: MessageClassifier = {
      classify: async (i) => (await claude).classifier.classify(i),
    };
    const lazySuggester: ReplySuggester = {
      suggest: async (i) => (await claude).suggester.suggest(i),
    };
    classifier = new FallbackClassifier(lazyClassifier, rules, onError);
    suggester = new FallbackSuggester(lazySuggester, templates, onError);
    aiLabel = `Claude trực tiếp · ${settings.model}`;
  }

  const repo = new KeyValueConversationRepository(store);
  const clock = new SystemClock();
  const ids = new RandomIds();
  const localReply = new SendReply(repo, new MockChannelGateway(), clock, ids);
  const server = settings.mode === "server" ? new ServerInbox(settings.apiBaseUrl, repo) : null;
  return {
    repo,
    receive: new ReceiveIncomingMessage(repo, classifier, clock, ids),
    suggest: new GenerateReplySuggestions(repo, suggester, settings.businessContext || undefined),
    // Server-owned conversations (Zalo…) are sent through the API; demo data stays local.
    reply: server
      ? {
          execute: async (i) =>
            (await server.reply(i.conversationId, i.text)) ?? localReply.execute(i),
        }
      : localReply,
    ...(server ? { replyImage: (id: string, image: Blob) => server.replyImage(id, image) } : {}),
    sync: server ? () => server.sync().catch(() => 0) : async () => 0,
    poll: server ? () => server.poll().catch(() => 0) : async () => 0,
    list: new ListInbox(repo),
    stats: new GetInboxStats(repo),
    aiLabel,
    serverMode: server !== null,
    onAiError: (cb) => {
      errorListener = cb;
    },
  };
}

/** Seed demo data once, classified with the offline rules so first paint is instant. */
export async function seedIfEmpty(c: Container) {
  if (c.serverMode || (await c.repo.list()).length > 0) return;
  const seeder = new ReceiveIncomingMessage(
    c.repo,
    new RuleBasedClassifier(),
    new SystemClock(),
    new RandomIds(),
  );
  for (const m of seedMessages()) await seeder.execute(m);
}
