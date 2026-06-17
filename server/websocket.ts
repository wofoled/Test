import { WebSocketServer, WebSocket } from "ws";
import type { Server, IncomingMessage } from "http";
import { log } from "./vite";
import session from "express-session";
import { sessionConfig } from "./session";
import type { IStorage } from "./storage";
import { insertMetricSchema } from "@shared/schema";

let evaluateTriggersAsyncFn: ((serverId: string, metric: any, server: any) => void) | null = null;

export function setEvaluateTriggersAsync(fn: (serverId: string, metric: any, server: any) => void): void {
  evaluateTriggersAsyncFn = fn;
}

const sessionParser = session(sessionConfig);

interface AgentWebSocket extends WebSocket {
  serverId: string;
  type: 'agent';
  isAlive: boolean;
  lastHeardFrom: number; // Timestamp of last message/pong received from agent
}

interface BrowserWebSocket extends WebSocket {
  userId: string;
  type: 'browser';
  isAlive: boolean;
}

interface TerminalWebSocket extends WebSocket {
  userId: string;
  serverId: string;
  sessionId: string;
  type: 'terminal';
  isAlive: boolean;
}

const agentClients = new Map<string, AgentWebSocket>();
const browserClients = new Set<BrowserWebSocket>();
const terminalClients = new Map<string, TerminalWebSocket>();
const pendingCommands = new Map<string, string>();
// Buffer for command results that arrived while no browser was connected (#9)
const pendingCommandResults: any[] = [];
const MAX_PENDING_COMMAND_RESULTS = 50;
// Track pending acknowledgments for command delivery verification
interface PendingAck {
  command: any;
  serverId: string;
  attempts: number;
  timer: NodeJS.Timeout;
}
const pendingAcks = new Map<string, PendingAck>();
// Track completed commands to prevent duplicate broadcasts (e.g., late results after timeout)
const completedCommands = new Set<string>();
const ACK_TIMEOUT = 5000; // 5 seconds to receive acknowledgment
const MAX_ACK_RETRIES = 2; // Maximum retry attempts
let pingInterval: NodeJS.Timeout | null = null;
let storage: IStorage | null = null;

// Clean up pending acks for a disconnected/errored agent
function cleanupPendingAcksForServer(serverId: string): void {
  const toCleanup: string[] = [];
  
  pendingAcks.forEach((ack, commandId) => {
    if (ack.serverId === serverId) {
      toCleanup.push(commandId);
    }
  });
  
  if (toCleanup.length > 0) {
    log(`Cleaning up ${toCleanup.length} pending acks for disconnected agent ${serverId}`);
    
    toCleanup.forEach(commandId => {
      const ack = pendingAcks.get(commandId);
      if (ack) {
        clearTimeout(ack.timer);
        pendingAcks.delete(commandId);
        
        // Also clean up pending command and notify clients
        if (pendingCommands.has(commandId)) {
          pendingCommands.delete(commandId);
          
          // Mark as completed to prevent late results
          completedCommands.add(commandId);
          
          broadcastToClients({
            type: 'command_completed',
            serverId,
            commandId,
            command: ack.command?.action || '',
            success: false,
            error: 'Agent disconnected while command was pending',
            data: null
          });
        }
      }
    });
  }
}

// Periodic cleanup of completedCommands to prevent memory leak
// Remove entries older than 10 minutes (commands should complete much faster)
setInterval(() => {
  const COMPLETED_RETENTION_MS = 10 * 60 * 1000; // 10 minutes
  const completedArray = Array.from(completedCommands);
  
  // Since we don't track timestamps, we'll just keep the most recent N entries
  // This is a simple LRU-like approach
  const MAX_COMPLETED_ENTRIES = 1000;
  
  if (completedCommands.size > MAX_COMPLETED_ENTRIES) {
    const entriesToRemove = completedCommands.size - MAX_COMPLETED_ENTRIES;
    let removed = 0;
    
    for (const commandId of completedArray) {
      if (removed >= entriesToRemove) break;
      completedCommands.delete(commandId);
      removed++;
    }
    
    log(`[Cleanup] Removed ${removed} old entries from completedCommands (${completedCommands.size} remaining)`);
  }
}, 5 * 60 * 1000); // Run every 5 minutes

