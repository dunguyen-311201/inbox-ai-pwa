import { useEffect, useState } from "react";
import { ConversationList } from "./components/ConversationList";
import { ConversationView } from "./components/ConversationView";
import { Filters } from "./components/Filters";
import { SettingsSheet } from "./components/SettingsSheet";
import { StatsBar } from "./components/StatsBar";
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
  const inbox = useInbox(settings);

  // First run: if the deployed API has a Claude key, switch to server mode automatically.
  useEffect(() => {
    detectServer(settings.apiBaseUrl).then((h) => {
      setServerAi(h ? h.ai : null);
      if (h?.ai && !loadSettings()) {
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

  return (
    <div className={`app ${selected ? "has-detail" : ""}`}>
      <aside className="pane-list">
        <header className="topbar">
          <div>
            <h1>Inbox AI</h1>
            <button type="button" className="ai-pill" onClick={() => setShowSettings(true)}>
              {settings.mode === "demo" ? "⚙️" : "✨"} {inbox.aiLabel}
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cài đặt"
            onClick={() => setShowSettings(true)}
          >
            ⚙︎
          </button>
        </header>
        <StatsBar stats={inbox.stats} />
        <Filters filter={inbox.filter} stats={inbox.stats} onChange={inbox.setFilter} />
        <ConversationList
          conversations={inbox.conversations}
          selectedId={selected?.id}
          onOpen={inbox.open}
        />
        <button
          type="button"
          className="fab"
          onClick={inbox.simulate}
          disabled={inbox.busy === "simulate"}
        >
          {inbox.busy === "simulate" ? "Đang phân loại…" : "+ Mô phỏng tin mới"}
        </button>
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
          />
        ) : (
          <div className="placeholder">
            <p>Chọn một hội thoại để xem phân loại và gợi ý trả lời từ Claude.</p>
          </div>
        )}
      </main>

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

      {inbox.toast && (
        <div className="toast" role="status">
          {inbox.toast}
        </div>
      )}
    </div>
  );
}
