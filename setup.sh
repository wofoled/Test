#!/bin/bash

# ====================================================================================
# Централизованный скрипт управления Personal Productivity Hub
# ====================================================================================
#
# Использование:
#   ./setup.sh [команда]
#
# Команды:
#   install         - Первоначальная установка
#   update          - Обновление приложения
#   remove          - Полное удаление
#   status          - Проверка статуса
#   logs            - Просмотр логов
#   backup          - Резервное копирование
#   restore         - Восстановление из резервной копии
#   restart         - Перезапуск приложения
#   menu            - Интерактивное меню (по умолчанию)
#
# ====================================================================================

# Отключаем автоматический выход при ошибках для интерактивного режима
# set -e будет включаться выборочно в критических операциях

# Цвета для вывода
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
WHITE='\033[1;37m'
NC='\033[0m'

# Глобальные переменные для статуса системы
DOCKER_INSTALLED=false
DOCKER_RUNNING=false
DOCKER_COMPOSE_INSTALLED=false
OPENSSL_INSTALLED=false
APP_INSTALLED=false
APP_RUNNING=false
DB_RUNNING=false
SYSTEM_READY=false

# ====================================================================================
# Функции вывода
# ====================================================================================

info() {
    echo -e "${BLUE}ℹ️  $1${NC}"
}

success() {
    echo -e "${GREEN}✅ $1${NC}"
}

warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

error() {
    echo -e "${RED}❌ $1${NC}"
}

error_exit() {
    echo -e "${RED}❌ $1${NC}"
    exit 1
}

header() {
    echo -e "${CYAN}=========================================================================${NC}"
    echo -e "${CYAN}$1${NC}"
    echo -e "${CYAN}=========================================================================${NC}"
}

menu_header() {
    clear
    echo -e "${MAGENTA}"
    echo "╔═══════════════════════════════════════════════════════════════════════╗"
    echo "║                Personal Productivity Hub                              ║"
    echo "║                    Система Управления                                 ║"
    echo "╚═══════════════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
}

# ====================================================================================
# Функции анализа системы
# ====================================================================================

analyze_docker() {
    if command -v docker &> /dev/null; then
        DOCKER_INSTALLED=true
        if docker info &> /dev/null 2>&1; then
            DOCKER_RUNNING=true
        fi
    fi
}

analyze_docker_compose() {
    if command -v docker &> /dev/null && docker compose version &> /dev/null 2>&1; then
        DOCKER_COMPOSE_INSTALLED=true
    fi
}

analyze_openssl() {
    if command -v openssl &> /dev/null; then
        OPENSSL_INSTALLED=true
    fi
}

analyze_app_status() {
    if [ -f .env ]; then
        APP_INSTALLED=true
        
        if [ "$(docker inspect -f '{{.State.Running}}' productivity-hub-app 2>/dev/null)" = "true" ]; then
            APP_RUNNING=true
        fi
        
        if [ "$(docker inspect -f '{{.State.Running}}' productivity-hub-db 2>/dev/null)" = "true" ]; then
            DB_RUNNING=true
        fi
    fi
}

check_system_ready() {
    if [ "$DOCKER_INSTALLED" = true ] && \
       [ "$DOCKER_RUNNING" = true ] && \
       [ "$DOCKER_COMPOSE_INSTALLED" = true ] && \
       [ "$OPENSSL_INSTALLED" = true ]; then
        SYSTEM_READY=true
    else
        SYSTEM_READY=false
    fi
}

# Комплексный анализ системы
analyze_system() {
    analyze_docker
    analyze_docker_compose
    analyze_openssl
    analyze_app_status
    check_system_ready
}

# Показать статус системы
show_system_status() {
    echo -e "${WHITE}┌─ Состояние системы ───────────────────────────────────────────────┐${NC}"
    
    # Docker
    if [ "$DOCKER_INSTALLED" = true ]; then
        if [ "$DOCKER_RUNNING" = true ]; then
            echo -e "│ Docker:         ${GREEN}●${NC} Установлен и запущен                              │"
        else
            echo -e "│ Docker:         ${RED}●${NC} Установлен, но не запущен                         │"
        fi
    else
        echo -e "│ Docker:         ${RED}●${NC} Не установлен                                      │"
    fi
    
    # Docker Compose
    if [ "$DOCKER_COMPOSE_INSTALLED" = true ]; then
        echo -e "│ Docker Compose: ${GREEN}●${NC} Установлен                                         │"
    else
        echo -e "│ Docker Compose: ${RED}●${NC} Не установлен                                      │"
    fi
    
    # OpenSSL
    if [ "$OPENSSL_INSTALLED" = true ]; then
        echo -e "│ OpenSSL:        ${GREEN}●${NC} Установлен                                         │"
    else
        echo -e "│ OpenSSL:        ${RED}●${NC} Не установлен                                      │"
    fi
    
    echo -e "│                                                                    │"
    
    # Приложение
    if [ "$APP_INSTALLED" = true ]; then
        echo -e "│ Приложение:     ${GREEN}●${NC} Установлено                                        │"
        
        if [ "$APP_RUNNING" = true ]; then
            echo -e "│ Статус App:     ${GREEN}●${NC} Запущен                                            │"
        else
            echo -e "│ Статус App:     ${YELLOW}●${NC} Остановлен                                         │"
        fi
        
        if [ "$DB_RUNNING" = true ]; then
            echo -e "│ Статус DB:      ${GREEN}●${NC} Запущена                                           │"
        else
            echo -e "│ Статус DB:      ${YELLOW}●${NC} Остановлена                                        │"
        fi
        
        # Проверка HTTP доступности
        if [ "$APP_RUNNING" = true ]; then
            if curl -sf http://localhost:4500/health >/dev/null 2>&1; then
                echo -e "│ HTTP:           ${GREEN}●${NC} Доступен (http://localhost:4500)                  │"
            else
                echo -e "│ HTTP:           ${RED}●${NC} Недоступен                                         │"
            fi
        fi
    else
        echo -e "│ Приложение:     ${RED}●${NC} Не установлено                                     │"
    fi
    
    echo -e "${WHITE}└────────────────────────────────────────────────────────────────────┘${NC}"
    echo ""
}

