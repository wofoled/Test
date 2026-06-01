import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

interface WebSocketMessage {
  type:
    | "metrics"
    | "server_status"
    | "server_offline"
    | "trigger_alert"
    | "command_result"
    | "command_completed"
    | "terminal_output"
    | "terminal_exit"
    | "logs_stream_output"
    | "log_stream"
    | "log_update"
    | string;
  serverId: string;
  data?: {
    status?: string;
    server?: { name: string };
    trigger?: { name: string };
    [key: string]: any;
  };
  status?: string;
  commandId?: string;
  command?: string;
  success?: boolean;
  error?: string;
  streamId?: string;
  lines?: string[];
  output?: string;
  exitCode?: number;
}

interface UseWebSocketReturn {
  isConnected: boolean;
  lastMessage: WebSocketMessage | null;
}

export function useWebSocket(enabled: boolean = true): UseWebSocketReturn {
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<NodeJS.Timeout | null>(null);
  const reconnectAttempts = useRef(0);
  const isMounted = useRef(true);
  const maxReconnectDelay = 10000; // 10 seconds

  useEffect(() => {
    if (!enabled) return;
    
    isMounted.current = true;
    reconnectAttempts.current = 0;

    const getReconnectDelay = () => {
      const attempt = reconnectAttempts.current;
      const baseDelay = Math.min(1000 * Math.pow(2, attempt), maxReconnectDelay);
      if (baseDelay >= maxReconnectDelay) {
        return maxReconnectDelay;
      }
      const jitter = baseDelay * (0.5 + Math.random() * 0.5); // 50–100% от base
      return Math.floor(Math.min(jitter, maxReconnectDelay));
    };

    const connect = () => {
      if (!isMounted.current) return;
      
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      try {
        ws.current = new WebSocket(wsUrl);

        ws.current.onopen = () => {
          if (!isMounted.current) return;
          reconnectAttempts.current = 0;
          console.log("WebSocket successfully connected/reconnected");
          setIsConnected(true);
        };

        ws.current.onmessage = (event) => {
          if (!isMounted.current) return;
          try {
            const message: WebSocketMessage = JSON.parse(event.data);
            flushSync(() => {
              setLastMessage(message);
            });
          } catch (error) {
            console.error("Failed to parse WebSocket message:", error);
          }
        };

        ws.current.onerror = (error) => {
          console.error("WebSocket error:", error);
        };

        ws.current.onclose = () => {
          if (!isMounted.current) return;
          
          console.log("WebSocket disconnected");
          setIsConnected(false);
          
          reconnectAttempts.current++;
          const delay = getReconnectDelay();
          console.log(`WebSocket connection failed, retrying in ${delay / 1000}s (attempt ${reconnectAttempts.current})`);
          
          reconnectTimeout.current = setTimeout(() => {
            if (isMounted.current) {
              connect();
            }
          }, delay);
        };
      } catch (error) {
        console.error("Failed to create WebSocket:", error);
        if (!isMounted.current) return;
        
        reconnectAttempts.current++;
        const delay = getReconnectDelay();
        console.log(`WebSocket connection failed, retrying in ${delay / 1000}s (attempt ${reconnectAttempts.current})`);
        reconnectTimeout.current = setTimeout(() => {
          if (isMounted.current) {
            connect();
          }
        }, delay);
      }
    };

    connect();

    return () => {
      isMounted.current = false;
      if (reconnectTimeout.current) {
        clearTimeout(reconnectTimeout.current);
      }
      if (ws.current) {
        ws.current.close();
      }
    };
  }, [enabled]);

  return {
    isConnected,
    lastMessage,
  };
}
