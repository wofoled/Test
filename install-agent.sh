#!/bin/bash

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

if [ "$EUID" -ne 0 ]; then
    log_error "This script must be run as root (use sudo)"
    exit 1
fi

# Parse configuration from base64 parameter or environment variables
if [ -n "$1" ]; then
    # Base64 configuration passed as parameter
    log_info "Parsing configuration from base64 parameter..."
    CONFIG_JSON=$(echo "$1" | base64 -d 2>/dev/null || echo "")

    if [ -z "$CONFIG_JSON" ]; then
        log_error "Failed to decode base64 configuration"
        exit 1
    fi

    # Extract values from JSON using grep and sed (portable approach)
    API_KEY=$(echo "$CONFIG_JSON" | grep -o '"api_key"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"api_key"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/')
    HUB_URL=$(echo "$CONFIG_JSON" | grep -o '"hub_url"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"hub_url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/')
    METRICS_INTERVAL=$(echo "$CONFIG_JSON" | grep -o '"metrics_interval"[[:space:]]*:[[:space:]]*[0-9]*' | sed 's/.*:[[:space:]]*\([0-9]*\).*/\1/')
    DOCKER_ENABLED=$(echo "$CONFIG_JSON" | grep -o '"docker_enabled"[[:space:]]*:[[:space:]]*\(true\|false\)' | sed 's/.*:[[:space:]]*\(true\|false\).*/\1/')
    AUTO_UPDATE=$(echo "$CONFIG_JSON" | grep -o '"auto_update"[[:space:]]*:[[:space:]]*\(true\|false\)' | sed 's/.*:[[:space:]]*\(true\|false\).*/\1/')

    # Set defaults if not found
    METRICS_INTERVAL="${METRICS_INTERVAL:-60}"
    DOCKER_ENABLED="${DOCKER_ENABLED:-true}"
    AUTO_UPDATE="${AUTO_UPDATE:-false}"

    log_info "Configuration parsed from parameter"
else
    # Environment variables (legacy mode)
    if [ -z "$HUB_URL" ]; then
        log_error "HUB_URL environment variable is required"
        echo "Usage: HUB_URL=https://your-hub.example.com API_KEY=your-api-key bash install.sh"
        echo "   OR: curl -fsSL https://your-hub.example.com/install-agent.sh | bash -s -- <base64_config>"
        exit 1
    fi

    if [ -z "$API_KEY" ]; then
        log_error "API_KEY environment variable is required"
        echo "Usage: HUB_URL=https://your-hub.example.com API_KEY=your-api-key bash install.sh"
        echo "   OR: curl -fsSL https://your-hub.example.com/install-agent.sh | bash -s -- <base64_config>"
        exit 1
    fi

    AUTO_UPDATE="${AUTO_UPDATE:-false}"
    METRICS_INTERVAL="${METRICS_INTERVAL:-60}"
    DOCKER_ENABLED="${DOCKER_ENABLED:-true}"

    log_info "Configuration loaded from environment variables"
fi

log_info "Starting Productivity Hub Monitoring Agent installation..."
log_info "Hub URL: $HUB_URL"
log_info "Metrics interval: ${METRICS_INTERVAL}s"
log_info "Docker monitoring: $DOCKER_ENABLED"
log_info "Auto-update: $AUTO_UPDATE"

detect_os() {
    if [ -f /etc/os-release ]; then
        . /etc/os-release
        OS=$ID
        OS_VERSION=$VERSION_ID
    else
        log_error "Cannot detect OS. /etc/os-release not found."
        exit 1
    fi

    log_info "Detected OS: $OS $OS_VERSION"
}