# ====================================================================================
# Вспомогательные функции для работы с переменными окружения
# ====================================================================================

get_env_var() {
    local var_name="$1"
    local env_file="${2:-.env}"
    
    if [ ! -f "$env_file" ]; then
        echo ""
        return 1
    fi
    
    grep "^${var_name}=" "$env_file" 2>/dev/null | head -n 1 | cut -d '=' -f 2- | sed 's/^["'\'']\(.*\)["'\'']$/\1/'
}

set_env_var() {
    local var_name="$1"
    local var_value="$2"
    local env_file="${3:-.env}"
    
    if [ ! -f "$env_file" ]; then
        echo "${var_name}=${var_value}" > "$env_file"
        return 0
    fi
    
    local escaped_value=$(echo "$var_value" | sed 's/[&/\]/\\&/g')
    
    if grep -q "^${var_name}=" "$env_file" 2>/dev/null; then
        if [[ "$OSTYPE" == "darwin"* ]]; then
            sed -i '' "s|^${var_name}=.*|${var_name}=${escaped_value}|g" "$env_file"
        else
            sed -i "s|^${var_name}=.*|${var_name}=${escaped_value}|g" "$env_file"
        fi
    else
        echo "${var_name}=${var_value}" >> "$env_file"
    fi
}

generate_database_url() {
    local user=$(get_env_var "POSTGRES_USER")
    local password=$(get_env_var "POSTGRES_PASSWORD")
    local db=$(get_env_var "POSTGRES_DB")
    local host="${1:-postgres}"
    local port="${2:-5432}"
    
    echo "postgresql://${user}:${password}@${host}:${port}/${db}"
}

# ====================================================================================
# Функции проверки требований
# ====================================================================================

check_docker() {
    if [ "$DOCKER_INSTALLED" != true ]; then
        error_exit "Docker не установлен! Установите Docker: https://docs.docker.com/engine/install/"
    fi
    
    if [ "$DOCKER_RUNNING" != true ]; then
        error "Docker не запущен!"
        info "Попытка запуска Docker..."
        
        # Попытка запустить Docker
        if command -v systemctl &> /dev/null; then
            sudo systemctl start docker 2>/dev/null || true
        fi
        
        sleep 2
        
        if docker info &> /dev/null 2>&1; then
            DOCKER_RUNNING=true
            success "Docker успешно запущен"
        else
            error_exit "Не удалось запустить Docker. Выполните: sudo systemctl start docker"
        fi
    fi
    
    if [ "$DOCKER_COMPOSE_INSTALLED" != true ]; then
        error_exit "Docker Compose не установлен!"
    fi
}

check_openssl() {
    if [ "$OPENSSL_INSTALLED" != true ]; then
        error_exit "OpenSSL не установлен! Выполните: sudo apt install openssl"
    fi
}

check_requirements() {
    header "Проверка системных требований"
    echo ""
    
    check_openssl
    success "OpenSSL установлен"
    
    check_docker
    success "Docker установлен ($(docker --version))"
    success "Docker Compose установлен"
    success "Docker сервис запущен"
    
    # Проверка прав на Docker
    if [ "$EUID" -ne 0 ] && ! docker ps &> /dev/null 2>&1; then
        error "Недостаточно прав для работы с Docker"
        info "Выполните: sudo usermod -aG docker \$USER && newgrp docker"
        exit 1
    fi
    
    # Проверка Node.js для миграций (опционально)
    if command -v node &> /dev/null; then
        success "Node.js установлен ($(node --version))"
    else
        warning "Node.js не установлен - миграции будут выполняться внутри контейнера"
    fi
    
    echo ""
}

# ====================================================================================
# Функция валидации секретов
# ====================================================================================

