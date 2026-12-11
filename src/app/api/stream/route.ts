import {
  getOverlayState,
  getPresenceSnapshot,
  subscribeOverlayState,
  subscribePresence,
  type StreamClientRole,
} from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const encoder = new TextEncoder();
  const url = new URL(request.url);
  const roleParam = url.searchParams.get("role");
  const referer = request.headers.get("referer") || "";
  const role: StreamClientRole =
    roleParam === "overlay" || referer.includes("/overlay/")
      ? "overlay"
      : "control";

  let unsubscribeState: (() => void) | null = null;
  let unsubscribePresence: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    if (unsubscribePresence) {
      unsubscribePresence();
      unsubscribePresence = null;
    }
    if (unsubscribeState) {
      unsubscribeState();
      unsubscribeState = null;
    }
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          // Stream already closed
        }
      };

      sendEvent("state", getOverlayState());

      unsubscribePresence = subscribePresence((presence) => {
        sendEvent("presence", presence);
      });

      unsubscribeState = subscribeOverlayState((nextState) => {
        sendEvent("state", nextState);
      }, role);

      sendEvent("presence", getPresenceSnapshot());

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, 15000);

      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