export function setStorage(storageInstance: IStorage): void {
  storage = storageInstance;
}

export function setupWebSocket(server: Server): void {
  // Create WebSocket servers in noServer mode to avoid conflicts
  const wssBrowser = new WebSocketServer({ noServer: true });
  const wssAgent = new WebSocketServer({ noServer: true });
  const wssTerminal = new WebSocketServer({ noServer: true });

  // Single upgrade handler that routes to the correct WebSocket server
  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '', `http://${request.headers.host}`).pathname;
    log(`[HTTP Upgrade] Request: ${request.url} | Path: ${pathname}`);

    if (pathname === '/ws') {
      // Browser WebSocket - verify session
      sessionParser(request as any, {} as any, () => {
        const req = request as IncomingMessage & { session?: any };
        if (req.session && req.session.userId) {
          wssBrowser.handleUpgrade(request, socket, head, (ws) => {
            wssBrowser.emit('connection', ws, request);
          });
        } else {
          log(`[WebSocket] Browser connection rejected - not authenticated`);
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
        }
      });
    } else if (pathname === '/ws-agent') {
      // Agent WebSocket - verify API key
      handleAgentUpgrade(request, socket, head, wssAgent);
    } else if (pathname === '/ws-terminal') {
      // Terminal WebSocket - verify session
      sessionParser(request as any, {} as any, () => {
        const req = request as IncomingMessage & { session?: any };
        if (req.session && req.session.userId) {
          wssTerminal.handleUpgrade(request, socket, head, (ws) => {
            wssTerminal.emit('connection', ws, request);
          });
        } else {
          log(`[WebSocket] Terminal connection rejected - not authenticated`);
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
        }
      });
    } else {
      log(`[WebSocket] Unknown path: ${pathname} - destroying socket`);
      socket.destroy();
    }
  });

  // Helper function to handle agent upgrade with async API key verification
  async function handleAgentUpgrade(request: IncomingMessage, socket: any, head: Buffer, wss: WebSocketServer) {
    try {
      let apiKey: string | undefined = request.headers['x-api-key'] as string | undefined;
      log(`[WebSocket Agent] API Key from header: ${apiKey ? 'present' : 'missing'}`);
      
      if (!apiKey && request.url) {
        try {
          const url = new URL(request.url, `http://${request.headers.host}`);
          apiKey = url.searchParams.get('api_key') ?? undefined;
          log(`[WebSocket Agent] API Key from query: ${apiKey ? apiKey.substring(0, 8) + '...' : 'missing'}`);
        } catch (e) {
          log(`[WebSocket Agent] URL parse error: ${e}`);
        }
      }
      
      if (!apiKey) {
        log(`[WebSocket Agent] No API key - rejecting`);
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      
      if (!storage) {
        log(`[WebSocket Agent] Storage not initialized - rejecting`);
        socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
        socket.destroy();
        return;
      }
      
      log(`[WebSocket Agent] Looking up server by API key: ${apiKey.substring(0, 8)}...`);
      const serverRecord = await storage.getServerByApiKey(apiKey);
      
      if (serverRecord) {
        log(`[WebSocket Agent] ✓ Server found: ${serverRecord.id} - completing handshake`);
        (request as any).serverId = serverRecord.id;
        
        wss.handleUpgrade(request, socket, head, (ws) => {
          log(`[WebSocket Agent] ✓ Handshake complete, emitting connection event`);
          wss.emit('connection', ws, request);
        });
      } else {
        log(`[WebSocket Agent] ✗ Server not found for API key - rejecting`);
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
      }
    } catch (error) {
      log(`[WebSocket Agent] Error during upgrade: ${error}`);
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  }

  wssBrowser.on("connection", (ws: WebSocket, req: IncomingMessage & { session?: any }) => {
    const browserWs = ws as BrowserWebSocket;
    
    if (req.session && req.session.userId) {
      browserWs.userId = req.session.userId;
      browserWs.type = 'browser';
      browserWs.isAlive = true;
      
      browserClients.add(browserWs);
      log(`Browser WebSocket connected. User: ${browserWs.userId}. Total: ${browserClients.size}`);

      // Flush any command results buffered while no browser was connected
      if (pendingCommandResults.length > 0) {
        const toFlush = pendingCommandResults.splice(0);
        log(`[Command Result] Flushing ${toFlush.length} buffered results to reconnected browser`);
        for (const msg of toFlush) {
          if (browserWs.readyState === WebSocket.OPEN) {
            browserWs.send(JSON.stringify(msg));
          }
        }
      }
    }

    browserWs.on("pong", () => {
      browserWs.isAlive = true;
    });

    browserWs.on("close", () => {
      browserClients.delete(browserWs);
      log(`Browser WebSocket disconnected. Total: ${browserClients.size}`);
    });

    browserWs.on("error", (error) => {
      log(`Browser WebSocket error: ${error.message}`);
      browserClients.delete(browserWs);
    });
  });

  wssAgent.on("connection", async (ws: WebSocket, req: IncomingMessage & { serverId?: string }) => {
    const agentWs = ws as AgentWebSocket;
    
    if (req.serverId) {
      agentWs.serverId = req.serverId;
      agentWs.type = 'agent';
      agentWs.isAlive = true;
      agentWs.lastHeardFrom = Date.now();
      
      agentClients.set(req.serverId, agentWs);
      log(`Agent WebSocket connected. Server: ${req.serverId}. Total agents: ${agentClients.size}`);
      
      if (storage) {
        await storage.updateServerStatus(req.serverId, 'online', new Date());
        broadcastServerStatus(req.serverId, 'online');
      }
    }

    agentWs.on("message", (data: Buffer) => {
      try {
        agentWs.lastHeardFrom = Date.now(); // Update last heard from timestamp
        const message = JSON.parse(data.toString());
        handleAgentMessage(agentWs, message).catch(error => {
          log(`Error handling agent message: ${error}`);
        });
      } catch (error) {
        log(`Error parsing agent message: ${error}`);
      }
    });

    agentWs.on("pong", () => {
      agentWs.isAlive = true;
      agentWs.lastHeardFrom = Date.now(); // Update last heard from timestamp
    });

    agentWs.on("close", async () => {
      const serverId = agentWs.serverId;
      agentClients.delete(serverId);
      log(`Agent WebSocket disconnected. Server: ${serverId}. Total agents: ${agentClients.size}`);
      
      // Clean up pending acks for this agent to avoid zombie retries
      cleanupPendingAcksForServer(serverId);
      
      if (storage) {
        await storage.updateServerStatus(serverId, 'offline', new Date());
        broadcastServerStatus(serverId, 'offline');
      }
    });

    agentWs.on("error", async (error) => {
      log(`Agent WebSocket error: ${error.message}`);
      const serverId = agentWs.serverId;
      agentClients.delete(serverId);
      
      // Clean up pending acks for this agent to avoid zombie retries
      cleanupPendingAcksForServer(serverId);
      
      if (storage) {
        await storage.updateServerStatus(serverId, 'offline', new Date());
        broadcastServerStatus(serverId, 'offline');
      }
    });
  });

  if (pingInterval) {
    clearInterval(pingInterval);
  }

  pingInterval = setInterval(() => {
    browserClients.forEach((ws) => {
      if (ws.isAlive === false) {
        browserClients.delete(ws);
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
    
    agentClients.forEach((ws, serverId) => {
      if (ws.isAlive === false) {
        agentClients.delete(serverId);
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
    
    terminalClients.forEach((ws, sessionId) => {
      if (ws.isAlive === false) {
        terminalClients.delete(sessionId);
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
  }, 15000); // Reduced from 30s to 15s for faster stale connection detection

  wssTerminal.on("connection", (ws: WebSocket, req: IncomingMessage & { session?: any; url?: string }) => {
    const terminalWs = ws as TerminalWebSocket;
    
    const url = new URL(req.url || '', `http://${req.headers.host}`);
    const serverId = url.searchParams.get('serverId');
    const sessionId = url.searchParams.get('sessionId') || `term-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    
    if (!serverId) {
      ws.close(1008, "Missing serverId");
      return;
    }
    
    if (!req.session || !req.session.userId) {
      ws.close(1008, "Not authenticated");
      return;
    }
    
    terminalWs.userId = req.session.userId;
    terminalWs.serverId = serverId;
    terminalWs.sessionId = sessionId;
    terminalWs.type = 'terminal';
    terminalWs.isAlive = true;
    
    terminalClients.set(sessionId, terminalWs);
    log(`Terminal WebSocket connected. Server: ${serverId}, Session: ${sessionId}`);
    
    sendCommandToAgent(serverId, {
      type: 'command',
      commandId: crypto.randomUUID(),
      commandType: 'terminal',
      action: 'start',
      sessionId: sessionId,
      params: {
        cols: 80,
        rows: 24,
        sessionId: sessionId
      }
    });

    terminalWs.on("message", (data: Buffer) => {
      try {
        const message = JSON.parse(data.toString());
        
        if (message.type === 'input') {
          sendCommandToAgent(serverId, {
            type: 'command',
            commandId: crypto.randomUUID(),
            commandType: 'terminal',
            action: 'input',
            sessionId: sessionId,
            params: {
              data: message.data,
              sessionId: sessionId
            }
          });
        } else if (message.type === 'resize') {
          sendCommandToAgent(serverId, {
            type: 'command',
            commandId: crypto.randomUUID(),
            commandType: 'terminal',
            action: 'resize',
            sessionId: sessionId,
            params: {
              cols: message.cols,
              rows: message.rows,
              sessionId: sessionId
            }
          });
        }
      } catch (error) {
        log(`Error parsing terminal message: ${error}`);
      }
    });

    terminalWs.on("pong", () => {
      terminalWs.isAlive = true;
    });

    terminalWs.on("close", () => {
      terminalClients.delete(sessionId);
      log(`Terminal WebSocket disconnected. Session: ${sessionId}`);
      
      sendCommandToAgent(serverId, {
        type: 'command',
        commandId: crypto.randomUUID(),
        commandType: 'terminal',
        action: 'stop',
        sessionId: sessionId,
        params: {
          sessionId: sessionId
        }
      });
    });

    terminalWs.on("error", (error) => {
      log(`Terminal WebSocket error: ${error.message}`);
      terminalClients.delete(sessionId);
    });
  });

  log("WebSocket servers initialized: /ws (browsers), /ws-agent (agents), /ws-terminal (terminals) with ping/pong (15s interval)");
}

function snakeToCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

const numericMetricFields = new Set([
  'cpuUsage', 'cpuCores', 'ramUsed', 'ramTotal', 'diskUsed', 'diskTotal',
  'diskReadBytes', 'diskWriteBytes', 'networkRx', 'networkTx', 'uptime',
  'processes', 'dockerContainersTotal', 'dockerContainersRunning',
  'dockerContainersStopped', 'dockerCpuUsageTotal', 'dockerRamUsageTotal',
  'cpuTemperature', 'cpu', 'ram', 'pid', 'value'
]);

const integerMetricFields = new Set([
  'cpuCores', 'uptime', 'processes', 'dockerContainersTotal', 
  'dockerContainersRunning', 'dockerContainersStopped', 'pid',
  'ramUsed', 'ramTotal', 'diskUsed', 'diskTotal', 'networkRx', 'networkTx',
  'diskReadBytes', 'diskWriteBytes', 'dockerRamUsageTotal'
]);

function coerceToNumber(value: any, fieldName?: string): any {
  if (typeof value === 'number') {
    if (fieldName && integerMetricFields.has(fieldName)) {
      return Math.round(value);
    }
    return value;
  }
  if (typeof value === 'string' && value !== '' && !isNaN(Number(value))) {
    const num = Number(value);
    if (fieldName && integerMetricFields.has(fieldName)) {
      return Math.round(num);
    }
    return num;
  }
  return value;
}

function transformAgentMetrics(data: any, parentKey?: string): any {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') {
    if (parentKey && numericMetricFields.has(parentKey)) {
      return coerceToNumber(data, parentKey);
    }
    return data;
  }
  
  if (Array.isArray(data)) {
    return data.map(item => transformAgentMetrics(item, parentKey));
  }
  
  const result: any = {};
  for (const [key, value] of Object.entries(data)) {
    const camelKey = snakeToCamelCase(key);
    const transformedValue = transformAgentMetrics(value, camelKey);
    if (numericMetricFields.has(camelKey)) {
      result[camelKey] = coerceToNumber(transformedValue, camelKey);
    } else {
      result[camelKey] = transformedValue;
    }
  }
  return result;
}

async function handleAgentMessage(ws: AgentWebSocket, message: any): Promise<void> {
  const { type } = message;
  
  switch (type) {
    case 'metrics':
      try {
        if (!storage) {
          log(`[WS Metrics] Storage not available, skipping save`);
          broadcastMetrics(ws.serverId, message.data);
          break;
        }
        
        const transformedData = transformAgentMetrics(message.data);
        const validatedData = insertMetricSchema.parse(transformedData);
        const metric = await storage.createMetric(ws.serverId, validatedData);
        await storage.updateServerStatus(ws.serverId, "online", new Date());
        
        broadcastMetrics(ws.serverId, metric);
        broadcastServerStatus(ws.serverId, "online");
        
        if (evaluateTriggersAsyncFn) {
          const server = await storage.getServer(ws.serverId);
          if (server) {
            setImmediate(() => {
              evaluateTriggersAsyncFn!(ws.serverId, metric, server);
            });
          }
        }
        
        log(`[WS Metrics] Saved and broadcast metrics for server ${ws.serverId}`);
      } catch (error) {
        if (error instanceof Error && error.name === 'ZodError') {
          log(`[WS Metrics] Schema validation failed for server ${ws.serverId}: ${error.message}`);
          log(`[WS Metrics] Received data keys: ${Object.keys(message.data || {}).join(', ')}`);
        } else {
          log(`[WS Metrics] Error processing metrics for server ${ws.serverId}: ${error}`);
        }
        broadcastMetrics(ws.serverId, message.data);
      }
      break;
      
    case 'command_result':
      const commandIdShort = message.commandId?.substring(0, 8) || 'unknown';
      
      // Try to get command action from pendingCommands first, then fallback to message.action
      // This ensures we can identify the command even if pendingCommands was cleared
      let commandAction = pendingCommands.get(message.commandId);
      const actionFromMessage = message.action;
      
      // For agent.force_update, we need to allow multiple responses:
      // 1. First response: "downloading" status when update is initiated
      // 2. Second/final response: "complete" or "failed" status after update finishes
      const isForceUpdate = actionFromMessage === 'agent.force_update' || commandAction === 'agent.force_update';
      const status = message.data?.status;
      const isTerminalStatus = status === 'complete' || status === 'failed' || message.success === false;
      
      // Check if command was already completed (prevents duplicate broadcasts for late results)
      // But allow force_update terminal status to pass through
      if (completedCommands.has(message.commandId)) {
        if (isForceUpdate && isTerminalStatus) {
          log(`[Command Result] Allowing force_update terminal status for ${commandIdShort}... (status: ${status || 'error'})`);
        } else {
          log(`[Command Result] Ignoring late/duplicate result for ${commandIdShort}... from agent ${ws.serverId} - already completed`);
          break;
        }
      }
      
      // Log command result receipt
      if (commandAction) {
        log(`[Command Result] Received result for ${commandAction} (${commandIdShort}...) from agent ${ws.serverId} - success: ${message.success}`);
        pendingCommands.delete(message.commandId);
      } else if (actionFromMessage) {
        log(`[Command Result] Received result for ${actionFromMessage} (${commandIdShort}...) from agent ${ws.serverId} (using action from message) - success: ${message.success}`);
        commandAction = actionFromMessage;
      } else {
        log(`[Command Result] WARNING: Received result for unknown command ${commandIdShort}... from agent ${ws.serverId} - no action available`);
      }
      
      // Mark command as completed to prevent duplicate broadcasts
      // For force_update, only mark as completed when we receive a terminal status
      if (!isForceUpdate || isTerminalStatus) {
        completedCommands.add(message.commandId);
      }
      
      // Broadcast result to clients
      // Use commandAction from pendingCommands or fallback to message.action
      const commandResultMsg = {
        type: 'command_completed',
        serverId: ws.serverId,
        commandId: message.commandId,
        command: commandAction || '',
        success: message.success,
        data: message.data,
        error: message.error
      };

      if (browserClients.size === 0) {
        // No browser connected — buffer the result so it can be delivered on reconnect
        pendingCommandResults.push(commandResultMsg);
        if (pendingCommandResults.length > MAX_PENDING_COMMAND_RESULTS) {
          pendingCommandResults.shift();
        }
        log(`[Command Result] No browser connected, buffered result for ${commandIdShort}... (${pendingCommandResults.length} buffered)`);
      } else {
        broadcastToClients(commandResultMsg);
      }
      break;
    
    case 'command_received':
      // Agent acknowledged receiving the command - this confirms delivery
      const cmdId = message.commandId;
      log(`Agent ${ws.serverId} acknowledged command ${cmdId?.substring(0, 8) || 'unknown'}...: ${message.action}`);
      
      // Clear the pending ack timer since command was received
      if (cmdId && pendingAcks.has(cmdId)) {
        const pendingAck = pendingAcks.get(cmdId)!;
        clearTimeout(pendingAck.timer);
        pendingAcks.delete(cmdId);
        log(`Cleared pending ack for command ${cmdId.substring(0, 8)}...`);
      }
      break;
      
    case 'log_stream':
      broadcastToClients({
        type: 'log_update',
        serverId: ws.serverId,
        streamId: message.streamId,
        lines: message.lines
      });
      break;
      
    case 'ping':
      ws.send(JSON.stringify({
        type: 'pong',
        timestamp: new Date().toISOString()
      }));
      break;
      
    case 'terminal_output':
      const terminalWs = terminalClients.get(message.sessionId);
      if (terminalWs && terminalWs.readyState === WebSocket.OPEN) {
        terminalWs.send(JSON.stringify({
          type: 'terminal_output',
          sessionId: message.sessionId,
          data: message.data
        }));
      }
      break;

    case 'logs_stream_output':
      broadcastToClients({
        type: 'log_update',
        serverId: ws.serverId,
        sessionId: message.sessionId,
        line: message.line
      });
      break;

    case 'terminal_exit': {
      const exitTerminalWs = terminalClients.get(message.sessionId);
      if (exitTerminalWs && exitTerminalWs.readyState === WebSocket.OPEN) {
        exitTerminalWs.send(JSON.stringify({
          type: 'terminal_exit',
          sessionId: message.sessionId,
          code: message.code
        }));
      }
      terminalClients.delete(message.sessionId);
      break;
    }

    default:
      log(`Unknown message type from agent ${ws.serverId}: ${type}`);
  }
}

function broadcastToClients(message: any): void {
  const messageStr = JSON.stringify(message);
  browserClients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(messageStr);
    }
  });
}

export function broadcastMetrics(serverId: string, metrics: any): void {
  broadcastToClients({
    type: "metrics",
    serverId,
    data: metrics,
  });
}

export function broadcastTriggerAlert(serverId: string, trigger: any): void {
  broadcastToClients({
    type: "trigger_alert",
    serverId,
    data: trigger,
  });
}

export function broadcastServerStatus(serverId: string, status: string): void {
  broadcastToClients({
    type: "server_status",
    serverId,
    status,
  });
}

/**
 * Sends a command to an agent over WebSocket.
 * 
 * IMPORTANT: Docker Command Timeouts
 * -----------------------------------
 * Docker operations (especially pull, prune, and image operations) can take a long time to complete.
 * The current implementation has a 60-second timeout for pending commands (line 555).
 * 
 * However, Docker operations may require longer timeouts:
 * - docker pull: Can take minutes for large images
 * - docker prune: Can take a long time with many resources
 * - docker build: Can take very long for complex builds
 * 
 * The frontend implements separate 30-second timeouts for different Docker operations,
 * but these are UI-only and don't affect the backend processing.
 * 
 * Consider implementing operation-specific timeouts or allowing configurable timeouts
 * for long-running Docker commands to prevent premature cleanup of pending commands.
 */
// Internal function to actually send command and set up acknowledgment tracking
function sendCommandInternal(serverId: string, command: any, attempts: number): boolean {
  const agent = agentClients.get(serverId);
  
  if (!agent) {
    log(`Cannot send command to agent ${serverId}: agent not found in connected clients`);
    return false;
  }
  
  if (agent.readyState !== WebSocket.OPEN) {
    log(`Cannot send command to agent ${serverId}: WebSocket not open (state: ${agent.readyState})`);
    return false;
  }
  
  const commandStr = JSON.stringify(command);
  const commandIdShort = command.commandId?.substring(0, 8) || 'no-id';
  const now = Date.now();
  const timeSinceLastHeard = now - (agent.lastHeardFrom || 0);
  
  log(`Sending command to agent ${serverId}: ${command.action} (${commandIdShort}...), attempt ${attempts + 1}, payload: ${commandStr.length} bytes, last heard: ${Math.round(timeSinceLastHeard / 1000)}s ago`);
  
  // Use callback form of send() to detect transmission errors
  agent.send(commandStr, (error) => {
    if (error) {
      log(`ERROR: Failed to transmit command to agent ${serverId}: ${error.message}`);
      // Clean up pending ack if exists
      if (command.commandId && pendingAcks.has(command.commandId)) {
        const pendingAck = pendingAcks.get(command.commandId)!;
        clearTimeout(pendingAck.timer);
        pendingAcks.delete(command.commandId);
      }
      // Notify clients
      if (command.commandId && pendingCommands.has(command.commandId)) {
        pendingCommands.delete(command.commandId);
        broadcastToClients({
          type: 'command_completed',
          serverId,
          commandId: command.commandId,
          command: command.action || '',
          success: false,
          error: `Failed to send command: ${error.message}`,
          data: null
        });
      }
    } else {
      log(`Command transmitted to agent ${serverId}: ${command.action} (${commandIdShort}...) - awaiting acknowledgment`);
    }
  });
  
  return true;
}

// Handle acknowledgment timeout - retry or fail
function handleAckTimeout(commandId: string): void {
  const pendingAck = pendingAcks.get(commandId);
  if (!pendingAck) return;
  
  const { command, serverId, attempts } = pendingAck;
  const commandIdShort = commandId.substring(0, 8);
  
  log(`No acknowledgment received for command ${commandIdShort}... after ${ACK_TIMEOUT}ms (attempt ${attempts + 1})`);
  
  pendingAcks.delete(commandId);
  
  if (attempts < MAX_ACK_RETRIES) {
    // Retry sending the command
    log(`Retrying command ${commandIdShort}... (attempt ${attempts + 2}/${MAX_ACK_RETRIES + 1})`);
    
    // Set up new ack timer for retry
    const timer = setTimeout(() => handleAckTimeout(commandId), ACK_TIMEOUT);
    pendingAcks.set(commandId, {
      command,
      serverId,
      attempts: attempts + 1,
      timer
    });
    
    sendCommandInternal(serverId, command, attempts + 1);
  } else {
    // Max retries exceeded - command delivery failed
    log(`Command ${commandIdShort}... failed after ${MAX_ACK_RETRIES + 1} attempts - agent not responding`);
    
    // Clean up pending command
    if (pendingCommands.has(commandId)) {
      pendingCommands.delete(commandId);
    }
    
    // Notify clients of failure
    broadcastToClients({
      type: 'command_completed',
      serverId,
      commandId,
      command: command.action || '',
      success: false,
      error: `Command not delivered: agent not responding after ${MAX_ACK_RETRIES + 1} attempts`,
      data: null
    });
  }
}

export function sendCommandToAgent(serverId: string, command: any): boolean {
  const agent = agentClients.get(serverId);
  
  if (!agent) {
    log(`Cannot send command to agent ${serverId}: agent not found in connected clients`);
    return false;
  }
  
  if (agent.readyState !== WebSocket.OPEN) {
    log(`Cannot send command to agent ${serverId}: WebSocket not open (state: ${agent.readyState})`);
    return false;
  }
  
  // Check connection freshness - warn if we haven't heard from agent recently
  // With 15s ping interval, we should hear from agents every ~15s if connection is healthy
  const now = Date.now();
  const timeSinceLastHeard = now - (agent.lastHeardFrom || 0);
  const STALE_THRESHOLD = 20000; // 20 seconds (should get pong every 15s)
  
  if (timeSinceLastHeard > STALE_THRESHOLD) {
    log(`WARNING: Agent ${serverId} connection may be stale (last heard ${Math.round(timeSinceLastHeard / 1000)}s ago)`);
    // Send a ping to verify connection is alive
    try {
      agent.ping();
    } catch (pingErr) {
      log(`Failed to send ping to agent ${serverId}: ${pingErr}`);
    }
  }
  
  try {
    if (command.commandId && command.action) {
      // Determine timeout based on command type
      // Docker operations (especially with stats) can take longer
      let timeout = 60000; // Default 60 seconds
      
      if (command.action && command.action.startsWith('docker.')) {
        timeout = 120000; // 120 seconds for Docker commands
        log(`Docker command detected: ${command.action}, using extended timeout ${timeout}ms`);
      }
      
      pendingCommands.set(command.commandId, command.action);
      log(`[Command Tracking] Added to pendingCommands: ${command.action} (${command.commandId.substring(0, 8)}...) - total pending: ${pendingCommands.size}`);
      
      // Set up acknowledgment timeout with retry logic
      const ackTimer = setTimeout(() => handleAckTimeout(command.commandId), ACK_TIMEOUT);
      pendingAcks.set(command.commandId, {
        command,
        serverId,
        attempts: 0,
        timer: ackTimer
      });
      
      // Also set up overall command timeout (for when agent receives but execution is slow)
      setTimeout(() => {
        // Only timeout if command hasn't completed
        if (pendingCommands.has(command.commandId) && !completedCommands.has(command.commandId)) {
          log(`Command ${command.action} (${command.commandId.substring(0, 8)}...) execution timed out after ${timeout}ms`);
          pendingCommands.delete(command.commandId);
          
          // Clean up any remaining ack tracking
          if (pendingAcks.has(command.commandId)) {
            const ack = pendingAcks.get(command.commandId)!;
            clearTimeout(ack.timer);
            pendingAcks.delete(command.commandId);
          }
          
          // Mark as completed to prevent late results from broadcasting
          completedCommands.add(command.commandId);
          
          broadcastToClients({
            type: 'command_completed',
            serverId,
            commandId: command.commandId,
            command: command.action,
            success: false,
            error: `Command execution timed out after ${timeout / 1000} seconds`,
            data: null
          });
        }
      }, timeout);
    }
    
    return sendCommandInternal(serverId, command, 0);
  } catch (error) {
    log(`Error sending command to agent ${serverId}: ${error}`);
    return false;
  }
}

export function isAgentConnected(serverId: string): boolean {
  const agent = agentClients.get(serverId);
  return agent !== undefined && agent.readyState === WebSocket.OPEN;
}

export function getAgentConnectionStatus(serverId: string): boolean {
  return isAgentConnected(serverId);
}

export function getConnectedAgents(): string[] {
  return Array.from(agentClients.keys());
}
