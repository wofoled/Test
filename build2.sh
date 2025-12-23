#!/bin/bash

# ====================================================================================
# Скрипт компиляции проекта для деплоя на VPS (без node_modules)
# ====================================================================================
#
# Использование:
#   ./build2.sh
#
# Результат:
#   panpan.tar.gz - архив готовый для деплоя на VPS (без node_modules)
#
# Примечание:
#   После распаковки на сервере нужно выполнить: npm ci --omit=dev
#
# ====================================================================================

set -e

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
header "Компиляция проекта для деплоя (без node_modules)"
echo ""

if [ ! -f "package.json" ]; then
    error "package.json не найден! Запустите скрипт из корня проекта"
fi

if [ ! -f "vite.config.ts" ]; then
    error "vite.config.ts не найден! Запустите скрипт из корня проекта"
fi

if ! command -v node &> /dev/null; then
    error "Node.js не установлен! Установите Node.js 20+"
fi

NODE_VERSION=$(node --version | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
    error "Требуется Node.js 20+, установлена версия: $(node --version)"
fi

success "Node.js $(node --version) обнаружен"
echo ""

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
header "Установка зависимостей для компиляции"
echo ""

if [ ! -f "package-lock.json" ]; then
    warning "package-lock.json не найден! Генерация файла..."
    info "Установка зависимостей (npm install)..."
    npm install
    success "package-lock.json создан"
else
    info "Установка зависимостей..."
    npm ci
fi

success "Зависимости установлены"

echo ""
header "Компиляция проекта"
echo ""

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
header "Подготовка файлов для архива"
echo ""

BUILD_DIR=".build-tmp"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

info "Копирование файлов..."

cp -r dist "$BUILD_DIR/"
success "dist/ скопирован"

cp -r shared "$BUILD_DIR/"
success "shared/ скопирован"

mkdir -p "$BUILD_DIR/server"
cp -r server/scripts "$BUILD_DIR/server/"
success "server/scripts/ скопированы"

cp monitoring_agent.py "$BUILD_DIR/"
success "monitoring_agent.py скопирован"

cp -r docker "$BUILD_DIR/"
success "docker/ скопирован"

cp docker-compose.yml "$BUILD_DIR/"
success "docker-compose.yml скопирован"

cp setup.sh "$BUILD_DIR/"
cp install-agent.sh "$BUILD_DIR/"
chmod +x "$BUILD_DIR/setup.sh"
chmod +x "$BUILD_DIR/install-agent.sh"
success "Скрипты управления скопированы"

cp .env.example "$BUILD_DIR/"
cp package.json "$BUILD_DIR/"
if [ -f "package-lock.json" ]; then
    cp package-lock.json "$BUILD_DIR/"
fi
cp drizzle.config.js "$BUILD_DIR/"
success "Конфигурационные файлы скопированы"

mkdir -p "$BUILD_DIR/uploads"
mkdir -p "$BUILD_DIR/backups"
mkdir -p "$BUILD_DIR/logs"
success "Runtime директории созданы"

echo ""
header "Создание архива panpan.tar.gz"
echo ""

info "Упаковка файлов в архив..."
tar -czf panpan.tar.gz -C "$BUILD_DIR" .

if [ ! -f "panpan.tar.gz" ]; then
    error "Не удалось создать архив panpan.tar.gz"
fi

ARCHIVE_SIZE=$(du -h panpan.tar.gz | cut -f1)
success "Архив создан: panpan.tar.gz ($ARCHIVE_SIZE)"

info "Очистка временных файлов..."
rm -rf "$BUILD_DIR"

echo ""
header "Сборка завершена!"
echo ""

info "📦 Архив: panpan.tar.gz ($ARCHIVE_SIZE)"
echo ""
info "📋 Содержимое архива:"
echo "   - dist/                  (скомпилированный frontend + backend)"
echo "   - shared/                (схемы БД)"
echo "   - drizzle/               (миграции БД)"
echo "   - server/scripts/        (backup.sh)"
echo "   - monitoring_agent.py    (агент мониторинга)"
echo "   - docker/                (Dockerfile, entrypoint)"
echo "   - docker-compose.yml"
echo "   - setup.sh               (скрипт установки/обновления)"
echo "   - install-agent.sh"
echo "   - .env.example, package.json, package-lock.json, drizzle.config.js"
echo "   - uploads/, backups/, logs/ (пустые директории)"
echo ""
warning "⚠️  node_modules НЕ включены в архив!"
echo ""
info "🚀 Деплой на VPS:"
echo "   1. Скопируйте panpan.tar.gz на сервер"
echo "   2. Распакуйте: tar -xzf panpan.tar.gz"
echo "   3. Установите зависимости: npm ci --omit=dev"
echo "   4. Запустите: sudo ./setup.sh install"
echo ""
info "🔄 Обновление на VPS:"
echo "   1. Скопируйте новый panpan.tar.gz на сервер"
echo "   2. Распакуйте поверх существующей установки: tar -xzf panpan.tar.gz"
echo "   3. Обновите зависимости: npm ci --omit=dev"
echo "   4. Запустите: sudo ./setup.sh update"
echo ""

success "Готово! 🎉"
