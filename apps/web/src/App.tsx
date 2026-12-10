import { useEffect, useState } from "react";
import { ChatbotSheet } from "./components/ChatbotSheet";
import { ConversationList, WaitingRow } from "./components/ConversationList";
import { ConversationView } from "./components/ConversationView";
import { Filters } from "./components/Filters";
import { FocusView } from "./components/FocusView";
import { Icon } from "./components/Icons";
import { SettingsSheet } from "./components/SettingsSheet";
import { PulseView, StatsBar } from "./components/StatsBar";
import {
  DEFAULT_SETTINGS,
  detectServer,
  loadSettings,
  type Settings,
  saveSettings,
} from "./services/settings";
import { useInbox } from "./useInbox";

export function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings() ?? DEFAULT_SETTINGS);
  const [serverAi, setServerAi] = useState<boolean | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showChatbot, setShowChatbot] = useState(false);
  const inbox = useInbox(settings);

  // First run: if the deployed API has an AI key or a real inbox (Zalo…), switch to server mode.
  useEffect(() => {
    detectServer(settings.apiBaseUrl).then((h) => {
      setServerAi(h ? h.ai : null);
      if ((h?.ai || h?.inbox === "redis") && !loadSettings()) {
        const next = { ...settings, mode: "server" as const };
        setSettings(next);
        saveSettings(next);
      }
    });
  }, [settings]);

  useEffect(() => {
    if (!inbox.toast) return;
    const t = setTimeout(inbox.clearToast, 3500);
    return () => clearTimeout(t);
  }, [inbox.toast, inbox.clearToast]);

  const selected = inbox.selected;
  const waitingCount = inbox.queue.length;

  return (
    <div className={`app view-${inbox.view} ${selected ? "has-detail" : ""}`}>
      <aside className="pane-list">
        {inbox.view === "pulse" ? (
          <PulseView stats={inbox.stats} onFocus={inbox.startFocus} />
        ) : (
          <>
            <header className="topbar">
              <div>
                <span className="eyebrow">Inbox AI</span>
                <h1>Hộp thư</h1>
              </div>
              <button
                type="button"
                className={`ai-pill mode-${settings.mode}`}
                onClick={() => setShowSettings(true)}
                aria-label={`Chế độ AI: ${inbox.aiLabel}. Mở cài đặt`}
              >
                <Icon.Sparkle size={14} />
                <span>{inbox.aiLabel}</span>
              </button>
            </header>
            <StatsBar stats={inbox.stats} />
            <WaitingRow
              conversations={inbox.conversations}
              onOpen={inbox.open}
              onFocus={inbox.startFocus}
            />
            <Filters filter={inbox.filter} stats={inbox.stats} onChange={inbox.setFilter} />
            <ConversationList
              conversations={inbox.conversations}
              selectedId={selected?.id}
              onOpen={inbox.open}
            />
          </>
        )}
        <div className="fab-row">
          {settings.mode !== "server" && (
            <button
              type="button"
              className="fab ghost-fab"
              onClick={inbox.simulate}
              disabled={inbox.busy === "simulate"}
              aria-label="Mô phỏng tin nhắn mới"
            >
              <Icon.Plus />
              <span>{inbox.busy === "simulate" ? "Đang phân loại…" : "Mô phỏng tin"}</span>
            </button>
          )}
          {waitingCount > 0 && (
            <button type="button" className="fab" onClick={inbox.startFocus}>
              <Icon.Play /> Lướt {waitingCount} tin
            </button>
          )}
        </div>
      </aside>

      <main className="pane-detail">
        {selected ? (
          <ConversationView
            key={selected.id}
            conversation={selected}
            busy={inbox.busy}
            onBack={() => inbox.open(null)}
            onSuggest={() => inbox.suggest(selected.id)}
            onSend={(text) => inbox.send(selected.id, text)}
            {...(inbox.sendImage && selected.channel === "messenger"
              ? { onSendImage: (f: File) => inbox.sendImage?.(selected.id, f) }
              : {})}
          />
        ) : (
          <div className="placeholder">
            <Icon.Sparkle size={28} />
            <p>Chọn một hội thoại để xem phân loại và gợi ý trả lời từ Claude.</p>
          </div>
        )}
      </main>

      {inbox.view === "focus" && !selected && (
        <div className="focus-layer">
          <FocusView
            queue={inbox.queue}
            index={inbox.queueIndex}
            busy={inbox.busy}
            onIndex={inbox.setQueueIndex}
            onClose={() => inbox.setView("inbox")}
            onOpen={(id) => {
              inbox.setView("inbox");
              inbox.open(id);
            }}
            onSuggest={inbox.suggest}
            onSend={inbox.sendAndNext}
            onArchive={inbox.archive}
          />
        </div>
      )}

      <nav className="tabbar" aria-label="Điều hướng">
        <button
          type="button"
          className={inbox.view === "inbox" ? "on" : ""}
          onClick={() => inbox.setView("inbox")}
        >
          <Icon.Inbox />
          Hộp thư
        </button>
        <button
          type="button"
          className={inbox.view === "focus" ? "on" : ""}
          onClick={inbox.startFocus}
        >
          <Icon.Play />
          Lướt
        </button>
        <button
          type="button"
          className={inbox.view === "pulse" ? "on" : ""}
          onClick={() => {
            inbox.open(null);
            inbox.setView("pulse");
          }}
        >
          <Icon.Pulse />
          Nhịp shop
        </button>
        <button type="button" onClick={() => setShowChatbot(true)}>
          <Icon.Bot />
          Chatbot
        </button>
        <button type="button" onClick={() => setShowSettings(true)}>
          <Icon.Settings />
          Cài đặt
        </button>
      </nav>

      {showSettings && (
        <SettingsSheet
          settings={settings}
          serverAi={serverAi}
          onClose={() => setShowSettings(false)}
          onReset={async () => {
            await inbox.resetDemo();
            setShowSettings(false);
          }}
          onSave={(s) => {
            saveSettings(s);
            setSettings(s);
            setShowSettings(false);
          }}
        />
      )}

      {showChatbot && (
        <ChatbotSheet apiBaseUrl={settings.apiBaseUrl} onClose={() => setShowChatbot(false)} />
      )}

      {inbox.toast && (
        <div className="toast" role="status">
          {inbox.toast}
        </div>
      )}
    </div>
  );
}