install_dependencies() {
    log_info "Installing dependencies..."

    case "$OS" in
        ubuntu|debian)
            apt-get update -qq
            apt-get install -y python3 python3-pip python3-venv curl >/dev/null 2>&1
            ;;
        centos|rhel|rocky|almalinux)
            yum install -y python3 python3-pip curl >/dev/null 2>&1
            ;;
        fedora)
            dnf install -y python3 python3-pip curl >/dev/null 2>&1
            ;;
        alpine)
            apk add --no-cache python3 py3-pip py3-virtualenv curl >/dev/null 2>&1
            ;;
        *)
            log_error "Unsupported OS: $OS"
            log_error "Supported: Ubuntu, Debian, CentOS, RHEL, Rocky, AlmaLinux, Fedora, Alpine"
            exit 1
            ;;
    esac

    log_info "Installing Python packages..."
    AGENT_DIR="/opt/productivity-hub-agent"
    mkdir -p "$AGENT_DIR"

    # Define required Python packages
    # Note: docker module is always installed to avoid "module not found" errors
    # If Docker is not installed on the server, the module will just not be used
    REQUIRED_PACKAGES="pip psutil requests python-dotenv websocket-client docker"

    # Try to install packages, handle externally-managed-environment
    if python3 -m pip install --upgrade $REQUIRED_PACKAGES >/dev/null 2>&1; then
        log_info "Python packages installed via pip"
    elif python3 -m pip install --break-system-packages --upgrade $REQUIRED_PACKAGES >/dev/null 2>&1; then
        log_info "Python packages installed via pip (with --break-system-packages)"
    else
        # Fall back to virtual environment
        log_info "Creating Python virtual environment..."
        python3 -m venv "$AGENT_DIR/venv"

        if [ -f "$AGENT_DIR/venv/bin/pip" ]; then
            "$AGENT_DIR/venv/bin/pip" install --upgrade $REQUIRED_PACKAGES >/dev/null 2>&1
            log_info "Python packages installed in virtual environment"
            USE_VENV=true
        else
            log_error "Failed to install Python packages"
            exit 1
        fi
    fi
}

download_agent() {
    log_info "Downloading monitoring agent from $HUB_URL/agent/monitoring_agent.py..."

    AGENT_DIR="/opt/productivity-hub-agent"
    
    # Create queue directory for offline metrics storage
    log_info "Creating queue directory..."
    mkdir -p /var/lib/monitoring-agent
    chmod 755 /var/lib/monitoring-agent
    touch /var/lib/monitoring-agent/queue.json
    echo "[]" > /var/lib/monitoring-agent/queue.json
    chmod 644 /var/lib/monitoring-agent/queue.json

    # Try with --insecure flag and verbose error output
    if ! curl --insecure -fsSL -o "$AGENT_DIR/monitoring_agent.py" "$HUB_URL/agent/monitoring_agent.py" 2>&1; then
        log_error "Failed to download agent from $HUB_URL/agent/monitoring_agent.py"
        log_info "Attempting download with additional SSL bypass options..."

        # Fallback: try with explicit SSL options
        if ! curl -k --tlsv1.2 -fsSL -o "$AGENT_DIR/monitoring_agent.py" "$HUB_URL/agent/monitoring_agent.py" 2>&1; then
            log_error "All download attempts failed. Please check:"
            log_error "  1. Server URL is accessible: $HUB_URL"
            log_error "  2. SSL certificate is valid"
            log_error "  3. Firewall allows HTTPS connections"
            exit 1
        fi
    fi

    chmod +x "$AGENT_DIR/monitoring_agent.py"

    log_info "Creating configuration files..."

    # Create .env file for backward compatibility
    cat > "$AGENT_DIR/.env" <<EOF
HUB_URL=$HUB_URL
API_KEY=$API_KEY
AUTO_UPDATE=$AUTO_UPDATE
METRICS_INTERVAL=$METRICS_INTERVAL
DOCKER_ENABLED=$DOCKER_ENABLED
EOF
    chmod 600 "$AGENT_DIR/.env"

    # Create full config.json from base64 parameter
    CONFIG_DIR="/etc/monitoring-agent"
    mkdir -p "$CONFIG_DIR"

    if [ -n "$1" ] && [ -n "$CONFIG_JSON" ]; then
        log_info "Creating detailed configuration file..."
        echo "$CONFIG_JSON" > "$CONFIG_DIR/config.json"
        chmod 600 "$CONFIG_DIR/config.json"
        log_info "Configuration file created at $CONFIG_DIR/config.json"
    else
        log_info "Creating basic configuration file..."
        cat > "$CONFIG_DIR/config.json" <<EOF
{
  "server_url": "$HUB_URL/api/metrics",
  "api_key": "$API_KEY",
  "interval": $METRICS_INTERVAL,
  "auto_update": $AUTO_UPDATE,
  "enabled_metrics": ["cpu", "ram", "disk", "network", "system", "docker"],
  "collect_all_processes": true,
  "process_collection_limit": 0
}
EOF
        chmod 600 "$CONFIG_DIR/config.json"
    fi
}

detect_init_system() {
    if [ -x /usr/bin/systemctl ] && [ -d /run/systemd/system ]; then
        echo "systemd"
        echo "/usr/bin/systemctl" > /opt/productivity-hub-agent/.init_ctl
    elif [ -x /sbin/rc-service ]; then
        echo "openrc"
        echo "/sbin/rc-service" > /opt/productivity-hub-agent/.init_ctl
    elif [ -x /usr/sbin/rc-service ]; then
        echo "openrc"
        echo "/usr/sbin/rc-service" > /opt/productivity-hub-agent/.init_ctl
    elif [ -x /bin/rc-service ]; then
        echo "openrc"
        echo "/bin/rc-service" > /opt/productivity-hub-agent/.init_ctl
    else
        log_error "Unsupported init system. Only systemd and OpenRC are supported."
        exit 1
    fi
}

