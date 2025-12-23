#!/bin/bash

# ====================================================================================
# Скрипт компиляции проекта для деплоя на VPS
# ====================================================================================
#
# Использование:
#   ./build.sh
#
# Результат:
#   panpan.tar.gz - архив готовый для деплоя на VPS
#
# ====================================================================================

set -e

# Цвета для вывода
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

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
    exit 1
}

header() {
    echo -e "${CYAN}=========================================================================${NC}"
    echo -e "${CYAN}$1${NC}"
    echo -e "${CYAN}=========================================================================${NC}"
}

clear
header "Компиляция проекта для деплоя"
echo ""

# Проверка что мы в корне проекта
if [ ! -f "package.json" ]; then
    error "package.json не найден! Запустите скрипт из корня проекта"
fi

if [ ! -f "vite.config.ts" ]; then
    error "vite.config.ts не найден! Запустите скрипт из корня проекта"
fi

# Проверка наличия Node.js
if ! command -v node &> /dev/null; then
    error "Node.js не установлен! Установите Node.js 20+"
fi

NODE_VERSION=$(node --version | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
    error "Требуется Node.js 20+, установлена версия: $(node --version)"
fi

success "Node.js $(node --version) обнаружен"
echo ""

# Очистка предыдущей сборки
if [ -d "dist" ]; then
    info "Очистка предыдущей сборки..."
    rm -rf dist
    success "dist/ удалён"
fi

if [ -f "panpan.tar.gz" ]; then
    info "Удаление старого архива..."
    rm -f panpan.tar.gz
    success "panpan.tar.gz удалён"
fi

echo ""
header "Установка всех зависимостей"
echo ""

# Проверка наличия package-lock.json
if [ ! -f "package-lock.json" ]; then
    warning "package-lock.json не найден! Генерация файла..."
    info "Установка зависимостей (npm install)..."
    npm install
    success "package-lock.json создан"
else
    # Установка всех зависимостей (включая dev для компиляции)
    info "Установка зависимостей..."
    npm ci
fi

success "Зависимости установлены"

echo ""
header "Компиляция проекта"
echo ""

# Компиляция frontend + backend
info "Запуск компиляции (vite build + esbuild)..."
npm run build

if [ ! -d "dist" ]; then
    error "Компиляция не создала dist/ директорию!"
fi

if [ ! -d "dist/public" ]; then
    error "Frontend не скомпилирован! dist/public не найден"
fi

if [ ! -f "dist/index.js" ]; then
    error "Backend не скомпилирован! dist/index.js не найден"
fi

success "Проект скомпилирован успешно"
echo ""
info "Frontend: dist/public/"
info "Backend: dist/index.js"

echo ""
header "Установка production зависимостей"
echo ""

# Удаление node_modules и установка только production зависимостей
info "Удаление текущих node_modules..."
rm -rf node_modules

info "Установка только production зависимостей..."
npm ci --omit=dev

# Очистка npm cache для уменьшения размера
npm cache clean --force 2>/dev/null || true

success "Production зависимости установлены"

echo ""
header "Подготовка файлов для архива"
echo ""

# Создание временной директории для архива
BUILD_DIR=".build-tmp"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

info "Копирование файлов..."

# Скомпилированное приложение
cp -r dist "$BUILD_DIR/"
success "dist/ скопирован"

# Production зависимости
cp -r node_modules "$BUILD_DIR/"
success "node_modules/ (production) скопированы"

# Исходники, необходимые в runtime
cp -r shared "$BUILD_DIR/"
success "shared/ скопирован"

# Копирование server/scripts (нужны в runtime для backup.sh)
mkdir -p "$BUILD_DIR/server"
cp -r server/scripts "$BUILD_DIR/server/"
success "server/scripts/ скопированы"

# Агент мониторинга
cp monitoring_agent.py "$BUILD_DIR/"
success "monitoring_agent.py скопирован"

# Docker файлы
cp -r docker "$BUILD_DIR/"
success "docker/ скопирован"

cp docker-compose.yml "$BUILD_DIR/"
success "docker-compose.yml скопирован"

# Скрипты деплоя и управления
cp setup.sh "$BUILD_DIR/"
cp install-agent.sh "$BUILD_DIR/"
chmod +x "$BUILD_DIR/setup.sh"
chmod +x "$BUILD_DIR/install-agent.sh"
success "Скрипты управления скопированы"

# Конфигурация
cp .env.example "$BUILD_DIR/"
cp package.json "$BUILD_DIR/"
if [ -f "package-lock.json" ]; then
    cp package-lock.json "$BUILD_DIR/"
fi
cp drizzle.config.js "$BUILD_DIR/"
success "Конфигурационные файлы скопированы"

# Создание пустых директорий для runtime
mkdir -p "$BUILD_DIR/uploads"
mkdir -p "$BUILD_DIR/backups"
mkdir -p "$BUILD_DIR/logs"
success "Runtime директории созданы"

echo ""
header "Создание архива panpan.tar.gz"
echo ""

# Создание архива
info "Упаковка файлов в архив..."
tar -czf panpan.tar.gz -C "$BUILD_DIR" .

if [ ! -f "panpan.tar.gz" ]; then
    error "Не удалось создать архив panpan.tar.gz"
fi

# Получение размера архива
ARCHIVE_SIZE=$(du -h panpan.tar.gz | cut -f1)
success "Архив создан: panpan.tar.gz ($ARCHIVE_SIZE)"

# Очистка временной директории
info "Очистка временных файлов..."
rm -rf "$BUILD_DIR"

echo ""
header "Сборка завершена!"
echo ""

info "📦 Архив: panpan.tar.gz ($ARCHIVE_SIZE)"
echo ""
info "📋 Содержимое архива:"
echo "   - dist/                  (скомпилированный frontend + backend)"
echo "   - node_modules/          (только production зависимости)"
echo "   - shared/                (схемы БД)"
echo "   - drizzle/               (миграции БД)"
echo "   - server/scripts/        (backup.sh)"
echo "   - monitoring_agent.py    (агент мониторинга)"
echo "   - docker/                (Dockerfile, entrypoint)"
echo "   - docker-compose.yml"
echo "   - setup.sh               (скрипт установки/обновления)"
echo "   - install-agent.sh"
echo "   - .env.example, package.json, drizzle.config.js"
echo "   - uploads/, backups/, logs/ (пустые директории)"
echo ""
info "🚀 Деплой на VPS:"
echo "   1. Скопируйте panpan.tar.gz на сервер"
echo "   2. Распакуйте: tar -xzf panpan.tar.gz"
echo "   3. Запустите: sudo ./setup.sh install"
echo ""
info "🔄 Обновление на VPS:"
echo "   1. Скопируйте новый panpan.tar.gz на сервер"
echo "   2. Распакуйте поверх существующей установки: tar -xzf panpan.tar.gz"
echo "   3. Запустите: sudo ./setup.sh update"
echo ""

success "Готово! 🎉"
