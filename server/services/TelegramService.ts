/**
 * TelegramService handles communication with the Telegram Bot API.
 * 
 * Configuration is loaded from environment variables:
 * - TELEGRAM_BOT_TOKEN: Bot authentication token
 * - TELEGRAM_CHAT_ID: Default chat/channel ID for notifications
 * 
 * Use getTelegramConfig() from utils/telegram-config.ts to retrieve
 * the current configuration.
 * 
 * Example usage:
 * 
 * import { getTelegramConfig } from '../utils/telegram-config';
 * 
 * const config = getTelegramConfig();
 * if (config) {
 *   await telegramService.sendMessage(config.botToken, config.chatId, message);
 * }
 */
export class TelegramService {
  private baseUrl = "https://api.telegram.org/bot";

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /**
   * Sends a message via Telegram Bot API
   * @param botToken - Bot token
   * @param chatId - Chat ID to send message to
   * @param message - Message text (supports HTML formatting)
   * @returns True if message was sent successfully
   */
  async sendMessage(botToken: string, chatId: string, message: string): Promise<boolean> {
    try {
      console.log("[Telegram] Attempting to send message...");
      console.log("[Telegram] Bot token length:", botToken?.length || 0);
      console.log("[Telegram] Chat ID:", chatId);
      console.log("[Telegram] Message length:", message?.length || 0);

      if (!botToken || botToken.trim() === "") {
        console.error("[Telegram] Error: Bot token is empty or undefined");
        return false;
      }

      if (!chatId || chatId.trim() === "") {
        console.error("[Telegram] Error: Chat ID is empty or undefined");
        return false;
      }

      const url = `${this.baseUrl}${botToken}/sendMessage`;
      console.log("[Telegram] API URL:", url.replace(botToken, "***TOKEN***"));

      const parsedChatId = /^-?\d+$/.test(chatId) ? parseInt(chatId, 10) : chatId;
      
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: parsedChatId,
          text: message,
          parse_mode: "HTML",
        }),
      });

      const data = await response.json();
      console.log("[Telegram] API Response status:", response.status);
      console.log("[Telegram] API Response ok:", data.ok);
      
      if (!data.ok) {
        console.error("[Telegram] API Error:", data.description || "Unknown error");
        console.error("[Telegram] Error code:", data.error_code);
      } else {
        console.log("[Telegram] Message sent successfully! Message ID:", data.result?.message_id);
      }

      return data.ok === true;
    } catch (error) {
      console.error("[Telegram] Error sending message:", error);
      if (error instanceof Error) {
        console.error("[Telegram] Error name:", error.name);
        console.error("[Telegram] Error message:", error.message);
        console.error("[Telegram] Error stack:", error.stack);
      }
      return false;
    }
  }

  /**
   * Validates a Telegram bot token
   * @param botToken - Bot token
   * @returns Validation result with bot username if valid
   */
  async validateToken(botToken: string): Promise<{ valid: boolean; botUsername?: string; error?: string }> {
    try {
      const url = `${this.baseUrl}${botToken}/getMe`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.ok) {
        return {
          valid: true,
          botUsername: data.result?.username,
        };
      } else {
        return {
          valid: false,
          error: data.description || "Invalid bot token",
        };
      }
    } catch (error) {
      console.error("[Telegram] Error validating token:", error);
      return {
        valid: false,
        error: "Failed to connect to Telegram API",
      };
    }
  }

  /**
   * Retrieves the chat ID from the most recent message sent to the bot
   * @param botToken - Bot token
   * @returns Chat ID if found, or error message
   */
  async getChatId(botToken: string): Promise<{ chatId?: string; error?: string }> {
    try {
      const url = `${this.baseUrl}${botToken}/getUpdates?limit=1&offset=-1`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.ok && data.result && data.result.length > 0) {
        const chatId = data.result[0].message?.chat?.id?.toString();
        if (chatId) {
          return { chatId };
        } else {
          return { error: "No chat ID found. Please send a message to the bot first." };
        }
      } else {
        return { error: "No messages found. Please send a message to the bot first." };
      }
    } catch (error) {
      console.error("[Telegram] Error getting chat ID:", error);
      return { error: "Failed to get chat ID from Telegram API" };
    }
  }

  /**
   * Sends a message with retry logic
   * @param botToken - Bot token
   * @param chatId - Chat ID to send message to
   * @param message - Message text
   * @param maxRetries - Maximum number of retry attempts (default: 3)
   * @returns True if message was sent successfully
   */
  async sendMessageWithRetry(
    botToken: string,
    chatId: string,
    message: string,
    maxRetries: number = 3
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const success = await this.sendMessage(botToken, chatId, message);
      if (success) {
        return true;
      }

      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      }
    }

    return false;
  }

  private getMetricUnit(metricType: string): string {
    const byteMetrics = ["network_rx", "network_tx", "disk_io_read", "disk_io_write"];
    return byteMetrics.includes(metricType) ? "MB" : "%";
  }

  private getMetricLabel(metricType: string): string {
    const labels: Record<string, string> = {
      cpu: "CPU",
      ram: "RAM",
      disk: "Диск",
      network_rx: "Сеть RX (входящий)",
      network_tx: "Сеть TX (исходящий)",
      disk_io_read: "Диск I/O (чтение)",
      disk_io_write: "Диск I/O (запись)",
      process: "Процесс",
      docker: "Docker Container"
    };
    return labels[metricType] || metricType.toUpperCase();
  }

  formatAlertMessage(serverName: string, triggerName: string, metricType: string, threshold: number, currentValue: number): string {
    const unit = this.getMetricUnit(metricType);
    const label = this.getMetricLabel(metricType);
    const safeServerName = this.escapeHtml(serverName);
    const safeTriggerName = this.escapeHtml(triggerName);
    return `🚨 <b>Алерт: ${safeServerName}</b>\n\n` +
           `Триггер: ${safeTriggerName}\n` +
           `Метрика: ${label}\n` +
           `Порог: ${threshold}${unit}\n` +
           `Текущее значение: ${currentValue}${unit}\n\n` +
           `Время: ${new Date().toLocaleString("ru-RU")}`;
  }

  formatRecoveryMessage(serverName: string, triggerName: string, metricType: string, threshold: number, currentValue: number): string {
    const unit = this.getMetricUnit(metricType);
    const label = this.getMetricLabel(metricType);
    const safeServerName = this.escapeHtml(serverName);
    const safeTriggerName = this.escapeHtml(triggerName);
    return `✅ <b>Восстановлено: ${safeServerName}</b>\n\n` +
           `Триггер: ${safeTriggerName}\n` +
           `Метрика: ${label}\n` +
           `Порог: ${threshold}${unit}\n` +
           `Текущее значение: ${currentValue}${unit}\n\n` +
           `Время: ${new Date().toLocaleString("ru-RU")}`;
  }

  formatReminderMessage(title: string, description?: string): string {
    const safeTitle = this.escapeHtml(title);
    const safeDescription = description ? this.escapeHtml(description) : "";
    return `🔔 <b>Напоминание</b>\n\n` +
           `<b>${safeTitle}</b>\n` +
           (safeDescription ? `\n${safeDescription}\n` : "") +
           `\nВремя: ${new Date().toLocaleString("ru-RU")}`;
  }

  formatBackupMessage(success: boolean, message: string, artifacts?: string[]): string {
    const icon = success ? '✅' : '❌';
    const status = success ? 'успешно выполнен' : 'завершился с ошибкой';
    const safeMessage = this.escapeHtml(message);
    
    let formattedMessage = `${icon} <b>Backup ${status}</b>\n\n` +
           `Дата: ${new Date().toLocaleString('ru-RU')}\n`;
    
    if (success && artifacts && artifacts.length > 0) {
      formattedMessage += `Артефакты: ${artifacts.length}\n`;
      if (artifacts.length <= 3) {
        formattedMessage += artifacts.map(a => `  • ${this.escapeHtml(a)}`).join('\n');
      }
    } else if (!success) {
      formattedMessage += `Ошибка: ${safeMessage}`;
    }
    
    return formattedMessage;
  }
}

export const telegramService = new TelegramService();