create_systemd_service() {
    INIT_CTL="$1"
    log_info "Creating systemd service..."

    # Determine Python executable path
    if [ "$USE_VENV" = "true" ]; then
        PYTHON_EXEC="/opt/productivity-hub-agent/venv/bin/python3"
    else
        PYTHON_EXEC="/usr/bin/python3"
    fi

    cat > /etc/systemd/system/productivity-hub-agent.service <<EOF
[Unit]
Description=Productivity Hub Monitoring Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/productivity-hub-agent
EnvironmentFile=/opt/productivity-hub-agent/.env
ExecStart=$PYTHON_EXEC /opt/productivity-hub-agent/monitoring_agent.py
Restart=always
RestartSec=10
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

    $INIT_CTL daemon-reload
    $INIT_CTL enable productivity-hub-agent.service
    $INIT_CTL start productivity-hub-agent.service

    log_info "Service enabled and started"
}

create_openrc_service() {
    INIT_CTL="$1"
    log_info "Creating OpenRC service..."

    # Determine Python executable path
    if [ "$USE_VENV" = "true" ]; then
        PYTHON_CMD="/opt/productivity-hub-agent/venv/bin/python3"
    else
        PYTHON_CMD="/usr/bin/python3"
    fi

    cat > /etc/init.d/productivity-hub-agent <<EOF
#!/sbin/openrc-run

name="Productivity Hub Monitoring Agent"
description="Monitors system metrics and sends them to the hub"

command="$PYTHON_CMD"
command_args="/opt/productivity-hub-agent/monitoring_agent.py"
command_background=true
pidfile="/run/productivity-hub-agent.pid"
directory="/opt/productivity-hub-agent"

depend() {
    need net
    after firewall
}

start_pre() {
    if [ -f /opt/productivity-hub-agent/.env ]; then
        set -a
        . /opt/productivity-hub-agent/.env
        set +a
    fi
}
EOF

    chmod +x /etc/init.d/productivity-hub-agent

    RC_UPDATE=$(dirname "$INIT_CTL")/rc-update
    if [ ! -x "$RC_UPDATE" ]; then
        RC_UPDATE=/sbin/rc-update
    fi

    $RC_UPDATE add productivity-hub-agent default
    $INIT_CTL productivity-hub-agent start

    log_info "Service enabled and started"
}

setup_service() {
    INIT_SYSTEM=$(detect_init_system)
    INIT_CTL=$(cat /opt/productivity-hub-agent/.init_ctl 2>/dev/null)

    if [ -z "$INIT_CTL" ] || [ ! -x "$INIT_CTL" ]; then
        log_error "Init control path not found or not executable"
        exit 1
    fi

    log_info "Detected init system: $INIT_SYSTEM"
    log_info "Using init control: $INIT_CTL"

    case "$INIT_SYSTEM" in
        systemd)
            create_systemd_service "$INIT_CTL"
            ;;
        openrc)
            create_openrc_service "$INIT_CTL"
            ;;
        *)
            log_error "Unsupported init system: $INIT_SYSTEM"
            exit 1
            ;;
    esac
}

