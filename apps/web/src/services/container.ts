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
import type { Settings } from "./settings";

export interface Container {
  repo: ConversationRepository & { clear(): void };
  receive: ReceiveIncomingMessage;
  suggest: GenerateReplySuggestions;
  reply: SendReply;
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
  return {
    repo,
    receive: new ReceiveIncomingMessage(repo, classifier, clock, ids),
    suggest: new GenerateReplySuggestions(repo, suggester, settings.businessContext || undefined),
    reply: new SendReply(repo, new MockChannelGateway(), clock, ids),
    list: new ListInbox(repo),
    stats: new GetInboxStats(repo),
    aiLabel,
    onAiError: (cb) => {
      errorListener = cb;
    },
  };
}

/** Seed demo data once, classified with the offline rules so first paint is instant. */
export async function seedIfEmpty(c: Container) {
  if ((await c.repo.list()).length > 0) return;
  const seeder = new ReceiveIncomingMessage(
    c.repo,
    new RuleBasedClassifier(),
    new SystemClock(),
    new RandomIds(),
  );
  for (const m of seedMessages()) await seeder.execute(m);
}
