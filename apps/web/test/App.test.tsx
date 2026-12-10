import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 404 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App (demo mode)", () => {
  it("seeds the inbox and shows stats", async () => {
    render(<App />);
    expect(await screen.findByText("Trần Minh Quân")).toBeTruthy();
    expect(screen.getByText("Cần xử lý gấp")).toBeTruthy();
  });

  it("filters by channel", async () => {
    render(<App />);
    await screen.findByText("Trần Minh Quân");
    fireEvent.click(screen.getByRole("tab", { name: /Zalo/ }));
    await waitFor(() => expect(screen.queryByText("Trần Minh Quân")).toBeNull());
    expect(screen.getByText("Phạm Thu Trang")).toBeTruthy();
  });

  it("opens a conversation, generates suggestions and sends a reply", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("Trần Minh Quân"));
    fireEvent.click(await screen.findByRole("button", { name: "Gợi ý trả lời" }));
    const [suggestion] = await screen.findAllByRole("button", { name: /xin lỗi/ });
    fireEvent.click(suggestion!);
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await waitFor(() => expect(screen.getAllByText(/Đã trả lời/).length).toBeGreaterThan(0));
  });
});

describe("App (server mode)", () => {
  it("shows only real server conversations, without demo data or the simulate button", async () => {
    localStorage.setItem("inbox-ai:settings", JSON.stringify({ mode: "server" }));
    const real = {
      id: "conv-real",
      channel: "messenger",
      customer: { externalId: "P1", displayName: "Khách Thật" },
      status: "open",
      openedAt: new Date().toISOString(),
      unreadCount: 1,
      messages: [
        { id: "m1", direction: "inbound", text: "Bảng giá", sentAt: new Date().toISOString() },
      ],
      classification: null,
      suggestions: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/api/conversations"))
          return new Response(JSON.stringify({ conversations: [real] }));
        if (String(url).endsWith("/api/health"))
          return new Response(JSON.stringify({ ok: true, ai: false, inbox: "redis" }));
        return new Response("{}", { status: 404 });
      }),
    );
    render(<App />);
    expect(await screen.findByText("Khách Thật")).toBeTruthy();
    expect(screen.queryByText("Trần Minh Quân")).toBeNull();
    expect(screen.queryByRole("button", { name: /Mô phỏng tin nhắn mới/ })).toBeNull();
  });

  it("removes demo conversations saved on this device before switching to server mode", async () => {
    render(<App />);
    await screen.findByText("Trần Minh Quân");
    cleanup();
    localStorage.setItem("inbox-ai:settings", JSON.stringify({ mode: "server" }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).endsWith("/api/conversations")
          ? new Response(JSON.stringify({ conversations: [] }))
          : new Response("{}", { status: 404 }),
      ),
    );
    render(<App />);
    await waitFor(() => expect(screen.queryByText("Trần Minh Quân")).toBeNull());
  });
});

describe("Focus mode", () => {
  it("walks through waiting messages and sends the picked suggestion", async () => {
    render(<App />);
    await screen.findByText("Trần Minh Quân");
    fireEvent.click(screen.getByRole("button", { name: /Lướt \d+ tin/ }));
    const send = await screen.findByRole("button", { name: /Gửi qua/ });
    await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(send);
    expect(await screen.findByText("Đã gửi ✓")).toBeTruthy();
  });
});
