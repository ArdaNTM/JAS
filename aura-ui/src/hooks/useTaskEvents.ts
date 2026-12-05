import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  getWebSocketTicket,
} from "../api/client";

import { readTaskEventFrame, type TaskEvent } from "../spatial/taskEventProjection";
export type { TaskEvent } from "../spatial/taskEventProjection";

const EMPTY_EVENTS: TaskEvent[] = [];
type EventSnapshot = { taskId: string | null; events: TaskEvent[]; connected: boolean; reconnecting: boolean };

function websocketBaseUrl(): string {
  const apiBase = import.meta.env.VITE_API_BASE_URL || window.location.origin;

  return apiBase
    .replace(/^http:/, "ws:")
    .replace(/^https:/, "wss:");
}

export function useTaskEvents(
  taskId: string | null,
) {
  const [snapshot, setSnapshot] = useState<EventSnapshot>({
    taskId: null, events: EMPTY_EVENTS, connected: false, reconnecting: false,
  });
  const socketRef =
    useRef<WebSocket | null>(null);

  const retryTimerRef =
    useRef<number | null>(null);


  useEffect(() => {
    let stopped = false;
    setSnapshot({ taskId, events: EMPTY_EVENTS, connected: false, reconnecting: false });
    if (!taskId) return () => { stopped = true; };
    const setConnection = (connection: Pick<EventSnapshot, "connected" | "reconnecting">) => {
      setSnapshot(current => current.taskId === taskId ? { ...current, ...connection } : current);
    };

    let retry = 0;

    const connect = async (): Promise<void> => {
      if (stopped) {
        return;
      }

      setConnection({
        connected: false,
        reconnecting: retry > 0,
      });

      try {
        const ticket =
          await getWebSocketTicket();

        if (stopped) {
          return;
        }

        const socket =
          new WebSocket(
            `${websocketBaseUrl()}/ws/tasks/${encodeURIComponent(taskId)}?ticket=${encodeURIComponent(ticket.ticket)}`,
          );

        socketRef.current = socket;

        socket.onopen = () => {
          if (stopped) { socket.close(); return; }
          retry = 0;

          setConnection({
            connected: true,
            reconnecting: false,
          });
        };

        socket.onmessage = message => {
          if (stopped || socketRef.current !== socket) return;
          const event = readTaskEventFrame(message.data, taskId);
          if (!event) return;
          setSnapshot(current => current.taskId !== taskId || current.events.some(item => item.id === event.id)
            ? current : { ...current, events: [...current.events.slice(-199), event] });
        };

        socket.onerror = () => {
          socket.close();
        };

        socket.onclose = () => {
          if (socketRef.current === socket) socketRef.current = null;

          if (stopped) {
            return;
          }

          retry += 1;

          setConnection({
            connected: false,
            reconnecting: true,
          });

          const delay = Math.min(
            1000 *
              2 **
                Math.min(
                  retry - 1,
                  5,
                ),
            15000,
          );

          retryTimerRef.current =
            window.setTimeout(
              () => {
                void connect();
              },
              delay,
            );
        };
      } catch {
        if (stopped) {
          return;
        }

        retry += 1;

        setConnection({
          connected: false,
          reconnecting: true,
        });

        const delay = Math.min(
          1000 *
            2 **
              Math.min(
                retry - 1,
                5,
              ),
          15000,
        );

        retryTimerRef.current =
          window.setTimeout(
            () => {
              void connect();
            },
            delay,
          );
      }
    };

    void connect();

    return () => {
      stopped = true;

      if (
        retryTimerRef.current !== null
      ) {
        window.clearTimeout(
          retryTimerRef.current,
        );

        retryTimerRef.current = null;
      }

      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [taskId]);

  // The old socket's snapshot cannot flash while the next effect is starting.
  return snapshot.taskId === taskId ? snapshot
    : { taskId, events: EMPTY_EVENTS, connected: false, reconnecting: false };
}
