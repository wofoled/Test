/**
 * Утилита для получения настроек Telegram из переменных окружения
 */

export interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
}

/**
 * Получает настройки Telegram из переменных окружения
 * @returns Объект с настройками или null если Telegram не настроен
 */
export function getTelegramConfig(): TelegramConfig | null {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();

  // Если оба параметра пустые - Telegram не настроен
  if (!botToken || !chatId) {
    return null;
  }

  return {
    enabled: true,
    botToken,
    chatId,
  };
}

/**
 * Проверяет, настроен ли Telegram
 * @returns true если Telegram настроен
 */
export function isTelegramConfigured(): boolean {
  return getTelegramConfig() !== null;
}
