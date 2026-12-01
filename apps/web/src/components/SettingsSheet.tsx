import { CLAUDE_MODELS } from "@inbox/adapters";
import { useState } from "react";
import type { AiMode, Settings } from "../services/settings";

interface Props {
  settings: Settings;
  serverAi: boolean | null;
  onSave: (s: Settings) => void;
  onReset: () => void;
  onClose: () => void;
}

const MODES: { id: AiMode; title: string; desc: string }[] = [
  {
    id: "demo",
    title: "Demo (không cần key)",
    desc: "Phân loại bằng luật từ khoá, gợi ý theo mẫu câu. Chạy offline.",
  },
  {
    id: "server",
    title: "Claude qua server",
    desc: "Gọi API của app (key đặt ở biến môi trường ANTHROPIC_API_KEY). Khuyến nghị.",
  },
  {
    id: "claude-direct",
    title: "Claude trực tiếp (thử nhanh)",
    desc: "Dán API key, gọi thẳng từ trình duyệt. Key chỉ lưu trên máy này. Không dùng cho máy dùng chung.",
  },
];

export function SettingsSheet({ settings, serverAi, onSave, onReset, onClose }: Props) {
  const [s, setS] = useState(settings);
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Cài đặt"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Cài đặt AI</h2>
        <fieldset>
          {MODES.map((m) => (
            <label key={m.id} className={`mode ${s.mode === m.id ? "on" : ""}`}>
              <input
                type="radio"
                name="mode"
                checked={s.mode === m.id}
                onChange={() => setS({ ...s, mode: m.id })}
              />
              <span>
                <strong>{m.title}</strong>
                <small>{m.desc}</small>
                {m.id === "server" && serverAi !== null && (
                  <small className={serverAi ? "okText" : "warnText"}>
                    {serverAi
                      ? "✓ Server có Claude key"
                      : "Server chưa cấu hình key, sẽ dùng chế độ dự phòng"}
                  </small>
                )}
              </span>
            </label>
          ))}
        </fieldset>

        {s.mode === "claude-direct" && (
          <label className="field">
            Anthropic API key
            <input
              type="password"
              autoComplete="off"
              placeholder="sk-ant-…"
              value={s.apiKey}
              onChange={(e) => setS({ ...s, apiKey: e.target.value.trim() })}
            />
          </label>
        )}
        {s.mode === "server" && (
          <label className="field">
            Địa chỉ API (để trống nếu cùng domain)
            <input
              type="url"
              placeholder="https://your-app.vercel.app"
              value={s.apiBaseUrl}
              onChange={(e) => setS({ ...s, apiBaseUrl: e.target.value.trim() })}
            />
          </label>
        )}
        {s.mode === "claude-direct" && (
          <label className="field">
            Model
            <select value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })}>
              {CLAUDE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          Thông tin cửa hàng (giúp AI trả lời đúng chính sách)
          <textarea
            rows={4}
            value={s.businessContext}
            onChange={(e) => setS({ ...s, businessContext: e.target.value })}
          />
        </label>

        <div className="sheet-actions">
          <button type="button" className="ghost" onClick={onReset}>
            Khôi phục dữ liệu mẫu
          </button>
          <button type="button" className="primary" onClick={() => onSave(s)}>
            Lưu
          </button>
        </div>
      </div>
    </div>
  );
}
