import { storage } from "../storage";
import { telegramService } from "./TelegramService";
import { getTelegramConfig } from "../utils/telegram-config";
import type { Reminder } from "@shared/schema";

export class ReminderService {
  private intervalHandle: NodeJS.Timeout | null = null;

  async start() {
    if (this.intervalHandle) {
      console.log('[ReminderService] Already running');
      return;
    }

    console.log('[ReminderService] Started - checking every minute');

    this.intervalHandle = setInterval(async () => {
      try {
        await this.checkDueReminders();
      } catch (error) {
        console.error('[ReminderService] Error checking reminders:', error);
      }
    }, 60 * 1000);

    await this.checkDueReminders();
  }

  isRunning(): boolean {
    return this.intervalHandle !== null;
  }

  async checkDueReminders() {
    try {
      const dueReminders = await storage.getDueReminders();

      if (dueReminders.length === 0) {
        return;
      }

      console.log(`[ReminderService] Found ${dueReminders.length} due reminder(s)`);

      for (const reminder of dueReminders) {
        await this.processReminder(reminder);
      }
    } catch (error) {
      console.error('[ReminderService] Error in checkDueReminders:', error);
      throw error;
    }
  }

  private async processReminder(reminder: Reminder) {
    try {
      console.log(`[ReminderService] Processing reminder: ${reminder.title}`);

      if (reminder.telegramEnabled) {
        await this.sendTelegramNotification(reminder);
      }

      if (reminder.repeat && reminder.repeat !== 'none') {
        try {
          const nextTriggerDate = this.calculateNextTrigger(reminder.triggerDate, reminder.repeat);
          await storage.updateReminder(reminder.id, { triggerDate: nextTriggerDate });
          console.log(`[ReminderService] Scheduled next reminder for: ${nextTriggerDate.toISOString()}`);
        } catch (calcError) {
          console.error(`[ReminderService] Unknown repeat pattern "${reminder.repeat}" for reminder ${reminder.id}, disabling:`, calcError);
          await storage.updateReminder(reminder.id, { enabled: false });
        }
      } else {
        await storage.updateReminder(reminder.id, { enabled: false });
        console.log(`[ReminderService] Disabled one-time reminder: ${reminder.title}`);
      }
    } catch (error) {
      console.error(`[ReminderService] Error processing reminder ${reminder.id}:`, error);
    }
  }

  private async sendTelegramNotification(reminder: Reminder) {
    try {
      let botToken: string | undefined;
      let chatId: string | undefined;
      
      const telegramConfig = getTelegramConfig();
      
      if (telegramConfig) {
        botToken = telegramConfig.botToken;
        chatId = telegramConfig.chatId;
      } else {
        const dbSettings = await storage.getFirstTelegramSettings();
        if (dbSettings && dbSettings.enabled) {
          botToken = dbSettings.botToken;
          chatId = dbSettings.chatId;
        }
      }
      
      if (!botToken || !chatId) {
        console.log(`[ReminderService] Telegram not configured (no env vars or DB settings)`);
        return;
      }

      const message = this.formatReminderMessage(reminder);
      
      await telegramService.sendMessage(
        botToken,
        chatId,
        message
      );
      
      console.log(`[ReminderService] Sent Telegram notification for: ${reminder.title}`);
    } catch (error) {
      console.error(`[ReminderService] Error sending Telegram notification:`, error);
    }
  }

  private formatReminderMessage(reminder: Reminder): string {
    let message = `🔔 *Напоминание*\n\n`;
    message += `📌 *${reminder.title}*\n`;
    
    if (reminder.description) {
      message += `\n${reminder.description}\n`;
    }
    
    if (reminder.repeat !== 'none') {
      const repeatText = {
        'daily': 'Ежедневно',
        'weekly': 'Еженедельно',
        'monthly': 'Ежемесячно'
      }[reminder.repeat] || reminder.repeat;
      message += `\n🔄 Повтор: ${repeatText}`;
    }
    
    return message;
  }

  private calculateNextTrigger(currentDate: Date, repeat: string): Date {
    const next = new Date(currentDate);

    switch (repeat) {
      case 'daily':
        next.setDate(next.getDate() + 1);
        break;
      case 'weekly':
        next.setDate(next.getDate() + 7);
        break;
      case 'monthly':
        next.setMonth(next.getMonth() + 1);
        break;
      default:
        throw new Error(`Unknown repeat pattern: ${repeat}`);
    }

    return next;
  }

  async snoozeReminder(reminderId: string, minutes: number = 10) {
    try {
      const reminder = await storage.getReminder(reminderId);
      if (!reminder) {
        throw new Error(`Reminder ${reminderId} not found`);
      }

      const newTriggerDate = new Date();
      newTriggerDate.setMinutes(newTriggerDate.getMinutes() + minutes);

      await storage.updateReminder(reminderId, { 
        triggerDate: newTriggerDate,
        enabled: true 
      });

      console.log(`[ReminderService] Snoozed reminder ${reminderId} for ${minutes} minutes`);
      return newTriggerDate;
    } catch (error) {
      console.error(`[ReminderService] Error snoozing reminder:`, error);
      throw error;
    }
  }
}

export const reminderService = new ReminderService();
