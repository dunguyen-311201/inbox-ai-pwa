import {
  type AutoReplySettings,
  type DailyReport,
  FAQ_TOPIC_LABELS,
  FAQ_TOPICS,
  type FaqEntryProps,
  HANDOFF_LABELS,
} from "@inbox/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChatbotApi,
  type ChatbotStats,
  type FaqItem,
  type StartersView,
  type TryResult,
} from "../services/chatbot-api";

const TOKEN_KEY = "inbox-ai:admin-token";
const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
};

const SOURCE_LABELS: Record<string, string> = {
  keyword: "từ khóa",
  ai: "AI",
  cache: "cache Redis",
  quick_reply: "nút gợi ý",
};

interface Props {
  apiBaseUrl: string;
  onClose: () => void;
}

/** Admin for the FAQ chatbot: auto-reply switch, test box, and the clinic-approved FAQ. */
export function ChatbotSheet({ apiBaseUrl, onClose }: Props) {
  const [token, setToken] = useState(readToken);
  const api = useMemo(
    () => new ChatbotApi(apiBaseUrl, undefined, () => token),
    [apiBaseUrl, token],
  );
  const [settings, setSettings] = useState<AutoReplySettings | null>(null);
  const [entries, setEntries] = useState<FaqItem[]>([]);
  const [stats, setStats] = useState<ChatbotStats | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [question, setQuestion] = useState("");
  const [tried, setTried] = useState<TryResult | null>(null);
  const [status, setStatus] = useState<string>("Đang tải…");
  const [starters, setStarters] = useState<StartersView | null>(null);
  const [report, setReport] = useState<DailyReport | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, f, st] = await Promise.all([api.settings(), api.faq(), api.stats()]);
      setSettings(s);
      setEntries(f.entries);
      setStats(st);
      setDirty(false);
      setStatus("");
      // Optional: older servers have no starters endpoint.
      api.starters().then(setStarters, () => setStarters(null));
      api.dailyReports(1).then(
        (r) => setReport(r[0] ?? null),
        () => setReport(null),
      );
    } catch (err) {
      setStatus(`Không kết nối được API chatbot: ${(err as Error).message}`);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setStatus(label);
    try {
      await fn();
      setStatus("Đã lưu ✓");
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const saveToken = (t: string) => {
    setToken(t);
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      // private mode: keep it for this session only
    }
  };

  const update = (id: string, patch: Partial<FaqEntryProps>) => {
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    setDirty(true);
  };

  const missing = entries.filter((e) =>
    /\[\[[^\]]+\]\]/.test(e.answer + (e.link?.url ?? "")),
  ).length;

  return (
    <div className="sheet-backdrop">
      <button type="button" className="sheet-dismiss" aria-label="Đóng chatbot" onClick={onClose} />
      <dialog open className="sheet chatbot" aria-label="Chatbot FAQ">
        <h2>Chatbot FAQ</h2>
        {status && <p className="cb-status">{status}</p>}

        {settings && (
          <section className="cb-card">
            <label className="cb-switch">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              />
              <span>
                <strong>Tự động trả lời</strong>
                <small>
                  Bot chỉ gửi câu trả lời đã duyệt trong FAQ, kèm nút gợi ý câu hỏi liên quan. Câu
                  hỏi y khoa, biến chứng, mặc cả giá sẽ chuyển nhân viên.
                </small>
              </span>
            </label>
            <label className="cb-switch">
              <input
                type="checkbox"
                checked={settings.clarify ?? true}
                onChange={(e) => setSettings({ ...settings, clarify: e.target.checked })}
              />
              <span>
                <strong>Hỏi lại khi chưa chắc</strong>
                <small>
                  Bot hỏi "Bạn muốn hỏi về…" kèm 2–3 câu gần nhất. Khách vẫn chưa rõ thì chuyển nhân
                  viên.
                </small>
              </span>
            </label>
            <label className="field">
              Độ tin cậy tối thiểu để tự gửi: {Math.round(settings.threshold * 100)}%
              <input
                type="range"
                min={50}
                max={100}
                step={5}
                value={Math.round(settings.threshold * 100)}
                onChange={(e) =>
                  setSettings({ ...settings, threshold: Number(e.target.value) / 100 })
                }
              />
            </label>
            <label className="field">
              Tin nhắn khi chuyển nhân viên
              <textarea
                rows={2}
                value={settings.handoffMessage}
                onChange={(e) => setSettings({ ...settings, handoffMessage: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="primary"
              onClick={() => run("Đang lưu…", () => api.saveSettings(settings))}
            >
              Lưu cài đặt bot
            </button>
          </section>
        )}

        {stats && (
          <section className="cb-stats" aria-label="Hiệu quả chatbot">
            <div>
              <strong>{stats.botReplies}</strong>
              <small>Bot tự trả lời</small>
            </div>
            <div>
              <strong>{stats.handoffs}</strong>
              <small>Đang chờ nhân viên</small>
            </div>
            <div>
              <strong>{stats.conversations}</strong>
              <small>Hội thoại</small>
            </div>
          </section>
        )}

        {report && (
          <section className="cb-card" aria-label="Báo cáo ngày">
            <h3>Báo cáo ngày {formatDay(report.day)}</h3>
            <div className="cb-stats">
              <div>
                <strong>{report.inboundMessages}</strong>
                <small>Tin khách nhắn</small>
              </div>
              <div>
                <strong>{report.botReplies}</strong>
                <small>Tin bot gửi</small>
              </div>
              <div>
                <strong>{report.handoffs}</strong>
                <small>
                  Chuyển nhân viên
                  {report.avgHandoffResponseMinutes !== null
                    ? ` · ${report.avgHandoffResponseMinutes} phút`
                    : ""}
                </small>
              </div>
              <div>
                <strong>
                  {report.followUpReplies}/{report.followUpsSent}
                </strong>
                <small>Khách trả lời tin hỏi thăm</small>
              </div>
              <div>
                <strong>{report.newConversations}</strong>
                <small>Khách mới</small>
              </div>
              <div>
                <strong>{report.staffReplies}</strong>
                <small>Tin nhân viên gửi</small>
              </div>
            </div>
          </section>
        )}

        <section className="cb-card">
          <form
            className="cb-try"
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) {
                api.tryQuestion(question).then(setTried, (err) => setStatus(err.message));
              }
            }}
          >
            <input
              aria-label="Thử một câu hỏi của khách"
              placeholder="Thử câu hỏi, vd: phong kham o dau"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button type="submit" className="ghost">
              Thử
            </button>
          </form>
          {tried && <TryView result={tried} />}
        </section>

        {starters && starters.starters.length > 0 && (
          <section className="cb-card" aria-label="Câu hỏi gợi ý sẵn">
            <h3>Câu hỏi gợi ý sẵn</h3>
            <p className="cb-hint">
              Khách mở Messenger là thấy sẵn các nút này, bấm là bot trả lời, không cần gõ. Câu được
              hỏi nhiều nhất xếp trước.
            </p>
            <ol className="cb-starters">
              {starters.starters.map((q) => (
                <li key={q.id}>
                  <span>{q.question}</span>
                  {q.needsOwnerInput && <span className="tag hot">Cần điền</span>}
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="ghost"
              disabled={!starters.messenger}
              onClick={() =>
                run("Đang cập nhật Messenger…", async () => {
                  await api.publishStarters();
                })
              }
            >
              {starters.messenger ? "Đưa lên Messenger" : "Cần kết nối Messenger để đưa lên"}
            </button>
          </section>
        )}

        <div className="cb-faq-head">
          <h3>Câu hỏi thường gặp ({entries.length})</h3>
          {missing > 0 && <span className="tag hot">{missing} câu cần điền</span>}
        </div>
        <p className="cb-hint">
          Ô <strong>[[...]]</strong> là thông tin thật của phòng khám (giá, địa chỉ, giờ…). Câu còn
          ô trống sẽ không được bot tự gửi, chỉ gợi ý cho nhân viên.
        </p>
        {FAQ_TOPICS.map((topic) => {
          const list = entries.filter((e) => e.topic === topic);
          if (!list.length) return null;
          return (
            <section key={topic} className="cb-topic">
              <h4>{FAQ_TOPIC_LABELS[topic]}</h4>
              {list.map((e) => (
                <div key={e.id} className="cb-faq">
                  <button
                    type="button"
                    className="cb-faq-q"
                    aria-expanded={editing === e.id}
                    onClick={() => setEditing(editing === e.id ? null : e.id)}
                  >
                    <span>{e.question}</span>
                    {/\[\[[^\]]+\]\]/.test(e.answer + (e.link?.url ?? "")) && (
                      <span className="tag hot">Cần điền</span>
                    )}
                  </button>
                  {editing === e.id && (
                    <div className="cb-faq-edit">
                      <label className="field">
                        Câu trả lời
                        <textarea
                          rows={5}
                          value={e.answer}
                          onChange={(ev) => update(e.id, { answer: ev.target.value })}
                        />
                      </label>
                      <label className="field">
                        Cách hỏi khác (phân cách bằng dấu ;)
                        <input
                          value={e.variants.join("; ")}
                          onChange={(ev) =>
                            update(e.id, {
                              variants: ev.target.value.split(";").map((v) => v.trim()),
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        Nút link (vd: Xem bản đồ → link Google Maps)
                        <input
                          placeholder="Tên nút, tối đa 20 ký tự"
                          maxLength={20}
                          value={e.link?.title ?? ""}
                          onChange={(ev) =>
                            update(e.id, {
                              link: { title: ev.target.value, url: e.link?.url ?? "" },
                            })
                          }
                        />
                        <input
                          placeholder="https://maps.app.goo.gl/…"
                          value={e.link?.url ?? ""}
                          onChange={(ev) =>
                            update(e.id, {
                              link: { title: e.link?.title ?? "Xem bản đồ", url: ev.target.value },
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        Nhãn nút gợi ý (tối đa 20 ký tự)
                        <input
                          maxLength={20}
                          value={e.quickLabel}
                          onChange={(ev) => update(e.id, { quickLabel: ev.target.value })}
                        />
                      </label>
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        })}

        <label className="field">
          Mã quản trị (ADMIN_TOKEN, nếu server có đặt)
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => saveToken(e.target.value.trim())}
          />
        </label>
        <div className="sheet-actions">
          <button type="button" className="ghost" onClick={load}>
            Tải lại
          </button>
          <button
            type="button"
            className="primary"
            disabled={!dirty}
            onClick={() =>
              run("Đang lưu FAQ…", async () => {
                await api.saveFaq(
                  entries.map(({ needsOwnerInput: _n, link, ...e }) => ({
                    ...e,
                    variants: e.variants.filter(Boolean),
                    ...(link?.url.trim() ? { link } : {}),
                  })),
                );
                setDirty(false);
              })
            }
          >
            Lưu FAQ
          </button>
        </div>
      </dialog>
    </div>
  );
}

function TryView({ result }: { result: TryResult }) {
  if (result.handoff.handoff) {
    return (
      <p className="cb-result warn">
        Chuyển nhân viên: {HANDOFF_LABELS[result.handoff.reason]}. Bot không tự trả lời.
      </p>
    );
  }
  const m = result.match;
  if (!m) return <p className="cb-result">Không khớp câu nào. Nhân viên sẽ trả lời.</p>;
  return (
    <div className={`cb-result ${m.wouldAutoReply ? "ok" : ""}`}>
      <small>
        {m.question} · {Math.round(m.confidence * 100)}% · {SOURCE_LABELS[m.source] ?? m.source}
        {" · "}
        {m.wouldAutoReply
          ? "bot sẽ tự trả lời"
          : m.needsOwnerInput
            ? "cần điền thông tin trước khi tự gửi"
            : "chưa đủ tin cậy, gợi ý cho nhân viên"}
      </small>
      <p>{m.answer}</p>
      {m.followUps.length > 0 && (
        <div className="cb-chips">
          {m.followUps.map((f) => (
            <span key={f.id} className="cb-chip">
              {f.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** 2026-12-05 → 05/12 */
function formatDay(day: string) {
  const [, m, d] = day.split("-");
  return `${d}/${m}`;
}
