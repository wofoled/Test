import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { sql } from 'drizzle-orm';

export async function ensureDatabaseSchema(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool);

  try {
    console.log('[DB Init] Проверка и синхронизация схемы базы данных...');

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        username TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL
      );
      
      CREATE TABLE IF NOT EXISTS categories (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        password TEXT,
        "order" INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS notes (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        category_id VARCHAR REFERENCES categories(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        priority_level INTEGER NOT NULL DEFAULT 0,
        reminder_date TIMESTAMP,
        "order" INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS notes_category_idx ON notes(category_id);
      CREATE INDEX IF NOT EXISTS notes_updated_at_idx ON notes(updated_at);
      
      CREATE TABLE IF NOT EXISTS site_categories (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        password TEXT,
        "order" INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS sites (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        username TEXT NOT NULL DEFAULT '',
        password TEXT NOT NULL DEFAULT '',
        comment TEXT NOT NULL DEFAULT '',
        importance INTEGER NOT NULL DEFAULT 0,
        category_id VARCHAR REFERENCES site_categories(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        "order" INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS sites_category_idx ON sites(category_id);
      
      CREATE TABLE IF NOT EXISTS file_categories (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        password TEXT,
        "order" INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS files (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        size INTEGER NOT NULL,
        type TEXT NOT NULL,
        auto_category TEXT NOT NULL DEFAULT 'other',
        file_path TEXT NOT NULL,
        category_id VARCHAR REFERENCES file_categories(id) ON DELETE SET NULL,
        is_public BOOLEAN NOT NULL DEFAULT false,
        uploaded_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS files_category_idx ON files(category_id);
      CREATE INDEX IF NOT EXISTS files_uploaded_at_idx ON files(uploaded_at);
      
      CREATE TABLE IF NOT EXISTS server_groups (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#3b82f6',
        "order" INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS servers (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        hostname TEXT,
        api_key TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'offline',
        last_seen TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        group_id VARCHAR REFERENCES server_groups(id) ON DELETE SET NULL,
        internal_ip TEXT,
        external_ip TEXT,
        os_info TEXT,
        cpu_cores INTEGER,
        ram_total BIGINT,
        disk_total BIGINT,
        architecture TEXT,
        agent_version TEXT,
        pending_update BOOLEAN DEFAULT false,
        pending_update_version TEXT,
        pending_update_triggered_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS servers_group_idx ON servers(group_id);
      
      CREATE TABLE IF NOT EXISTS server_tags (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS server_tags_server_idx ON server_tags(server_id);
      CREATE INDEX IF NOT EXISTS server_tags_tag_idx ON server_tags(tag);
      
      CREATE TABLE IF NOT EXISTS metrics (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
        cpu_usage REAL NOT NULL DEFAULT 0,
        cpu_cores INTEGER NOT NULL DEFAULT 0,
        load_average TEXT NOT NULL DEFAULT '0',
        ram_used BIGINT NOT NULL DEFAULT 0,
        ram_total BIGINT NOT NULL DEFAULT 0,
        disk_used BIGINT NOT NULL DEFAULT 0,
        disk_total BIGINT NOT NULL DEFAULT 0,
        network_rx BIGINT NOT NULL DEFAULT 0,
        network_tx BIGINT NOT NULL DEFAULT 0,
        uptime INTEGER NOT NULL DEFAULT 0,
        processes INTEGER NOT NULL DEFAULT 0,
        docker_containers_total INTEGER NOT NULL DEFAULT 0,
        docker_containers_running INTEGER NOT NULL DEFAULT 0,
        docker_containers_stopped INTEGER NOT NULL DEFAULT 0,
        docker_cpu_usage_total REAL NOT NULL DEFAULT 0,
        docker_ram_usage_total BIGINT NOT NULL DEFAULT 0,
        disk_read_bytes BIGINT,
        disk_write_bytes BIGINT,
        cpu_temperature REAL,
        process_metrics JSONB
      );
      CREATE INDEX IF NOT EXISTS metrics_server_idx ON metrics(server_id);
      CREATE INDEX IF NOT EXISTS metrics_timestamp_idx ON metrics(timestamp);
      CREATE INDEX IF NOT EXISTS metrics_server_timestamp_idx ON metrics(server_id, timestamp);
      
      CREATE TABLE IF NOT EXISTS triggers (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        metric_type TEXT NOT NULL,
        condition TEXT NOT NULL,
        threshold INTEGER NOT NULL,
        duration INTEGER NOT NULL DEFAULT 0,
        enabled BOOLEAN NOT NULL DEFAULT true,
        telegram_enabled BOOLEAN NOT NULL DEFAULT false,
        schedule VARCHAR,
        recovery_notification BOOLEAN NOT NULL DEFAULT false,
        snoozed_until TIMESTAMP,
        escalation_interval INTEGER DEFAULT 0,
        last_alert_sent TIMESTAMP,
        process_name TEXT,
        docker_container_id TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS triggers_server_idx ON triggers(server_id);
      
      CREATE TABLE IF NOT EXISTS alert_history (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        trigger_id VARCHAR NOT NULL REFERENCES triggers(id) ON DELETE CASCADE,
        trigger_name TEXT NOT NULL,
        metric_type TEXT NOT NULL,
        condition TEXT NOT NULL,
        threshold INTEGER NOT NULL,
        current_value INTEGER NOT NULL,
        fired_at TIMESTAMP NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS alert_history_server_idx ON alert_history(server_id);
      CREATE INDEX IF NOT EXISTS alert_history_fired_at_idx ON alert_history(fired_at);
      
      CREATE TABLE IF NOT EXISTS dashboard_widgets (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL,
        type TEXT NOT NULL,
        config TEXT NOT NULL DEFAULT '{}',
        position TEXT NOT NULL DEFAULT '{}',
        size TEXT NOT NULL DEFAULT '{}',
        "order" INTEGER NOT NULL DEFAULT 0,
        color_theme TEXT,
        visible_metrics JSONB,
        refresh_interval INTEGER,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS dashboard_widgets_user_idx ON dashboard_widgets(user_id);
      CREATE INDEX IF NOT EXISTS dashboard_widgets_order_idx ON dashboard_widgets("order");
      
      CREATE TABLE IF NOT EXISTS telegram_settings (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL,
        chat_id TEXT NOT NULL,
        bot_token TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS telegram_settings_user_idx ON telegram_settings(user_id);
      
      CREATE TABLE IF NOT EXISTS reminders (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        trigger_date TIMESTAMP NOT NULL,
        repeat TEXT NOT NULL DEFAULT 'none',
        linked_note_id VARCHAR REFERENCES notes(id) ON DELETE SET NULL,
        telegram_enabled BOOLEAN NOT NULL DEFAULT false,
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS reminders_user_idx ON reminders(user_id);
      CREATE INDEX IF NOT EXISTS reminders_trigger_date_idx ON reminders(trigger_date);
      CREATE INDEX IF NOT EXISTS reminders_linked_note_idx ON reminders(linked_note_id);
      
      CREATE TABLE IF NOT EXISTS audit_logs (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL,
        action TEXT NOT NULL,
        entity TEXT NOT NULL,
        entity_id VARCHAR,
        changes TEXT,
        ip TEXT,
        user_agent TEXT,
        timestamp TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs(user_id);
      CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(entity);
      CREATE INDEX IF NOT EXISTS audit_logs_timestamp_idx ON audit_logs(timestamp);
      
      -- Remove unused docker_containers table (migration)
      DROP TABLE IF EXISTS docker_containers CASCADE;
      
      CREATE TABLE IF NOT EXISTS cron_jobs (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        schedule TEXT NOT NULL,
        human_schedule TEXT NOT NULL,
        command TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        "user" TEXT NOT NULL DEFAULT 'root',
        comment TEXT NOT NULL DEFAULT '',
        last_run TIMESTAMP,
        last_status TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS cron_jobs_server_idx ON cron_jobs(server_id);
      
      CREATE TABLE IF NOT EXISTS services (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT false,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS services_server_idx ON services(server_id);
      
      CREATE TABLE IF NOT EXISTS command_history (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        user_id VARCHAR NOT NULL,
        command_type TEXT NOT NULL,
        action TEXT NOT NULL,
        params JSONB,
        success BOOLEAN NOT NULL,
        result JSONB,
        error TEXT,
        executed_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS command_history_server_idx ON command_history(server_id);
      CREATE INDEX IF NOT EXISTS command_history_user_idx ON command_history(user_id);
      CREATE INDEX IF NOT EXISTS command_history_executed_at_idx ON command_history(executed_at);
      
      CREATE TABLE IF NOT EXISTS server_logs (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
        level TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS server_logs_server_idx ON server_logs(server_id);
      CREATE INDEX IF NOT EXISTS server_logs_timestamp_idx ON server_logs(timestamp);
      CREATE INDEX IF NOT EXISTS server_logs_level_idx ON server_logs(level);
      
      CREATE TABLE IF NOT EXISTS server_ports (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
        port INTEGER NOT NULL,
        protocol TEXT NOT NULL,
        state TEXT NOT NULL,
        process TEXT
      );
      CREATE INDEX IF NOT EXISTS server_ports_server_idx ON server_ports(server_id);
      CREATE INDEX IF NOT EXISTS server_ports_timestamp_idx ON server_ports(timestamp);
      CREATE INDEX IF NOT EXISTS server_ports_port_idx ON server_ports(port);
      
      CREATE TABLE IF NOT EXISTS server_connections (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        timestamp TIMESTAMP NOT NULL DEFAULT NOW(),
        local_address TEXT NOT NULL,
        local_port INTEGER NOT NULL,
        remote_address TEXT NOT NULL,
        remote_port INTEGER NOT NULL,
        state TEXT NOT NULL,
        process TEXT
      );
      CREATE INDEX IF NOT EXISTS server_connections_server_idx ON server_connections(server_id);
      CREATE INDEX IF NOT EXISTS server_connections_timestamp_idx ON server_connections(timestamp);
      CREATE INDEX IF NOT EXISTS server_connections_state_idx ON server_connections(state);
      
      CREATE TABLE IF NOT EXISTS backup_status (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        last_backup TIMESTAMP,
        next_backup TIMESTAMP,
        status TEXT NOT NULL,
        size BIGINT,
        location TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS backup_status_server_idx ON backup_status(server_id);
      CREATE INDEX IF NOT EXISTS backup_status_status_idx ON backup_status(status);
      
      CREATE TABLE IF NOT EXISTS scripts (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        is_public BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS aggregated_metrics (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        server_id VARCHAR NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        period_type TEXT NOT NULL,
        period_start TIMESTAMP NOT NULL,
        period_end TIMESTAMP NOT NULL,
        cpu_avg REAL NOT NULL,
        cpu_min REAL NOT NULL,
        cpu_max REAL NOT NULL,
        ram_avg BIGINT NOT NULL,
        ram_min BIGINT NOT NULL,
        ram_max BIGINT NOT NULL,
        disk_avg BIGINT NOT NULL,
        disk_min BIGINT NOT NULL,
        disk_max BIGINT NOT NULL,
        network_rx_total BIGINT NOT NULL,
        network_tx_total BIGINT NOT NULL,
        sample_count INTEGER NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS aggregated_metrics_server_period_idx ON aggregated_metrics(server_id, period_type, period_start);
    `);

    await db.execute(sql`
      DO $$ 
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='telegram_enabled') THEN
          ALTER TABLE triggers ADD COLUMN telegram_enabled BOOLEAN NOT NULL DEFAULT false;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='schedule') THEN
          ALTER TABLE triggers ADD COLUMN schedule VARCHAR;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='recovery_notification') THEN
          ALTER TABLE triggers ADD COLUMN recovery_notification BOOLEAN NOT NULL DEFAULT false;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='snoozed_until') THEN
          ALTER TABLE triggers ADD COLUMN snoozed_until TIMESTAMP;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='escalation_interval') THEN
          ALTER TABLE triggers ADD COLUMN escalation_interval INTEGER DEFAULT 0;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='last_alert_sent') THEN
          ALTER TABLE triggers ADD COLUMN last_alert_sent TIMESTAMP;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='process_name') THEN
          ALTER TABLE triggers ADD COLUMN process_name TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='triggers' AND column_name='docker_container_id') THEN
          ALTER TABLE triggers ADD COLUMN docker_container_id TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='alert_history' AND column_name='resolved_at') THEN
          ALTER TABLE alert_history ADD COLUMN resolved_at TIMESTAMP;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='dashboard_widgets' AND column_name='color_theme') THEN
          ALTER TABLE dashboard_widgets ADD COLUMN color_theme TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='dashboard_widgets' AND column_name='visible_metrics') THEN
          ALTER TABLE dashboard_widgets ADD COLUMN visible_metrics JSONB;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='dashboard_widgets' AND column_name='refresh_interval') THEN
          ALTER TABLE dashboard_widgets ADD COLUMN refresh_interval INTEGER;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='metrics' AND column_name='disk_read_bytes') THEN
          ALTER TABLE metrics ADD COLUMN disk_read_bytes BIGINT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='metrics' AND column_name='disk_write_bytes') THEN
          ALTER TABLE metrics ADD COLUMN disk_write_bytes BIGINT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='metrics' AND column_name='cpu_temperature') THEN
          ALTER TABLE metrics ADD COLUMN cpu_temperature REAL;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='metrics' AND column_name='process_metrics') THEN
          ALTER TABLE metrics ADD COLUMN process_metrics JSONB;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='internal_ip') THEN
          ALTER TABLE servers ADD COLUMN internal_ip TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='external_ip') THEN
          ALTER TABLE servers ADD COLUMN external_ip TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='os_info') THEN
          ALTER TABLE servers ADD COLUMN os_info TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='cpu_cores') THEN
          ALTER TABLE servers ADD COLUMN cpu_cores INTEGER;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='ram_total') THEN
          ALTER TABLE servers ADD COLUMN ram_total BIGINT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='disk_total') THEN
          ALTER TABLE servers ADD COLUMN disk_total BIGINT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='architecture') THEN
          ALTER TABLE servers ADD COLUMN architecture TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='agent_version') THEN
          ALTER TABLE servers ADD COLUMN agent_version TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='files' AND column_name='is_public') THEN
          ALTER TABLE files ADD COLUMN is_public BOOLEAN NOT NULL DEFAULT false;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='group_id') THEN
          ALTER TABLE servers ADD COLUMN group_id VARCHAR REFERENCES server_groups(id) ON DELETE SET NULL;
          CREATE INDEX IF NOT EXISTS servers_group_idx ON servers(group_id);
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='pending_update') THEN
          ALTER TABLE servers ADD COLUMN pending_update BOOLEAN DEFAULT false;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='pending_update_version') THEN
          ALTER TABLE servers ADD COLUMN pending_update_version TEXT;
        END IF;
        
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='servers' AND column_name='pending_update_triggered_at') THEN
          ALTER TABLE servers ADD COLUMN pending_update_triggered_at TIMESTAMP;
        END IF;
        
        -- Fix metrics column types from INTEGER to REAL
        IF EXISTS (SELECT 1 FROM information_schema.columns 
                  WHERE table_name='metrics' AND column_name='cpu_usage' AND data_type='integer') THEN
          ALTER TABLE metrics ALTER COLUMN cpu_usage TYPE REAL USING cpu_usage::REAL;
        END IF;
        
        IF EXISTS (SELECT 1 FROM information_schema.columns 
                  WHERE table_name='metrics' AND column_name='docker_cpu_usage_total' AND data_type='integer') THEN
          ALTER TABLE metrics ALTER COLUMN docker_cpu_usage_total TYPE REAL USING docker_cpu_usage_total::REAL;
        END IF;
        
        -- Add password columns to categories if missing
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='categories' AND column_name='password') THEN
          ALTER TABLE categories ADD COLUMN password TEXT;
        END IF;
        
        -- Add password columns to site_categories if missing
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='site_categories' AND column_name='password') THEN
          ALTER TABLE site_categories ADD COLUMN password TEXT;
        END IF;
        
        -- Add password columns to file_categories if missing
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                      WHERE table_name='file_categories' AND column_name='password') THEN
          ALTER TABLE file_categories ADD COLUMN password TEXT;
        END IF;
      END $$;
    `);

    console.log('[DB Init] ✅ Схема базы данных успешно синхронизирована');

    await pool.end();
  } catch (error) {
    await pool.end();
    throw error;
  }
}
