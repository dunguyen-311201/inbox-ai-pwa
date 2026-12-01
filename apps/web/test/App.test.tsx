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
    fireEvent.click(await screen.findByText("✨ Gợi ý trả lời"));
    const [suggestion] = await screen.findAllByRole("button", { name: /xin lỗi/ });
    fireEvent.click(suggestion!);
    fireEvent.click(screen.getByText("Gửi"));
    await waitFor(() => expect(screen.getAllByText(/Đã trả lời/).length).toBeGreaterThan(0));
  });
});