validate_secret() {
    local secret_name="$1"
    local secret_value="$2"
    local min_length="${3:-32}"
    
    if [ -z "$secret_value" ]; then
        error "$secret_name пуст!"
        return 1
    fi
    
    if [ ${#secret_value} -lt $min_length ]; then
        error "$secret_name слишком короткий! Минимум $min_length символов, получено ${#secret_value}"
        return 1
    fi
    
    # Проверка что это действительно hex-строка для криптографических ключей
    if [[ "$secret_name" == "SESSION_SECRET" || "$secret_name" == "ENCRYPTION_KEY" || "$secret_name" == "CSRF_SECRET" ]]; then
        if ! [[ "$secret_value" =~ ^[a-fA-F0-9]+$ ]]; then
            error "$secret_name должен быть hex-строкой (0-9, a-f)"
            return 1
        fi
    fi
    
    return 0
}

# ====================================================================================
# Функция проверки критических таблиц БД
# ====================================================================================

verify_database_tables() {
    info "Проверка существования критических таблиц БД..."
    
    # Проверяем что контейнер БД запущен
    if [ "$(docker inspect -f '{{.State.Running}}' productivity-hub-db 2>/dev/null)" != "true" ]; then
        warning "Контейнер базы данных не запущен, пропуск проверки"
        return 0
    fi
    
    # Получаем параметры подключения из .env
    POSTGRES_USER=$(get_env_var "POSTGRES_USER")
    POSTGRES_DB=$(get_env_var "POSTGRES_DB")
    POSTGRES_USER=${POSTGRES_USER:-productivity}
    POSTGRES_DB=${POSTGRES_DB:-productivity_hub}
    
    # Список критических таблиц для проверки
    CRITICAL_TABLES=("users" "scripts" "files" "servers" "metrics")
    
    # Проверяем каждую таблицу
    MISSING_TABLES=()
    for table in "${CRITICAL_TABLES[@]}"; do
        if docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
            "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '$table');" 2>/dev/null | grep -q "t"; then
            success "Таблица $table существует"
        else
            warning "⚠️  Таблица $table не найдена"
            MISSING_TABLES+=("$table")
        fi
    done
    
    if [ ${#MISSING_TABLES[@]} -gt 0 ]; then
        warning "⚠️  Отсутствующие таблицы: ${MISSING_TABLES[*]}"
        warning "⚠️  Рекомендуется выполнить: docker compose exec app npm run db:push --force"
        return 1
    else
        success "✅ Все критические таблицы существуют"
        return 0
    fi
}

# ====================================================================================
# Функция выполнения миграций БД
# ====================================================================================

run_database_migrations() {
    info "Проверка схемы базы данных..."
    
    # Проверяем что контейнер запущен
    if [ "$(docker inspect -f '{{.State.Running}}' productivity-hub-app 2>/dev/null)" != "true" ]; then
        warning "Контейнер приложения не запущен, пропуск проверки"
        return 0
    fi
    
    # Ждём немного чтобы приложение полностью запустилось
    sleep 3
    
    info "ℹ️  Схема базы данных инициализируется автоматически при старте приложения"
    info "ℹ️  Проверка логов приложения для подтверждения..."
    
    # Проверяем логи для подтверждения успешной инициализации
    if docker compose logs app 2>/dev/null | grep -q "DB Init.*Схема базы данных"; then
        success "✅ Схема базы данных успешно инициализирована"
    else
        warning "⚠️  Не удалось найти подтверждение инициализации в логах"
        info "ℹ️  Для просмотра полных логов выполните: docker compose logs app"
    fi
    
    return 0
}

# ====================================================================================
# ФУНКЦИЯ: Первоначальная установка
# ====================================================================================

do_install() {
    clear
    header "Первоначальная установка"
    echo ""
    
    # Проверка существующей установки
    if [ "$APP_INSTALLED" = true ]; then
        warning "Обнаружен файл .env - приложение уже установлено!"
        echo ""
        read -p "Переустановить? ВСЕ ДАННЫЕ БУДУТ УДАЛЕНЫ (yes/no): " confirm
        
        if [ "$confirm" != "yes" ]; then
            info "Установка отменена"
            read -p "Нажмите Enter для возврата в меню..."
            return 0
        fi
        
        # Остановка и удаление всех контейнеров и volumes
        info "Очистка предыдущей установки..."
        docker compose down -v 2>/dev/null || true
        rm -f .env
        success "Предыдущая установка удалена"
        echo ""
    fi
    
    # Проверка requirements
    check_requirements
    
    # Создание .env файла
    if [ ! -f .env.example ]; then
        error_exit ".env.example не найден!"
    fi
    
    cp .env.example .env
    
    # Генерация секретов
    info "Генерация секретных ключей..."
    
    SESSION_SECRET=$(openssl rand -hex 32)
    ENCRYPTION_KEY=$(openssl rand -hex 32)
    CSRF_SECRET=$(openssl rand -hex 32)
    
    # Валидация сгенерированных секретов
    if ! validate_secret "SESSION_SECRET" "$SESSION_SECRET" 64; then
        error_exit "Ошибка генерации SESSION_SECRET"
    fi
    
    if ! validate_secret "ENCRYPTION_KEY" "$ENCRYPTION_KEY" 64; then
        error_exit "Ошибка генерации ENCRYPTION_KEY"
    fi
    
    if ! validate_secret "CSRF_SECRET" "$CSRF_SECRET" 64; then
        error_exit "Ошибка генерации CSRF_SECRET"
    fi
    
    set_env_var "SESSION_SECRET" "$SESSION_SECRET"
    set_env_var "ENCRYPTION_KEY" "$ENCRYPTION_KEY"
    set_env_var "CSRF_SECRET" "$CSRF_SECRET"
    
    success "Секретные ключи сгенерированы и проверены (64 символа каждый)"
    
    # Установка POSTGRES_USER и POSTGRES_DB
    POSTGRES_USER="productivity"
    POSTGRES_DB="productivity_hub"
    set_env_var "POSTGRES_USER" "$POSTGRES_USER"
    set_env_var "POSTGRES_DB" "$POSTGRES_DB"
    
    # Пароль PostgreSQL
    echo ""
    read -sp "Введите пароль для PostgreSQL (или нажмите Enter для автогенерации): " POSTGRES_PASS
    echo ""
    
    if [ -z "$POSTGRES_PASS" ]; then
        POSTGRES_PASS=$(openssl rand -hex 16)
        info "Пароль PostgreSQL сгенерирован автоматически"
    fi
    
    set_env_var "POSTGRES_PASSWORD" "$POSTGRES_PASS"
    
    # Генерация DATABASE_URL с использованием локальных переменных (не читаем из файла)
    DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASS}@postgres:5432/${POSTGRES_DB}"
    set_env_var "DATABASE_URL" "$DATABASE_URL"
    success "DATABASE_URL сгенерирован"
    
    # Мастер-пароль
    echo ""
    read -sp "Введите мастер-пароль для входа администратора: " MASTER_PASS
    echo ""
    
    if [ -z "$MASTER_PASS" ]; then
        error "Мастер-пароль администратора обязателен!"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    set_env_var "MASTER_PASSWORD" "$MASTER_PASS"
    
    # Настройка cookies для production (важно для работы за nginx/reverse proxy)
    if [ "$NODE_ENV" = "production" ] || grep -q "NODE_ENV=production" .env 2>/dev/null; then
        info "Настройка cookies для production (reverse proxy)..."
        set_env_var "USE_SECURE_COOKIES" "false"
        success "USE_SECURE_COOKIES=false (для nginx/reverse proxy)"
    fi
    
    success ".env файл создан и настроен"
    echo ""
    warning "⚠️  ВАЖНО: Сохраните содержимое .env файла в безопасном месте!"
    info "📋 Логин администратора: admin"
    info "🔑 Пароль администратора: (тот, который вы только что ввели)"
    echo ""
    
    if grep -q "NODE_ENV=production" .env 2>/dev/null; then
        info "📝 Для работы за nginx см. файл NGINX_SETUP.md"
    fi
    echo ""
    
    # Резервная копия .env
    mkdir -p backups
    cp .env "backups/.env.backup.$(date +%Y%m%d_%H%M%S)"
    info "Резервная копия .env сохранена"
    
    # Создание директорий
    echo ""
    info "Создание необходимых директорий..."
    mkdir -p uploads backups
    success "Директории созданы"
    
    # Сборка и запуск
    echo ""
    header "Сборка и запуск контейнеров"
    echo ""
    
    # ВАЖНО: Удаляем volumes перед первой установкой
    info "Удаление старых Docker volumes (если есть)..."
    docker volume rm productivity-hub_postgres_data 2>/dev/null || true
    
    info "Сборка Docker образа..."
    if ! docker compose build; then
        error_exit "Ошибка при сборке образа!"
    fi
    success "Образ успешно собран"
    
    echo ""
    
    info "Запуск контейнеров..."
    if ! docker compose up -d; then
        error_exit "Ошибка при запуске контейнеров! Проверьте логи: docker compose logs"
    fi
    
    # Ожидание готовности
    wait_for_app
    
    # Применение миграций (если необходимо)
    run_database_migrations
    
    # Проверка критических таблиц
    verify_database_tables
    
    # Финальная проверка секретов в .env
    echo ""
    info "Проверка конфигурации..."
    
    SESSION_SECRET_CHECK=$(get_env_var "SESSION_SECRET")
    ENCRYPTION_KEY_CHECK=$(get_env_var "ENCRYPTION_KEY")
    CSRF_SECRET_CHECK=$(get_env_var "CSRF_SECRET")
    
    if ! validate_secret "SESSION_SECRET" "$SESSION_SECRET_CHECK" 64 || \
       ! validate_secret "ENCRYPTION_KEY" "$ENCRYPTION_KEY_CHECK" 64 || \
       ! validate_secret "CSRF_SECRET" "$CSRF_SECRET_CHECK" 64; then
        error "Ошибка валидации секретов в .env!"
        warning "Проверьте файл .env вручную"
    else
        success "Все секреты корректны"
    fi
    
    # Обновляем статус
    analyze_system
    
    echo ""
    header "Установка успешно завершена!"
    echo ""
    info "🎉 Приложение успешно установлено!"
    echo ""
    info "📋 Данные для входа:"
    echo "   - URL: http://localhost:4500"
    echo "   - Логин: admin"
    echo "   - Пароль: (тот, который вы ввели)"
    echo ""
    info "📝 Полезные команды:"
    echo "   - ./setup.sh status   - Проверка статуса"
    echo "   - ./setup.sh logs     - Просмотр логов"
    echo "   - ./setup.sh backup   - Резервное копирование"
    echo ""
    info "🔒 Безопасность:"
    echo "   - PostgreSQL изолирован внутри Docker"
    echo "   - Для доступа извне настройте Nginx reverse proxy"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Обновление
# ====================================================================================

do_update() {
    clear
    header "Обновление приложения"
    echo ""
    
    if [ "$APP_INSTALLED" != true ]; then
        error "Файл .env не найден! Сначала выполните установку"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    check_docker
    
    info "Обновление из нового архива panpan.tar.gz"
    echo ""
    
    # Создание резервной копии
    info "Создание резервной копии..."
    
    BACKUP_DIR="backups/update-$(date +%Y%m%d_%H%M%S)"
    mkdir -p "$BACKUP_DIR"
    
    cp .env "$BACKUP_DIR/.env.backup" 2>/dev/null || true
    cp docker-compose.yml "$BACKUP_DIR/docker-compose.yml.backup" 2>/dev/null || true
    
    # Бэкап БД
    if [ "$DB_RUNNING" = true ]; then
        info "Создание бэкапа базы данных..."
        
        POSTGRES_USER=$(get_env_var "POSTGRES_USER")
        POSTGRES_DB=$(get_env_var "POSTGRES_DB")
        
        POSTGRES_USER=${POSTGRES_USER:-productivity}
        POSTGRES_DB=${POSTGRES_DB:-productivity_hub}
        
        if docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > "$BACKUP_DIR/database.sql" 2>/dev/null; then
            gzip "$BACKUP_DIR/database.sql"
            success "Бэкап базы данных: $BACKUP_DIR/database.sql.gz"
        else
            warning "Не удалось создать бэкап базы данных"
        fi
    else
        warning "PostgreSQL не запущена, бэкап БД пропущен"
    fi
    
    success "Резервная копия: $BACKUP_DIR"
    echo ""
    
    # Остановка контейнеров (БЕЗ удаления volumes)
    info "Остановка контейнеров..."
    docker compose down
    success "Контейнеры остановлены"
    
    echo ""
    
    # Сборка и запуск
    info "Сборка обновленного образа (без кеша)..."
    if ! docker compose build --no-cache; then
        error "Ошибка при сборке! Восстановите из $BACKUP_DIR"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    success "Образ собран"
    
    echo ""
    
    info "Запуск контейнеров..."
    if ! docker compose up -d; then
        error "Ошибка при запуске! Проверьте логи: docker compose logs"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    # Ожидание готовности
    wait_for_app
    
    # Применение миграций после обновления
    run_database_migrations
    
    # Проверка критических таблиц
    verify_database_tables
    
    # Обновляем статус
    analyze_system
    
    echo ""
    header "Обновление завершено!"
    echo ""
    info "🔄 Приложение успешно обновлено!"
    echo "   - URL: http://localhost:4500"
    echo "   - Резервная копия: $BACKUP_DIR"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Удаление
# ====================================================================================

do_remove() {
    clear
    header "Удаление приложения"
    echo ""
    
    warning "ВНИМАНИЕ! Это удалит:"
    echo "   - Все Docker контейнеры"
    echo "   - Docker образы приложения"
    echo "   - Docker volumes с данными"
    echo "   - Файл .env"
    echo ""
    
    read -p "Вы уверены? Введите 'yes' для подтверждения: " CONFIRM
    
    if [ "$CONFIRM" != "yes" ]; then
        info "Удаление отменено"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    echo ""
    
    # Финальный бэкап
    if [ "$DB_RUNNING" = true ] && [ -f .env ]; then
        info "Создание финального бэкапа..."
        BACKUP_DIR="backups/final-$(date +%Y%m%d_%H%M%S)"
        mkdir -p "$BACKUP_DIR"
        
        POSTGRES_USER=$(get_env_var "POSTGRES_USER")
        POSTGRES_DB=$(get_env_var "POSTGRES_DB")
        POSTGRES_USER=${POSTGRES_USER:-productivity}
        POSTGRES_DB=${POSTGRES_DB:-productivity_hub}
        
        cp .env "$BACKUP_DIR/.env.backup" 2>/dev/null || true
        docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > "$BACKUP_DIR/database.sql" 2>/dev/null || true
        if [ -f "$BACKUP_DIR/database.sql" ]; then
            gzip "$BACKUP_DIR/database.sql"
        fi
        
        success "Финальный бэкап: $BACKUP_DIR"
    fi
    
    # Остановка и удаление контейнеров
    info "Остановка и удаление контейнеров..."
    docker compose down -v 2>/dev/null || true
    success "Контейнеры удалены"
    
    # Удаление образов
    info "Удаление Docker образов..."
    docker rmi productivity-hub-app 2>/dev/null || true
    docker rmi $(docker images -q -f dangling=true) 2>/dev/null || true
    success "Образы удалены"
    
    # Удаление .env
    if [ -f .env ]; then
        rm .env
        success ".env файл удалён"
    fi
    
    # Удаление uploads
    read -p "Удалить загруженные файлы? (y/N): " DEL_UPLOADS
    if [[ "$DEL_UPLOADS" =~ ^[Yy]$ ]]; then
        rm -rf uploads
        success "Загруженные файлы удалены"
    fi
    
    # Обновляем статус
    analyze_system
    
    echo ""
    header "Приложение полностью удалено"
    echo ""
    info "Резервные копии сохранены в ./backups/"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Проверка статуса
# ====================================================================================

do_status() {
    clear
    header "Проверка статуса"
    echo ""
    
    # Обновляем анализ системы
    analyze_system
    
    # Показываем статус системы
    show_system_status
    
    if [ "$DOCKER_INSTALLED" != true ] || [ "$DOCKER_RUNNING" != true ]; then
        warning "Docker недоступен - дальнейшая проверка невозможна"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    echo ""
    
    # Статус контейнеров
    info "📦 Статус контейнеров:"
    if docker compose ps 2>/dev/null | grep -q "productivity-hub"; then
        docker compose ps
    else
        warning "Контейнеры не найдены"
    fi
    
    echo ""
    
    # Использование ресурсов
    if [ "$APP_RUNNING" = true ] || [ "$DB_RUNNING" = true ]; then
        info "💾 Использование ресурсов:"
        docker stats --no-stream --format "table {{.Container}}\t{{.CPUPerc}}\t{{.MemUsage}}" $(docker compose ps -q) 2>/dev/null || warning "Не удалось получить статистику"
        echo ""
    fi
    
    # Информация о volumes
    info "💽 Docker Volumes:"
    if docker volume ls 2>/dev/null | grep -q "productivity"; then
        docker volume ls | grep productivity
    else
        info "Нет volumes"
    fi
    
    echo ""
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Просмотр логов
# ====================================================================================

do_logs() {
    clear
    header "Просмотр логов"
    echo ""
    
    if [ "$APP_INSTALLED" != true ]; then
        warning "Приложение не установлено"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    echo "Выберите сервис для просмотра логов:"
    echo ""
    echo "  1) Приложение (app)"
    echo "  2) База данных (postgres)"
    echo "  3) Все сервисы"
    echo "  4) Назад в меню"
    echo ""
    read -p "Выберите (1-4): " choice
    
    case $choice in
        1)
            info "Логи приложения (Ctrl+C для выхода):"
            echo ""
            docker compose logs -f app 2>/dev/null || error "Не удалось получить логи"
            ;;
        2)
            info "Логи базы данных (Ctrl+C для выхода):"
            echo ""
            docker compose logs -f postgres 2>/dev/null || error "Не удалось получить логи"
            ;;
        3)
            info "Логи всех сервисов (Ctrl+C для выхода):"
            echo ""
            docker compose logs -f 2>/dev/null || error "Не удалось получить логи"
            ;;
        4|*)
            return 0
            ;;
    esac
}

# ====================================================================================
# ФУНКЦИЯ: Резервное копирование
# ====================================================================================

do_backup() {
    clear
    header "Резервное копирование"
    echo ""
    
    if [ "$APP_INSTALLED" != true ]; then
        error "Файл .env не найден!"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    check_docker
    
    BACKUP_DIR="backups/manual-$(date +%Y%m%d_%H%M%S)"
    mkdir -p "$BACKUP_DIR"
    
    info "Создание резервной копии..."
    
    # Бэкап .env
    cp .env "$BACKUP_DIR/.env.backup"
    success "Конфигурация сохранена"
    
    # Бэкап БД
    if [ "$DB_RUNNING" = true ]; then
        POSTGRES_USER=$(get_env_var "POSTGRES_USER")
        POSTGRES_DB=$(get_env_var "POSTGRES_DB")
        POSTGRES_USER=${POSTGRES_USER:-productivity}
        POSTGRES_DB=${POSTGRES_DB:-productivity_hub}
        
        info "Создание бэкапа базы данных..."
        if docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > "$BACKUP_DIR/database.sql" 2>/dev/null; then
            gzip "$BACKUP_DIR/database.sql"
            DB_SIZE=$(du -h "${BACKUP_DIR}/database.sql.gz" | cut -f1)
            success "База данных: ${BACKUP_DIR}/database.sql.gz ($DB_SIZE)"
        else
            warning "Ошибка создания бэкапа БД"
        fi
    else
        warning "PostgreSQL не запущена"
    fi
    
    # Бэкап файлов
    if [ -d "uploads" ] && [ "$(ls -A uploads 2>/dev/null)" ]; then
        info "Создание бэкапа файлов..."
        tar -czf "$BACKUP_DIR/uploads.tar.gz" uploads 2>/dev/null
        FILES_SIZE=$(du -h "$BACKUP_DIR/uploads.tar.gz" | cut -f1)
        success "Файлы: ${BACKUP_DIR}/uploads.tar.gz ($FILES_SIZE)"
    else
        info "Нет файлов для бэкапа"
    fi
    
    echo ""
    success "Резервная копия создана: $BACKUP_DIR"
    echo ""
    info "📦 Содержимое:"
    ls -lh "$BACKUP_DIR"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Восстановление
# ====================================================================================

do_restore() {
    clear
    header "Восстановление из резервной копии"
    echo ""
    
    if [ ! -d "backups" ] || [ -z "$(ls -A backups 2>/dev/null)" ]; then
        warning "Нет доступных резервных копий"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    info "Доступные резервные копии:"
    echo ""
    
    backups=($(ls -dt backups/*/ 2>/dev/null))
    
    if [ ${#backups[@]} -eq 0 ]; then
        warning "Нет резервных копий"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    for i in "${!backups[@]}"; do
        backup_size=$(du -sh "${backups[$i]}" 2>/dev/null | cut -f1)
        echo "  $((i+1))) ${backups[$i]} ($backup_size)"
    done
    echo ""
    echo "  0) Назад в меню"
    echo ""
    
    read -p "Выберите резервную копию (0-${#backups[@]}): " choice
    
    if [ "$choice" = "0" ]; then
        return 0
    fi
    
    if [ "$choice" -lt 1 ] || [ "$choice" -gt "${#backups[@]}" ]; then
        error "Неверный выбор"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    BACKUP_DIR="${backups[$((choice-1))]}"
    
    echo ""
    warning "ВНИМАНИЕ! Текущие данные будут заменены!"
    read -p "Продолжить? (yes/no): " confirm
    
    if [ "$confirm" != "yes" ]; then
        info "Восстановление отменено"
        read -p "Нажмите Enter для возврата в меню..."
        return 0
    fi
    
    echo ""
    
    # Остановка контейнеров
    info "Остановка контейнеров..."
    docker compose down 2>/dev/null || true
    
    # Восстановление .env
    if [ -f "$BACKUP_DIR/.env.backup" ]; then
        cp "$BACKUP_DIR/.env.backup" .env
        success "Конфигурация восстановлена"
    fi
    
    # Восстановление БД
    if [ -f "$BACKUP_DIR/database.sql.gz" ] || [ -f "$BACKUP_DIR/database.sql" ]; then
        info "Запуск PostgreSQL для восстановления..."
        docker compose up -d postgres 2>/dev/null || true
        sleep 5
        
        POSTGRES_USER=$(get_env_var "POSTGRES_USER")
        POSTGRES_DB=$(get_env_var "POSTGRES_DB")
        
        if [ -f "$BACKUP_DIR/database.sql.gz" ]; then
            gunzip -c "$BACKUP_DIR/database.sql.gz" | docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" > /dev/null 2>&1
        else
            docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$BACKUP_DIR/database.sql" > /dev/null 2>&1
        fi
        
        success "База данных восстановлена"
    fi
    
    # Восстановление файлов
    if [ -f "$BACKUP_DIR/uploads.tar.gz" ]; then
        if [ -d "uploads" ]; then
            mv uploads "uploads.backup.$(date +%Y%m%d_%H%M%S)"
        fi
        tar -xzf "$BACKUP_DIR/uploads.tar.gz" 2>/dev/null || true
        success "Файлы восстановлены"
    fi
    
    # Запуск приложения
    info "Запуск приложения..."
    docker compose up -d 2>/dev/null || true
    
    wait_for_app
    
    # Обновляем статус
    analyze_system
    
    echo ""
    success "Восстановление завершено!"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Перезапуск
# ====================================================================================

do_restart() {
    clear
    header "Перезапуск приложения"
    echo ""
    
    if [ "$APP_INSTALLED" != true ]; then
        error "Приложение не установлено"
        read -p "Нажмите Enter для возврата в меню..."
        return 1
    fi
    
    check_docker
    
    info "Перезапуск контейнеров..."
    if docker compose restart 2>/dev/null; then
        wait_for_app
        
        # Обновляем статус
        analyze_system
        
        success "Приложение перезапущено!"
    else
        error "Ошибка при перезапуске"
    fi
    
    echo ""
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ФУНКЦИЯ: Ожидание готовности приложения
# ====================================================================================

wait_for_app() {
    echo ""
    info "Ожидание готовности PostgreSQL..."
    
    POSTGRES_USER=$(get_env_var "POSTGRES_USER")
    POSTGRES_USER=${POSTGRES_USER:-productivity}
    
    MAX_ATTEMPTS=30
    ATTEMPT=0
    
    while [ $ATTEMPT -lt $MAX_ATTEMPTS ]; do
        if docker compose exec -T postgres pg_isready -U "$POSTGRES_USER" >/dev/null 2>&1; then
            success "PostgreSQL готов"
            break
        fi
        
        ATTEMPT=$((ATTEMPT + 1))
        
        if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
            warning "PostgreSQL не запустился. Проверьте логи: docker compose logs postgres"
            return 1
        fi
        
        echo -n "."
        sleep 1
    done
    
    echo ""
    info "Ожидание готовности приложения..."
    
    MAX_ATTEMPTS=60
    ATTEMPT=0
    
    while [ $ATTEMPT -lt $MAX_ATTEMPTS ]; do
        ATTEMPT=$((ATTEMPT + 1))
        
        # Проверяем, что контейнер запущен
        if [ "$(docker inspect -f '{{.State.Running}}' productivity-hub-app 2>/dev/null)" != "true" ]; then
            echo -n "."
            sleep 2
            continue
        fi
        
        # Проверяем готовность через /health/ready endpoint (проверяет БД подключение)
        if curl -sf http://localhost:4500/health/ready >/dev/null 2>&1; then
            success "Приложение готово: http://localhost:4500"
            return 0
        fi
        
        if [ $ATTEMPT -eq $MAX_ATTEMPTS ]; then
            warning "Приложение не ответило. Проверьте логи: docker compose logs app"
            return 1
        fi
        
        echo -n "."
        sleep 2
    done
}

# ====================================================================================
# ФУНКЦИЯ: Показать рекомендации по устранению проблем
# ====================================================================================

show_troubleshooting() {
    clear
    header "Устранение проблем"
    echo ""
    
    if [ "$DOCKER_INSTALLED" != true ]; then
        error "Docker не установлен"
        echo ""
        info "Установите Docker:"
        echo "   Ubuntu/Debian: curl -fsSL https://get.docker.com | sh"
        echo "   После установки: sudo usermod -aG docker \$USER && newgrp docker"
        echo ""
    fi
    
    if [ "$DOCKER_INSTALLED" = true ] && [ "$DOCKER_RUNNING" != true ]; then
        error "Docker не запущен"
        echo ""
        info "Запустите Docker:"
        echo "   sudo systemctl start docker"
        echo "   sudo systemctl enable docker"
        echo ""
    fi
    
    if [ "$DOCKER_COMPOSE_INSTALLED" != true ]; then
        error "Docker Compose не установлен"
        echo ""
        info "Docker Compose обычно поставляется с Docker"
        echo "Если нет, установите отдельно:"
        echo "   https://docs.docker.com/compose/install/"
        echo ""
    fi
    
    if [ "$OPENSSL_INSTALLED" != true ]; then
        error "OpenSSL не установлен"
        echo ""
        info "Установите OpenSSL:"
        echo "   Ubuntu/Debian: sudo apt install openssl"
        echo "   CentOS/RHEL: sudo yum install openssl"
        echo ""
    fi
    
    if [ "$SYSTEM_READY" = true ]; then
        success "Система готова к работе!"
        echo ""
    fi
    
    info "Полезные команды для диагностики:"
    echo "   - docker compose ps           # Статус контейнеров"
    echo "   - docker compose logs app     # Логи приложения"
    echo "   - docker compose logs postgres # Логи базы данных"
    echo "   - docker stats                # Использование ресурсов"
    echo ""
    
    read -p "Нажмите Enter для возврата в меню..."
}

# ====================================================================================
# ИНТЕРАКТИВНОЕ МЕНЮ
# ====================================================================================

show_menu() {
    while true; do
        # Обновляем анализ системы перед каждым показом меню
        analyze_system
        
        menu_header
        
        # Показываем статус системы
        show_system_status
        
        echo ""
        echo -e "  ${CYAN}┌─ Основные операции ─────────────────────────────────────────────┐${NC}"
        echo -e "  ${CYAN}│${NC}  1) 🚀 Установка приложения                                     ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  2) 🔄 Обновление приложения                                    ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  3) 🗑️  Удаление приложения                                      ${CYAN}│${NC}"
        echo -e "  ${CYAN}└──────────────────────────────────────────────────────────────────┘${NC}"
        echo ""
        echo -e "  ${CYAN}┌─ Управление ────────────────────────────────────────────────────┐${NC}"
        echo -e "  ${CYAN}│${NC}  4) 📊 Проверка статуса                                         ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  5) 📝 Просмотр логов                                           ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  6) 🔁 Перезапуск                                               ${CYAN}│${NC}"
        echo -e "  ${CYAN}└──────────────────────────────────────────────────────────────────┘${NC}"
        echo ""
        echo -e "  ${CYAN}┌─ Резервное копирование ─────────────────────────────────────────┐${NC}"
        echo -e "  ${CYAN}│${NC}  7) 💾 Создать резервную копию                                  ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  8) 📦 Восстановить из копии                                    ${CYAN}│${NC}"
        echo -e "  ${CYAN}└──────────────────────────────────────────────────────────────────┘${NC}"
        echo ""
        echo -e "  ${CYAN}┌─ Помощь ────────────────────────────────────────────────────────┐${NC}"
        echo -e "  ${CYAN}│${NC}  9) 🔧 Устранение проблем                                       ${CYAN}│${NC}"
        echo -e "  ${CYAN}│${NC}  0) ❌ Выход                                                    ${CYAN}│${NC}"
        echo -e "  ${CYAN}└──────────────────────────────────────────────────────────────────┘${NC}"
        echo ""
        
        # Предупреждение если система не готова
        if [ "$SYSTEM_READY" != true ]; then
            warning "⚠️  Система не готова! Нажмите 9 для устранения проблем"
            echo ""
        fi
        
        read -p "Выберите действие (0-9): " choice
        
        case $choice in
            1) do_install ;;
            2) do_update ;;
            3) do_remove ;;
            4) do_status ;;
            5) do_logs ;;
            6) do_restart ;;
            7) do_backup ;;
            8) do_restore ;;
            9) show_troubleshooting ;;
            0) 
                clear
                echo ""
                success "До свидания! 👋"
                echo ""
                exit 0
                ;;
            *)
                warning "Неверный выбор. Попробуйте снова."
                sleep 1
                ;;
        esac
    done
}

# ====================================================================================
# ГЛАВНАЯ ТОЧКА ВХОДА
# ====================================================================================

# Первоначальный анализ системы
analyze_system

# Определяем режим работы
MODE="${1:-menu}"

case $MODE in
    install)
        do_install
        ;;
    update)
        do_update
        ;;
    remove)
        do_remove
        ;;
    status)
        do_status
        ;;
    logs)
        do_logs
        ;;
    backup)
        do_backup
        ;;
    restore)
        do_restore
        ;;
    restart)
        do_restart
        ;;
    menu|*)
        show_menu
        ;;
esac
