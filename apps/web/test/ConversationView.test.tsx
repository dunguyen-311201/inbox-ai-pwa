import { Conversation } from "@inbox/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversationView } from "../src/components/ConversationView";

type Msg = { id: string; direction: "inbound" | "outbound"; text: string; sentBy?: "bot" };

const conv = (messages: Msg[], id = "c1") =>
  Conversation.fromSnapshot({
    id,
    channel: "messenger",
    customer: { externalId: "P1", displayName: "Khách" },
    status: "open",
    openedAt: "2026-12-02T04:00:00.000Z",
    unreadCount: 0,
    messages: messages.map((m, i) => ({
      ...m,
      sentAt: new Date(Date.UTC(2026, 11, 2, 4, 0, i)).toISOString(),
    })),
    classification: null,
    suggestions: [],
  });

const view = (c: Conversation, onSendImage?: (f: File) => void) => (
  <ConversationView
    conversation={c}
    busy={null}
    onBack={() => {}}
    onSuggest={() => {}}
    onSend={() => {}}
    {...(onSendImage ? { onSendImage } : {})}
  />
);

const first: Msg[] = [
  { id: "m1", direction: "inbound", text: "Địa chỉ phòng khám ở đâu?" },
  { id: "m2", direction: "outbound", text: "Dạ ở Quận 7 ạ.", sentBy: "bot" },
];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ConversationView: new messages", () => {
  it("shows the history at once, without a typing indicator", () => {
    render(view(conv(first)));
    expect(screen.getByText("Dạ ở Quận 7 ạ.")).toBeTruthy();
    expect(screen.queryByRole("status", { name: /đang soạn tin/i })).toBeNull();
  });

  it("shows a typing indicator before revealing a new bot reply", () => {
    const { rerender } = render(view(conv(first)));
    rerender(
      view(
        conv([
          ...first,
          { id: "m3", direction: "inbound", text: "Giờ mở cửa?" },
          { id: "m4", direction: "outbound", text: "Dạ mở cửa 8h ạ.", sentBy: "bot" },
        ]),
      ),
    );
    // The customer's message lands right away; the bot "types" first.
    expect(screen.getByText("Giờ mở cửa?")).toBeTruthy();
    expect(screen.getByRole("status", { name: /đang soạn tin/i })).toBeTruthy();
    expect(screen.queryByText("Dạ mở cửa 8h ạ.")).toBeNull();

    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText("Dạ mở cửa 8h ạ.")).toBeTruthy();
    expect(screen.queryByRole("status", { name: /đang soạn tin/i })).toBeNull();
  });

  it("shows the staff's own reply immediately", () => {
    const { rerender } = render(view(conv(first)));
    rerender(view(conv([...first, { id: "m3", direction: "outbound", text: "Cảm ơn bạn" }])));
    expect(screen.getByText("Cảm ơn bạn")).toBeTruthy();
    expect(screen.queryByRole("status", { name: /đang soạn tin/i })).toBeNull();
  });

  it("does not replay typing when switching to another conversation", () => {
    const { rerender } = render(view(conv(first)));
    rerender(
      view(
        conv([{ id: "x1", direction: "outbound", text: "Tin cũ của bot", sentBy: "bot" }], "c2"),
      ),
    );
    expect(screen.getByText("Tin cũ của bot")).toBeTruthy();
    expect(screen.queryByRole("status", { name: /đang soạn tin/i })).toBeNull();
  });

  it("offers a 'new messages' button instead of jumping when the user scrolled up", () => {
    const { rerender, container } = render(view(conv(first)));
    const list = container.querySelector(".messages") as HTMLElement;
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 500 });
    list.scrollTop = 200;
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo;
    fireEvent.scroll(list);

    rerender(view(conv([...first, { id: "m3", direction: "inbound", text: "Còn đó không?" }])));
    expect(scrollTo).not.toHaveBeenCalled();
    const pill = screen.getByRole("button", { name: /1 tin mới/i });

    fireEvent.click(pill);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 2000 }));
    expect(screen.queryByRole("button", { name: /tin mới/i })).toBeNull();
  });
});

describe("ConversationView: emoji", () => {
  it("inserts an emoji at the cursor in the reply box", () => {
    render(view(conv(first)));
    const box = screen.getByRole("textbox", { name: "Câu trả lời" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Cảm ơn bạn" } });
    box.setSelectionRange(6, 6);
    fireEvent.click(screen.getByRole("button", { name: "Chèn emoji" }));
    fireEvent.click(screen.getByRole("button", { name: "🙏" }));
    expect(box.value).toBe("Cảm ơn🙏 bạn");
    // The picker closes after choosing.
    expect(screen.queryByRole("button", { name: "🙏" })).toBeNull();
  });
});

describe("ConversationView: media", () => {
  const withMedia = () =>
    Conversation.fromSnapshot({
      ...conv(first).toSnapshot(),
      messages: [
        {
          id: "p1",
          direction: "inbound",
          text: "[Hình ảnh]",
          sentAt: "2026-12-02T04:00:00.000Z",
          attachments: [{ type: "image", url: "https://cdn.example.com/a.jpg" }],
        },
        {
          id: "v1",
          direction: "inbound",
          text: "[Video]",
          sentAt: "2026-12-02T04:00:01.000Z",
          attachments: [{ type: "video", url: "https://cdn.example.com/v.mp4" }],
        },
        {
          id: "s1",
          direction: "inbound",
          text: "[Sticker]",
          sentAt: "2026-12-02T04:00:02.000Z",
          attachments: [{ type: "sticker", url: "https://cdn.example.com/s.png" }],
        },
      ],
    });

  it("shows photos, videos and stickers instead of their text labels", () => {
    const { container } = render(view(withMedia()));
    const photo = screen.getByRole("img", { name: "Ảnh khách gửi" }) as HTMLImageElement;
    expect(photo.src).toBe("https://cdn.example.com/a.jpg");
    expect(photo.getAttribute("loading")).toBe("lazy");
    expect(container.querySelector("video")?.getAttribute("src")).toBe(
      "https://cdn.example.com/v.mp4",
    );
    expect(screen.getByRole("img", { name: "Sticker" })).toBeTruthy();
    expect(screen.queryByText("[Hình ảnh]")).toBeNull();
    expect(screen.queryByText("[Video]")).toBeNull();
  });
});

describe("ConversationView: sending a photo", () => {
  it("lets staff pick a photo to send", () => {
    const onSendImage = vi.fn();
    render(view(conv(first), onSendImage));
    const input = screen.getByLabelText("Gửi ảnh") as HTMLInputElement;
    expect(input.accept).toBe("image/*");
    const file = new File([new Uint8Array([1])], "a.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onSendImage).toHaveBeenCalledWith(file);
  });

  it("hides the photo button when the conversation cannot send photos", () => {
    render(view(conv(first)));
    expect(screen.queryByLabelText("Gửi ảnh")).toBeNull();
  });
});