create_cron_update() {
    if [ "$AUTO_UPDATE" = "true" ]; then
        log_info "Setting up auto-update cron job (daily at 3 AM)..."

        cat > /etc/cron.d/productivity-hub-agent-update <<EOF
0 3 * * * root /opt/productivity-hub-agent/update.sh >> /var/log/productivity-hub-agent-update.log 2>&1
EOF

        # Determine Python executable for update script
        if [ "$USE_VENV" = "true" ]; then
            PYTHON_PATH="/opt/productivity-hub-agent/venv/bin/python3"
        else
            PYTHON_PATH="/usr/bin/python3"
        fi

        cat > /opt/productivity-hub-agent/update.sh <<EOF
#!/bin/bash
set -e

AGENT_DIR="/opt/productivity-hub-agent"
source "\$AGENT_DIR/.env"

CURRENT_VERSION=\$(grep "AGENT_VERSION" "\$AGENT_DIR/monitoring_agent.py" | cut -d'"' -f2 || echo "unknown")
LATEST_VERSION=\$(curl -k -fsSL "\$HUB_URL/agent/version" | $PYTHON_PATH -c "import sys, json; print(json.load(sys.stdin)['version'])")

if [ "\$CURRENT_VERSION" != "\$LATEST_VERSION" ]; then
    echo "[\$(date)] Updating from \$CURRENT_VERSION to \$LATEST_VERSION"
    curl -k -fsSL -o "\$AGENT_DIR/monitoring_agent.py.new" "\$HUB_URL/agent/monitoring_agent.py"
    mv "\$AGENT_DIR/monitoring_agent.py.new" "\$AGENT_DIR/monitoring_agent.py"
    chmod +x "\$AGENT_DIR/monitoring_agent.py"

    INIT_CTL=\$(cat "\$AGENT_DIR/.init_ctl" 2>/dev/null)
    if [ -n "\$INIT_CTL" ] && [ -x "\$INIT_CTL" ]; then
        if echo "\$INIT_CTL" | grep -q systemctl; then
            \$INIT_CTL restart productivity-hub-agent.service
        else
            \$INIT_CTL productivity-hub-agent restart
        fi
    fi

    echo "[\$(date)] Update complete"
else
    echo "[\$(date)] Already at latest version \$CURRENT_VERSION"
fi
EOF

        chmod +x /opt/productivity-hub-agent/update.sh
        log_info "Auto-update configured"
    fi
}

verify_installation() {
    log_info "Verifying installation..."

    sleep 3

    INIT_SYSTEM=$(detect_init_system)
    INIT_CTL=$(cat /opt/productivity-hub-agent/.init_ctl 2>/dev/null)

    SERVICE_RUNNING=false
    case "$INIT_SYSTEM" in
        systemd)
            if $INIT_CTL is-active --quiet productivity-hub-agent.service 2>/dev/null; then
                SERVICE_RUNNING=true
            fi
            ;;
        openrc)
            if $INIT_CTL productivity-hub-agent status >/dev/null 2>&1; then
                SERVICE_RUNNING=true
            fi
            ;;
    esac

    if [ "$SERVICE_RUNNING" = true ]; then
        log_info "✓ Service is running"
    else
        log_error "✗ Service is not running"
        case "$INIT_SYSTEM" in
            systemd)
                log_info "Check logs with: journalctl -u productivity-hub-agent -f"
                ;;
            openrc)
                log_info "Check logs with: tail -f /var/log/messages"
                ;;
        esac
        exit 1
    fi

    if [ -f "/opt/productivity-hub-agent/monitoring_agent.py" ]; then
        log_info "✓ Agent file exists"
    else
        log_error "✗ Agent file not found"
        exit 1
    fi

    log_info "✓ Installation successful!"
}

print_usage() {
    INIT_CTL=$(cat /opt/productivity-hub-agent/.init_ctl 2>/dev/null || echo "")
    echo ""
    log_info "Agent Management Commands:"

    if echo "$INIT_CTL" | grep -q systemctl; then
        echo "  Status:   $INIT_CTL status productivity-hub-agent"
        echo "  Stop:     $INIT_CTL stop productivity-hub-agent"
        echo "  Start:    $INIT_CTL start productivity-hub-agent"
        echo "  Restart:  $INIT_CTL restart productivity-hub-agent"
        echo "  Logs:     journalctl -u productivity-hub-agent -f"
        echo "  Uninstall: $INIT_CTL stop productivity-hub-agent && $INIT_CTL disable productivity-hub-agent && rm -rf /opt/productivity-hub-agent /etc/systemd/system/productivity-hub-agent.service /etc/cron.d/productivity-hub-agent-update"
    else
        echo "  Status:   $INIT_CTL productivity-hub-agent status"
        echo "  Stop:     $INIT_CTL productivity-hub-agent stop"
        echo "  Start:    $INIT_CTL productivity-hub-agent start"
        echo "  Restart:  $INIT_CTL productivity-hub-agent restart"
        echo "  Logs:     tail -f /var/log/messages"
        echo "  Uninstall: $INIT_CTL productivity-hub-agent stop && rc-update del productivity-hub-agent && rm -rf /opt/productivity-hub-agent /etc/init.d/productivity-hub-agent /etc/cron.d/productivity-hub-agent-update"
    fi

    echo ""
}

detect_os
install_dependencies

# Pass CONFIG_JSON to download_agent if available
if [ -n "$CONFIG_JSON" ]; then
    download_agent "$CONFIG_JSON"
else
    download_agent
fi

setup_service
create_cron_update
verify_installation
print_usage

log_info "Installation complete! Agent is now monitoring this server."