import { useEffect, useLayoutEffect, useRef } from "react";

export type NoticeTone = "success" | "error" | "info";
export type Notice = { id: number; tone: NoticeTone; text: string };

const headings: Record<NoticeTone, string> = { success: "成功", error: "操作失败", info: "提示" };

export function Notifications({ notices, onDismiss }: { notices: Notice[]; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLElement>(null);

  // Open after any newly mounted modal so feedback is visible without moving focus.
  useLayoutEffect(() => {
    const region = ref.current;
    if (!region?.showPopover) return;
    region.hidePopover();
    if (notices.length) region.showPopover();
  }, [notices]);

  return (
    <section ref={ref} className="notifications" popover="manual" aria-label="操作通知">
      {notices.map((notice) => (
        <Toast key={notice.id} notice={notice} onDismiss={onDismiss} />
      ))}
    </section>
  );
}

function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (notice.tone === "error") return;
    const timer = window.setInterval(() => {
      if (!ref.current?.matches(":focus-within, :hover")) onDismiss(notice.id);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [notice.id, notice.tone, onDismiss]);

  return (
    <div ref={ref} className={`toast ${notice.tone}`}>
      <div role={notice.tone === "error" ? "alert" : "status"}>
        <strong>{headings[notice.tone]}</strong>
        <p>{notice.text}</p>
      </div>
      <button className="icon-button" type="button" onClick={() => onDismiss(notice.id)} aria-label="关闭通知">
        ×
      </button>
    </div>
  );
}
