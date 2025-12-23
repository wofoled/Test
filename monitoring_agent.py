#!/usr/bin/env python3
"""
VPS/VDS Server Monitoring Agent
Collects and sends system metrics to the monitoring dashboard

Installation:
  Use the installation script from the hub (recommended):
    curl -fsSL <HUB_URL>/agent/install.sh | bash -s -- <base64_config>
  
  Or install dependencies manually:
    pip3 install psutil requests python-dotenv websocket-client docker

Configuration (priority order):
  1. Config file: /etc/monitoring-agent/config.json
     {
       "server_url": "https://your-server.com/api/metrics",
       "api_key": "your-api-key-here",
       "interval": 60,
       "enabled_metrics": ["cpu", "ram", "disk", "network", "system", "docker"],
       "collect_all_processes": true,
       "process_collection_limit": 100,
       "monitor_processes": ["nginx", "mysql", "docker", "redis"]
     }
     
     Process collection options:
       - collect_all_processes: true/false - collect all processes with full info (default: true)
       - process_collection_limit: int - max number of processes to collect (default: 100, top by CPU)
       - monitor_processes: list - additional specific processes to monitor (backward compatible)
  
  2. Environment variables (fallback):
     export SERVER_URL=https://your-server.com/api/metrics
     export API_KEY=your-api-key-here
     export COLLECTION_INTERVAL=60
"""

import warnings
import sys
import os

# Disable ALL SSL/TLS warnings before any other imports
# WARNING: SSL verification is disabled for this agent
# This should only be used in trusted environments
warnings.filterwarnings('ignore', message='Unverified HTTPS request')
warnings.filterwarnings('ignore', category=Warning, module='urllib3')

import psutil
import requests
import time
import json
import fcntl
import threading
import shutil
import logging
import ssl
import urllib3
from logging.handlers import RotatingFileHandler
from datetime import datetime, UTC
from dotenv import load_dotenv
from typing import TypedDict, Optional, Dict, Any, List, Union, Tuple
import websocket  # type: ignore[import-untyped]
from websocket import WebSocketApp  # type: ignore[import-untyped]
from urllib.parse import urlparse

# Double disable SSL warnings after imports
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

load_dotenv()

AGENT_VERSION = "1.2.1"

_ws_client: Optional[Any] = None


def setup_logger() -> logging.Logger:
    """
    Setup logger with rotating file handler
    
    Logs are written to /var/log/monitoring-agent.log with 30MB size limit
    and 1 backup file kept. Falls back to /tmp if /var/log is not writable.
    
    Returns:
        Configured logger instance
    """
    logger = logging.getLogger("monitoring_agent")
    logger.setLevel(logging.INFO)
    
    # Remove existing handlers to avoid duplicates
    logger.handlers.clear()
    
    # Determine log file path
    log_dir = "/var/log"
    if not os.access(log_dir, os.W_OK):
        log_dir = "/tmp"
    log_file = os.path.join(log_dir, "monitoring-agent.log")
    
    # Create rotating file handler (30MB = 31457280 bytes)
    handler = RotatingFileHandler(
        log_file,
        maxBytes=31457280,  # 30MB
        backupCount=1
    )
    
    # Set log format
    formatter = logging.Formatter(
        '%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    
    return logger


logger = setup_logger()

ALLOWED_COMMANDS = {
    'docker': ['list_containers', 'start', 'stop', 'restart', 'remove', 'pause', 'unpause', 
               'logs', 'logs_stream', 'logs_stream_stop', 'exec', 'inspect', 'list_images', 
               'pull_image', 'remove_image', 'prune'],
    'service': ['list', 'start', 'stop', 'restart', 'enable', 'disable', 'status', 'reload', 'logs'],
    'cron': ['list', 'add', 'edit', 'delete', 'enable', 'disable', 'run_now'],
    'system': ['reboot', 'shutdown', 'update_packages', 'cleanup', 'disk_usage', 'find_large_files'],
    'process': ['list', 'kill', 'search'],
    'logs': ['view', 'read', 'tail', 'tail_stop', 'download'],
    'network': ['connections', 'listening_ports', 'list_ports', 'list_connections', 'ping'],
    'file': ['list', 'view', 'read', 'write', 'stat'],
    'backup': ['status', 'list'],
    'shell': ['execute'],
    'terminal': ['start', 'input', 'resize', 'stop'],
    'agent': ['check_update', 'force_update', 'status', 'get_version', 'get_update_status']
}


def _get_docker_client() -> Any:
    """
    Get Docker client with proper error handling
    
    Returns:
        Docker client instance
        
    Raises:
        Exception: If docker module is not installed or Docker is not accessible
    """
    try:
        import docker
        client = docker.from_env()
        # Verify connection by pinging Docker daemon
        client.ping()
        return client
    except ImportError:
        logger.error("[DOCKER] Docker Python module is not installed")
        raise Exception("Docker Python module is not installed. Please install it with: pip3 install docker")
    except Exception as e:
        error_msg = str(e).lower()
        logger.error(f"[DOCKER] Failed to connect to Docker: {e}")
        
        if 'permission denied' in error_msg:
            raise Exception("Permission denied accessing Docker. Make sure the user has permissions to access Docker socket.")
        elif 'connection refused' in error_msg or 'not found' in error_msg or 'no such file' in error_msg:
            raise Exception("Docker is not running or not installed on this server.")
        elif 'timeout' in error_msg:
            raise Exception("Docker daemon connection timed out. Is Docker running?")
        else:
            raise Exception(f"Failed to connect to Docker: {str(e)}")


class CommandHandler:
    """Handler for executing commands from the server"""
    
    def __init__(self) -> None:
        self.log_streams: Dict[str, Any] = {}
        self.terminal_sessions: Dict[str, Any] = {}
        self.ws_client: Optional[Any] = None
        
    def is_command_allowed(self, command_type: str, action: str) -> bool:
        """Check if command is in whitelist"""
        return command_type in ALLOWED_COMMANDS and action in ALLOWED_COMMANDS[command_type]
    
    def execute_command(self, command_type: str, action: str, params: Dict[str, Any]) -> Dict[str, Any]:
        """Execute a command and return result"""
        if not self.is_command_allowed(command_type, action):
            return {
                "success": False,
                "error": f"Command not allowed: {command_type}.{action}"
            }
        
        handler_name = f"handle_{command_type}_{action}"
        handler = getattr(self, handler_name, None)
        
        if not handler or not callable(handler):
            return {
                "success": False,
                "error": f"Handler not implemented: {command_type}.{action}"
            }
        
        try:
            result = handler(params)
            return {
                "success": True,
                "data": result
            }
        except Exception as e:
            return {
                "success": False,
                "error": str(e)
            }
    
    def handle_docker_list_containers(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """
        List Docker containers
        
        Args:
            params: {
                'all': bool - Show all containers (default: True)
                'include_stats': bool - Include CPU/memory stats (default: False, SLOW!)
            }
            
        Note:
            Getting stats is VERY slow (1-2 seconds per container).
            For quick listing, set include_stats=False (default).
        """
        try:
            client = _get_docker_client()
            
            show_all = params.get('all', True)
            include_stats = params.get('include_stats', False)
            containers = client.containers.list(all=show_all)
            
            result = []
            for container in containers:
                cpu_percent = 0
                memory_percent = 0
                
                # Only get stats if explicitly requested (SLOW operation!)
                if include_stats:
                    try:
                        stats = container.stats(stream=False)  # type: ignore[union-attr]
                        
                        cpu_delta = stats['cpu_stats']['cpu_usage']['total_usage'] - \
                                   stats['precpu_stats']['cpu_usage']['total_usage']
                        system_delta = stats['cpu_stats']['system_cpu_usage'] - \
                                      stats['precpu_stats']['system_cpu_usage']
                        cpu_count = stats['cpu_stats'].get('online_cpus', 1)
                        
                        if system_delta > 0 and cpu_count > 0:
                            cpu_percent = (cpu_delta / system_delta) * cpu_count * 100
                        
                        memory_usage = stats['memory_stats'].get('usage', 0)
                        memory_limit = stats['memory_stats'].get('limit', 1)
                        memory_percent = (memory_usage / memory_limit) * 100 if memory_limit > 0 else 0
                        
                    except:
                        cpu_percent = 0
                        memory_percent = 0
                
                ports = []
                container_ports = getattr(container, 'ports', None)
                if container_ports:
                    for private_port, bindings in container_ports.items():
                        if bindings:
                            for binding in bindings:
                                ports.append(f"{binding['HostPort']}:{private_port}")
                        else:
                            ports.append(str(private_port))
                
                container_image = getattr(container, 'image', None)
                image_name = ""
                if container_image:
                    image_tags = getattr(container_image, 'tags', [])
                    image_name = image_tags[0] if image_tags else getattr(container_image, 'short_id', '')
                
                container_attrs = getattr(container, 'attrs', None) or {}
                container_state = container_attrs.get('State', {}).get('Status', 'unknown')
                
                result.append({
                    "id": getattr(container, 'id', ''),
                    "name": getattr(container, 'name', ''),
                    "image": image_name,
                    "status": getattr(container, 'status', 'unknown'),
                    "state": container_state,
                    "ports": ports,
                    "cpu": round(cpu_percent, 2),
                    "memory": round(memory_percent, 2)
                })
            
            return {"containers": result}
            
        except Exception as e:
            raise Exception(f"Failed to list containers: {str(e)}")
    
    def handle_docker_start(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Start Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            container.start()  # type: ignore[union-attr]
            return {"message": f"Container {getattr(container, 'name', 'unknown')} started"}
        except Exception as e:
            raise Exception(f"Failed to start container: {str(e)}")
    
    def handle_docker_stop(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Stop Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            timeout = params.get('timeout', 10)
            container.stop(timeout=timeout)  # type: ignore[union-attr]
            return {"message": f"Container {getattr(container, 'name', 'unknown')} stopped"}
        except Exception as e:
            raise Exception(f"Failed to stop container: {str(e)}")
    
    def handle_docker_restart(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Restart Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            timeout = params.get('timeout', 10)
            container.restart(timeout=timeout)  # type: ignore[union-attr]
            return {"message": f"Container {getattr(container, 'name', 'unknown')} restarted"}
        except Exception as e:
            raise Exception(f"Failed to restart container: {str(e)}")
    
    def handle_docker_remove(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Remove Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            force = params.get('force', False)
            volumes = params.get('volumes', False)
            container.remove(force=force, v=volumes)  # type: ignore[union-attr]
            return {"message": "Container removed"}
        except Exception as e:
            raise Exception(f"Failed to remove container: {str(e)}")
    
    def handle_docker_logs(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get Docker container logs"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            
            tail = params.get('tail', 100)
            timestamps = params.get('timestamps', True)
            
            logs = container.logs(tail=tail, timestamps=timestamps).decode('utf-8')  # type: ignore[union-attr]
            log_lines = []
            
            for line in logs.strip().split('\n'):
                if timestamps and ' ' in line:
                    timestamp, text = line.split(' ', 1)
                    log_lines.append({"timestamp": timestamp, "text": text})
                else:
                    log_lines.append({"timestamp": None, "text": line})
            
            return {"logs": log_lines}
        except Exception as e:
            raise Exception(f"Failed to get logs: {str(e)}")
    
    def handle_docker_exec(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Execute command in Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            
            command = params['command']
            workdir = params.get('workDir')
            user = params.get('user')
            
            exec_result = container.exec_run(  # type: ignore[union-attr]
                command,
                workdir=workdir,
                user=user
            )
            
            return {
                "exitCode": exec_result.exit_code,
                "output": exec_result.output.decode('utf-8')
            }
        except Exception as e:
            raise Exception(f"Failed to execute command: {str(e)}")
    
    def handle_docker_inspect(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Inspect Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            return getattr(container, 'attrs', None) or {}
        except Exception as e:
            raise Exception(f"Failed to inspect container: {str(e)}")
    
    def handle_docker_pause(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Pause Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            container.pause()  # type: ignore[union-attr]
            return {"message": f"Container {getattr(container, 'name', 'unknown')} paused"}
        except Exception as e:
            raise Exception(f"Failed to pause container: {str(e)}")
    
    def handle_docker_unpause(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Unpause Docker container"""
        try:
            client = _get_docker_client()
            container = client.containers.get(params['containerId'])
            container.unpause()  # type: ignore[union-attr]
            return {"message": f"Container {getattr(container, 'name', 'unknown')} unpaused"}
        except Exception as e:
            raise Exception(f"Failed to unpause container: {str(e)}")
    
    def handle_docker_list_images(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List Docker images"""
        try:
            client = _get_docker_client()
            images = client.images.list()
            
            result = []
            for image in images:
                image_attrs = getattr(image, 'attrs', None) or {}
                tags = getattr(image, 'tags', []) or []
                
                result.append({
                    "id": getattr(image, 'short_id', '').replace('sha256:', ''),
                    "fullId": getattr(image, 'id', ''),
                    "tags": tags,
                    "size": image_attrs.get('Size', 0),
                    "created": image_attrs.get('Created', ''),
                    "labels": image_attrs.get('Config', {}).get('Labels', {}) or {}
                })
            
            return {"images": result}
        except Exception as e:
            raise Exception(f"Failed to list images: {str(e)}")
    
    def handle_docker_pull_image(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Pull Docker image from registry"""
        try:
            client = _get_docker_client()
            
            image_name = params.get('image')
            tag = params.get('tag', 'latest')
            
            if not image_name:
                raise Exception("Image name is required")
            
            full_image = f"{image_name}:{tag}"
            image = client.images.pull(image_name, tag=tag)
            
            return {
                "message": f"Image {full_image} pulled successfully",
                "id": getattr(image, 'short_id', '').replace('sha256:', ''),
                "tags": getattr(image, 'tags', [])
            }
        except Exception as e:
            raise Exception(f"Failed to pull image: {str(e)}")
    
    def handle_docker_remove_image(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Remove Docker image"""
        try:
            client = _get_docker_client()
            
            image_id = params.get('imageId')
            force = params.get('force', False)
            
            if not image_id:
                raise Exception("Image ID is required")
            
            client.images.remove(image_id, force=force)
            
            return {"message": f"Image {image_id} removed successfully"}
        except Exception as e:
            raise Exception(f"Failed to remove image: {str(e)}")
    
    def handle_docker_prune(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Prune unused Docker resources"""
        try:
            client = _get_docker_client()
            
            prune_images = params.get('images', True)
            prune_containers = params.get('containers', True)
            prune_volumes = params.get('volumes', False)
            
            result = {
                "containers": None,
                "images": None,
                "volumes": None
            }
            
            if prune_containers:
                containers_result = client.containers.prune()
                result["containers"] = {
                    "deleted": containers_result.get('ContainersDeleted', []) or [],
                    "spaceReclaimed": containers_result.get('SpaceReclaimed', 0)
                }
            
            if prune_images:
                images_result = client.images.prune()
                result["images"] = {
                    "deleted": len(images_result.get('ImagesDeleted', []) or []),
                    "spaceReclaimed": images_result.get('SpaceReclaimed', 0)
                }
            
            if prune_volumes:
                volumes_result = client.volumes.prune()
                result["volumes"] = {
                    "deleted": volumes_result.get('VolumesDeleted', []) or [],
                    "spaceReclaimed": volumes_result.get('SpaceReclaimed', 0)
                }
            
            return result
        except Exception as e:
            raise Exception(f"Failed to prune Docker resources: {str(e)}")
    
    def handle_service_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List systemd services"""
        try:
            import subprocess
            result = subprocess.run(
                ['systemctl', 'list-units', '--type=service', '--all', '--no-pager', '--plain'],
                capture_output=True,
                text=True,
                check=True
            )
            
            services = []
            for line in result.stdout.strip().split('\n')[1:]:
                if not line.strip():
                    continue
                parts = line.split()
                if len(parts) >= 4:
                    services.append({
                        "name": parts[0].replace('.service', ''),
                        "loaded": parts[1],
                        "active": parts[2],
                        "sub": parts[3],
                        "description": ' '.join(parts[4:]) if len(parts) > 4 else ""
                    })
            
            return {"services": services}
        except Exception as e:
            raise Exception(f"Failed to list services: {str(e)}")
    
    def handle_service_start(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Start systemd service"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'start', params['name']], check=True)
            return {"message": f"Service {params['name']} started"}
        except Exception as e:
            raise Exception(f"Failed to start service: {str(e)}")
    
    def handle_service_stop(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Stop systemd service"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'stop', params['name']], check=True)
            return {"message": f"Service {params['name']} stopped"}
        except Exception as e:
            raise Exception(f"Failed to stop service: {str(e)}")
    
    def handle_service_restart(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Restart systemd service"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'restart', params['name']], check=True)
            return {"message": f"Service {params['name']} restarted"}
        except Exception as e:
            raise Exception(f"Failed to restart service: {str(e)}")
    
    def handle_service_enable(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Enable systemd service at boot"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'enable', params['name']], check=True)
            return {"message": f"Service {params['name']} enabled at boot"}
        except Exception as e:
            raise Exception(f"Failed to enable service: {str(e)}")
    
    def handle_service_disable(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Disable systemd service at boot"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'disable', params['name']], check=True)
            return {"message": f"Service {params['name']} disabled at boot"}
        except Exception as e:
            raise Exception(f"Failed to disable service: {str(e)}")
    
    def handle_service_status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get systemd service status"""
        try:
            import subprocess
            result = subprocess.run(
                ['systemctl', 'status', params['name']],
                capture_output=True,
                text=True
            )
            
            return {
                "name": params['name'],
                "status": "active" if result.returncode == 0 else "inactive",
                "output": result.stdout
            }
        except Exception as e:
            raise Exception(f"Failed to get service status: {str(e)}")
    
    def handle_service_reload(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Reload systemd service configuration"""
        try:
            import subprocess
            subprocess.run(['systemctl', 'reload', params['name']], check=True)
            return {"message": f"Configuration reloaded for {params['name']}"}
        except Exception as e:
            raise Exception(f"Failed to reload service: {str(e)}")
    
    def handle_service_logs(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get systemd service logs"""
        try:
            import subprocess
            lines = params.get('lines', 100)
            result = subprocess.run(
                ['journalctl', '-u', params['name'], '-n', str(lines), '--no-pager'],
                capture_output=True,
                text=True,
                check=True
            )
            
            return {"logs": result.stdout}
        except Exception as e:
            raise Exception(f"Failed to get service logs: {str(e)}")
    
    def handle_cron_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List cron jobs"""
        try:
            import subprocess
            result = subprocess.run(
                ['crontab', '-l'],
                capture_output=True,
                text=True
            )
            
            jobs = []
            if result.returncode == 0:
                job_count = 0
                for line in result.stdout.strip().split('\n'):
                    is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                    
                    if is_cron_job and schedule and command:
                        jobs.append({
                            "id": f"cron-{job_count}",
                            "schedule": schedule,
                            "command": command,
                            "enabled": not is_disabled,
                            "human": self._parse_cron_schedule(schedule)
                        })
                        job_count += 1
            
            return {"jobs": jobs}
        except Exception as e:
            raise Exception(f"Failed to list cron jobs: {str(e)}")
    
    def _is_valid_cron_field(self, field: str) -> bool:
        """Check if a string looks like a valid cron field"""
        if field == '*':
            return True
        if field.startswith('*/') and field[2:].isdigit():
            return True
        if field.isdigit():
            return True
        if ',' in field:
            return all(p.isdigit() or p == '*' for p in field.split(','))
        if '-' in field:
            parts = field.split('-')
            return len(parts) == 2 and all(p.isdigit() for p in parts)
        return False
    
    def _parse_cron_line(self, line: str) -> Tuple[bool, bool, Optional[str], Optional[str]]:
        """
        Parse a crontab line and determine if it's a cron job.
        
        Returns:
            Tuple of (is_cron_job, is_disabled, schedule, command)
            - is_cron_job: True if line is a valid cron job (enabled or disabled)
            - is_disabled: True if cron job is commented out (disabled)
            - schedule: The cron schedule (5 fields) if is_cron_job, else None
            - command: The command to run if is_cron_job, else None
        """
        if not line.strip():
            return (False, False, None, None)
        
        check_line = line.strip()
        is_disabled = False
        
        if check_line.startswith('#'):
            uncommented = check_line[1:].lstrip()
            parts = uncommented.split(None, 5)
            if len(parts) >= 6 and all(self._is_valid_cron_field(p) for p in parts[:5]):
                is_disabled = True
                schedule = ' '.join(parts[:5])
                command = parts[5]
                return (True, True, schedule, command)
            return (False, False, None, None)
        else:
            parts = check_line.split(None, 5)
            if len(parts) >= 6 and all(self._is_valid_cron_field(p) for p in parts[:5]):
                schedule = ' '.join(parts[:5])
                command = parts[5]
                return (True, False, schedule, command)
            return (False, False, None, None)
    
    def _parse_cron_schedule(self, schedule: str) -> str:
        """Parse cron schedule to human-readable format"""
        parts = schedule.split()
        if len(parts) != 5:
            return schedule
        
        minute, hour, day, month, weekday = parts
        
        if schedule == "* * * * *":
            return "Every minute"
        elif schedule == "0 * * * *":
            return "Every hour"
        elif schedule == "0 0 * * *":
            return "Every day at midnight"
        elif minute.startswith("*/"):
            interval = minute[2:]
            return f"Every {interval} minutes"
        elif hour.startswith("*/"):
            interval = hour[2:]
            return f"Every {interval} hours"
        elif minute == "0" and hour.isdigit():
            return f"Every day at {hour}:00"
        
        return schedule
    
    def handle_cron_add(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Add new cron job"""
        try:
            import subprocess
            schedule = params['schedule']
            command = params['command']
            comment = params.get('comment', '')
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            current_cron = result.stdout.strip() if result.returncode == 0 else ""
            
            cron_line = f"{schedule} {command}"
            if comment:
                cron_line = f"# {comment}\n{cron_line}"
            
            if current_cron:
                new_cron = f"{current_cron}\n{cron_line}\n"
            else:
                new_cron = f"{cron_line}\n"
            
            subprocess.run(
                ['crontab', '-'],
                input=new_cron,
                text=True,
                check=True
            )
            
            return {
                "message": "Cron job added",
                "human": self._parse_cron_schedule(schedule)
            }
        except Exception as e:
            raise Exception(f"Failed to add cron job: {str(e)}")
    
    def handle_cron_delete(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Delete cron job"""
        try:
            import subprocess
            job_id = params['jobId']
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception("No crontab found")
            
            lines = result.stdout.strip().split('\n')
            idx = int(job_id.replace('cron-', ''))
            
            job_count = 0
            new_lines = []
            found = False
            for line in lines:
                is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                
                if is_cron_job:
                    if job_count == idx:
                        found = True
                    else:
                        new_lines.append(line)
                    job_count += 1
                else:
                    new_lines.append(line)
            
            if not found:
                raise Exception("Cron job not found")
            
            has_jobs = any(self._parse_cron_line(line)[0] for line in new_lines)
            
            if has_jobs:
                new_cron = '\n'.join(new_lines) + '\n'
                subprocess.run(['crontab', '-'], input=new_cron, text=True, check=True)
            else:
                subprocess.run(['crontab', '-r'], check=True)
            
            return {"message": "Cron job deleted"}
        except Exception as e:
            raise Exception(f"Failed to delete cron job: {str(e)}")
    
    def handle_cron_edit(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Edit existing cron job"""
        try:
            import subprocess
            job_id = params['jobId']
            new_schedule = params['schedule']
            new_command = params['command']
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception("No crontab found")
            
            lines = result.stdout.strip().split('\n')
            idx = int(job_id.replace('cron-', ''))
            
            job_count = 0
            new_lines = []
            found = False
            for line in lines:
                is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                
                if is_cron_job:
                    if job_count == idx:
                        if is_disabled:
                            new_lines.append(f"#{new_schedule} {new_command}")
                        else:
                            new_lines.append(f"{new_schedule} {new_command}")
                        found = True
                    else:
                        new_lines.append(line)
                    job_count += 1
                else:
                    new_lines.append(line)
            
            if not found:
                raise Exception("Cron job not found")
            
            new_cron = '\n'.join(new_lines) + '\n'
            subprocess.run(['crontab', '-'], input=new_cron, text=True, check=True)
            
            return {
                "message": "Cron job updated",
                "human": self._parse_cron_schedule(new_schedule)
            }
        except Exception as e:
            raise Exception(f"Failed to edit cron job: {str(e)}")
    
    def handle_cron_enable(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Enable disabled cron job (remove # comment)"""
        try:
            import subprocess
            job_id = params['jobId']
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception("No crontab found")
            
            lines = result.stdout.strip().split('\n')
            idx = int(job_id.replace('cron-', ''))
            
            job_count = 0
            new_lines = []
            found = False
            for line in lines:
                is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                
                if is_cron_job:
                    if job_count == idx:
                        if is_disabled and schedule and command:
                            new_lines.append(f"{schedule} {command}")
                        else:
                            new_lines.append(line)
                        found = True
                    else:
                        new_lines.append(line)
                    job_count += 1
                else:
                    new_lines.append(line)
            
            if not found:
                raise Exception("Cron job not found")
            
            new_cron = '\n'.join(new_lines) + '\n'
            subprocess.run(['crontab', '-'], input=new_cron, text=True, check=True)
            
            return {"message": "Cron job enabled"}
        except Exception as e:
            raise Exception(f"Failed to enable cron job: {str(e)}")
    
    def handle_cron_disable(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Disable cron job by commenting it out"""
        try:
            import subprocess
            job_id = params['jobId']
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception("No crontab found")
            
            lines = result.stdout.strip().split('\n')
            idx = int(job_id.replace('cron-', ''))
            
            job_count = 0
            new_lines = []
            found = False
            for line in lines:
                is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                
                if is_cron_job:
                    if job_count == idx:
                        if is_disabled:
                            new_lines.append(line)
                        elif schedule and command:
                            new_lines.append(f"#{schedule} {command}")
                        else:
                            new_lines.append(line)
                        found = True
                    else:
                        new_lines.append(line)
                    job_count += 1
                else:
                    new_lines.append(line)
            
            if not found:
                raise Exception("Cron job not found")
            
            new_cron = '\n'.join(new_lines) + '\n'
            subprocess.run(['crontab', '-'], input=new_cron, text=True, check=True)
            
            return {"message": "Cron job disabled"}
        except Exception as e:
            raise Exception(f"Failed to disable cron job: {str(e)}")
    
    def handle_cron_run_now(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Execute cron job command immediately"""
        try:
            import subprocess
            job_id = params['jobId']
            
            result = subprocess.run(['crontab', '-l'], capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception("No crontab found")
            
            lines = result.stdout.strip().split('\n')
            idx = int(job_id.replace('cron-', ''))
            
            job_count = 0
            target_command = None
            for line in lines:
                is_cron_job, is_disabled, schedule, command = self._parse_cron_line(line)
                
                if is_cron_job:
                    if job_count == idx:
                        target_command = command
                        break
                    job_count += 1
            
            if not target_command:
                raise Exception("Cron job not found")
            
            result = subprocess.run(
                target_command,
                shell=True,
                capture_output=True,
                text=True,
                timeout=60
            )
            
            return {
                "message": "Cron job executed",
                "output": result.stdout[:5000] if result.stdout else "",
                "error": result.stderr[:1000] if result.stderr else "",
                "exitCode": result.returncode
            }
        except subprocess.TimeoutExpired:
            return {
                "message": "Cron job execution timed out (60s limit)",
                "exitCode": -1
            }
        except Exception as e:
            raise Exception(f"Failed to run cron job: {str(e)}")
    
    def handle_system_disk_usage(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get disk usage information"""
        try:
            disks = []
            for partition in psutil.disk_partitions():
                try:
                    usage = psutil.disk_usage(partition.mountpoint)
                    disks.append({
                        "filesystem": partition.device,
                        "size": usage.total,
                        "used": usage.used,
                        "available": usage.free,
                        "percent": usage.percent,
                        "mountpoint": partition.mountpoint
                    })
                except:
                    continue
            
            return {"disks": disks}
        except Exception as e:
            raise Exception(f"Failed to get disk usage: {str(e)}")
    
    def handle_system_reboot(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Reboot system"""
        try:
            import subprocess
            delay = params.get('delay', 0)
            if delay > 0:
                subprocess.Popen(['shutdown', '-r', f'+{delay}'])
                return {"message": f"System will reboot in {delay} minutes"}
            else:
                subprocess.Popen(['shutdown', '-r', 'now'])
                return {"message": "System rebooting now"}
        except Exception as e:
            raise Exception(f"Failed to reboot: {str(e)}")
    
    def handle_system_shutdown(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Shutdown system"""
        try:
            import subprocess
            delay = params.get('delay', 0)
            if delay > 0:
                subprocess.Popen(['shutdown', '-h', f'+{delay}'])
                return {"message": f"System will shutdown in {delay} minutes"}
            else:
                subprocess.Popen(['shutdown', '-h', 'now'])
                return {"message": "System shutting down now"}
        except Exception as e:
            raise Exception(f"Failed to shutdown: {str(e)}")
    
    def handle_system_cleanup(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Cleanup system (apt cache, old kernels, logs)"""
        try:
            import subprocess
            space_freed = 0
            details = {}
            
            try:
                result = subprocess.run(['apt-get', 'clean'], capture_output=True)
                if result.returncode == 0:
                    details["aptCache"] = "cleaned"
            except:
                pass
            
            try:
                result = subprocess.run(['journalctl', '--vacuum-time=7d'], capture_output=True)
                if result.returncode == 0:
                    details["logs"] = "cleaned (older than 7 days)"
            except:
                pass
            
            return {
                "success": True,
                "details": details,
                "message": "System cleanup completed"
            }
        except Exception as e:
            raise Exception(f"Failed to cleanup: {str(e)}")
    
    def handle_system_find_large_files(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Find large files on system"""
        try:
            import subprocess
            path = params.get('path', '/')
            min_size = params.get('minSize', 1000000000)
            limit = params.get('limit', 20)
            
            min_size_mb = min_size // (1024 * 1024)
            
            result = subprocess.run(
                ['find', path, '-type', 'f', '-size', f'+{min_size_mb}M', '-exec', 'ls', '-lh', '{}', ';'],
                capture_output=True,
                text=True,
                timeout=30
            )
            
            files = []
            for line in result.stdout.strip().split('\n')[:limit]:
                if not line.strip():
                    continue
                parts = line.split()
                if len(parts) >= 9:
                    files.append({
                        "path": ' '.join(parts[8:]),
                        "size": parts[4],
                        "modified": ' '.join(parts[5:8])
                    })
            
            return {"files": files}
        except Exception as e:
            raise Exception(f"Failed to find large files: {str(e)}")
    
    def _get_practical_status(self, os_status: str, cpu_percent: float) -> str:
        """
        Determine practical process status based on OS status and CPU activity.
        
        In Linux, most processes show as 'sleeping' even when actively working,
        because they're waiting for I/O, network, or other events between CPU bursts.
        This function provides a more user-friendly status:
        
        - 'running': Process is actively using CPU (cpu > 0) OR OS reports 'running'
        - 'sleeping': Process is truly idle (no CPU usage, OS reports sleeping/idle)
        - 'disk-sleep': Process waiting for disk I/O (uninterruptible sleep)
        - 'stopped', 'zombie', 'dead': Keep as-is (terminal states)
        """
        os_status = (os_status or 'unknown').lower()
        
        # Terminal/special states - keep as-is
        if os_status in ['stopped', 'zombie', 'dead', 'tracing-stop']:
            return os_status
        
        # Disk I/O wait - keep as disk-sleep
        if os_status in ['disk-sleep', 'uninterruptible']:
            return 'disk-sleep'
        
        # If OS says running, it's running
        if os_status == 'running':
            return 'running'
        
        # Key logic: if process has CPU activity, it's "running" from user perspective
        # even if OS shows it as sleeping (which is normal between CPU bursts)
        if cpu_percent is not None and cpu_percent > 0:
            return 'running'
        
        # Truly idle processes
        if os_status in ['sleeping', 'idle', 'waiting', 'parked', 'waking']:
            return 'sleeping'
        
        return os_status if os_status else 'unknown'

    def handle_process_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List running processes with extended information"""
        try:
            sort_by = params.get('sortBy', 'cpu')
            sort_order = params.get('sortOrder', 'desc')
            limit = params.get('limit', 0)  # 0 = unlimited
            search = params.get('search', '').lower()
            status_filter = params.get('statusFilter', 'all')
            
            processes = []
            attrs = ['pid', 'name', 'username', 'cpu_percent', 'memory_percent', 
                     'status', 'create_time', 'cmdline', 'ppid', 'num_threads',
                     'memory_info', 'nice', 'num_fds']
            
            for proc in psutil.process_iter(attrs):
                try:
                    pinfo = proc.info
                    
                    # Filter by search term
                    if search:
                        name_match = search in (pinfo['name'] or '').lower()
                        cmd_match = search in ' '.join(pinfo.get('cmdline') or []).lower()
                        user_match = search in (pinfo['username'] or '').lower()
                        pid_match = search in str(pinfo['pid'])
                        if not (name_match or cmd_match or user_match or pid_match):
                            continue
                    
                    # Get practical status based on OS status + CPU activity
                    os_status = pinfo['status'] or 'unknown'
                    cpu_percent = pinfo['cpu_percent'] or 0
                    proc_status = self._get_practical_status(os_status, cpu_percent)
                    
                    # Filter by status (using practical status)
                    if status_filter != 'all':
                        if status_filter == 'running' and proc_status != 'running':
                            continue
                        elif status_filter == 'sleeping' and proc_status not in ['sleeping', 'idle', 'waiting', 'disk-sleep']:
                            continue
                        elif status_filter == 'stopped' and proc_status not in ['stopped', 'zombie', 'dead', 'tracing-stop']:
                            continue
                    
                    # Get memory info
                    mem_info = pinfo.get('memory_info')
                    rss = mem_info.rss if mem_info else 0
                    vms = mem_info.vms if mem_info else 0
                    
                    # Get command line as string
                    cmdline = pinfo.get('cmdline')
                    command = ' '.join(cmdline) if cmdline else pinfo['name'] or ''
                    
                    processes.append({
                        "pid": pinfo['pid'],
                        "name": pinfo['name'] or 'unknown',
                        "user": pinfo['username'] or 'unknown',
                        "cpu": pinfo['cpu_percent'] or 0,
                        "memory": pinfo['memory_percent'] or 0,
                        "memoryRss": rss,
                        "memoryVms": vms,
                        "status": proc_status,
                        "started": datetime.fromtimestamp(pinfo['create_time']).isoformat() if pinfo.get('create_time') else None,
                        "command": command[:500] if command else '',  # Limit command length
                        "ppid": pinfo.get('ppid'),
                        "threads": pinfo.get('num_threads') or 0,
                        "nice": pinfo.get('nice'),
                        "fds": pinfo.get('num_fds') or 0
                    })
                except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                    continue
                except Exception:
                    continue
            
            # Sort processes
            reverse = sort_order == 'desc'
            if sort_by == 'cpu':
                processes.sort(key=lambda x: x['cpu'] or 0, reverse=reverse)
            elif sort_by == 'memory':
                processes.sort(key=lambda x: x['memory'] or 0, reverse=reverse)
            elif sort_by == 'memoryRss':
                processes.sort(key=lambda x: x['memoryRss'] or 0, reverse=reverse)
            elif sort_by == 'name':
                processes.sort(key=lambda x: (x['name'] or '').lower(), reverse=reverse)
            elif sort_by == 'pid':
                processes.sort(key=lambda x: x['pid'] or 0, reverse=reverse)
            elif sort_by == 'user':
                processes.sort(key=lambda x: (x['user'] or '').lower(), reverse=reverse)
            elif sort_by == 'threads':
                processes.sort(key=lambda x: x['threads'] or 0, reverse=reverse)
            elif sort_by == 'started':
                processes.sort(key=lambda x: x['started'] or '', reverse=reverse)
            else:
                processes.sort(key=lambda x: x['cpu'] or 0, reverse=True)
            
            # Apply limit if specified
            total = len(processes)
            if limit > 0:
                processes = processes[:limit]
            
            return {
                "processes": processes,
                "total": total,
                "filtered": len(processes)
            }
        except Exception as e:
            raise Exception(f"Failed to list processes: {str(e)}")
    
    def handle_process_search(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Search for specific processes by name or command"""
        try:
            query = params.get('query', '').lower()
            if not query:
                return {"processes": []}
            
            params['search'] = query
            params['limit'] = params.get('limit', 50)
            return self.handle_process_list(params)
        except Exception as e:
            raise Exception(f"Failed to search processes: {str(e)}")
    
    def handle_process_kill(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Kill a process"""
        try:
            import signal
            pid = params['pid']
            signal_name = params.get('signal', 'TERM')
            
            sig = getattr(signal, f'SIG{signal_name}', signal.SIGTERM)
            os.kill(pid, sig)
            
            return {"message": f"Process {pid} killed with {signal_name}"}
        except Exception as e:
            raise Exception(f"Failed to kill process: {str(e)}")
    
    def handle_network_connections(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List network connections"""
        try:
            connections = []
            for conn in psutil.net_connections(kind='inet'):
                try:
                    proc_name = ""
                    if conn.pid:
                        try:
                            proc = psutil.Process(conn.pid)
                            proc_name = proc.name()
                        except:
                            pass
                    
                    connections.append({
                        "protocol": "tcp" if conn.type == 1 else "udp",
                        "localAddress": f"{conn.laddr.ip}:{conn.laddr.port}" if conn.laddr else "",
                        "remoteAddress": f"{conn.raddr.ip}:{conn.raddr.port}" if conn.raddr else "",
                        "status": conn.status,
                        "pid": conn.pid,
                        "process": proc_name
                    })
                except:
                    continue
            
            return {"connections": connections}
        except Exception as e:
            raise Exception(f"Failed to list connections: {str(e)}")
    
    def handle_network_listening_ports(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List listening ports"""
        try:
            ports = []
            for conn in psutil.net_connections(kind='inet'):
                if conn.status == 'LISTEN':
                    try:
                        proc_name = ""
                        if conn.pid:
                            try:
                                proc = psutil.Process(conn.pid)
                                proc_name = proc.name()
                            except:
                                pass
                        
                        laddr = conn.laddr
                        if laddr and hasattr(laddr, 'port') and hasattr(laddr, 'ip'):
                            ports.append({
                                "port": laddr.port,
                                "protocol": "tcp" if conn.type == 1 else "udp",
                                "address": laddr.ip,
                                "pid": conn.pid,
                                "process": proc_name
                            })
                    except:
                        continue
            
            return {"ports": ports}
        except Exception as e:
            raise Exception(f"Failed to list listening ports: {str(e)}")
    
    def handle_network_list_ports(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Alias for list listening ports"""
        return self.handle_network_listening_ports(params)
    
    def handle_network_list_connections(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Alias for list connections"""
        return self.handle_network_connections(params)
    
    def handle_logs_read(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Read logs with filtering"""
        import subprocess
        import re
        
        try:
            source = params.get('source', 'syslog')
            level = params.get('level', None)
            search_term = params.get('search', None)
            limit = params.get('limit', 100)
            since = params.get('since', None)
            
            log_paths = {
                'syslog': '/var/log/syslog',
                'auth': '/var/log/auth.log',
                'nginx-error': '/var/log/nginx/error.log',
                'nginx-access': '/var/log/nginx/access.log',
                'apache-error': '/var/log/apache2/error.log',
                'mysql-error': '/var/log/mysql/error.log',
            }
            
            if source not in log_paths:
                raise Exception(f"Invalid log source: {source}. Allowed sources: {', '.join(log_paths.keys())}")
            
            log_path = log_paths[source]
            
            if not os.path.exists(log_path):
                return {"lines": [], "message": f"Log file not found: {log_path}"}
            
            cmd = ['tail', '-n', str(limit), log_path]
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
            
            if result.returncode != 0:
                raise Exception(f"Failed to read log: {result.stderr}")
            
            lines = result.stdout.strip().split('\n')
            
            filtered_lines = []
            for line in lines:
                if not line.strip():
                    continue
                
                if level:
                    if level.upper() not in line.upper():
                        continue
                
                if search_term:
                    if search_term.lower() not in line.lower():
                        continue
                
                timestamp_match = re.match(r'^(\w{3}\s+\d+\s+\d+:\d+:\d+)', line)
                timestamp = timestamp_match.group(1) if timestamp_match else None
                
                level_found = None
                for lvl in ['ERROR', 'WARN', 'INFO', 'DEBUG']:
                    if lvl in line.upper():
                        level_found = lvl
                        break
                
                filtered_lines.append({
                    "timestamp": timestamp,
                    "level": level_found or "INFO",
                    "text": line
                })
            
            return {"lines": filtered_lines}
            
        except Exception as e:
            raise Exception(f"Failed to read logs: {str(e)}")
    
    def handle_file_read(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Read file content"""
        try:
            file_path = params.get('path')
            lines_limit = params.get('lines', None)
            
            if not file_path:
                raise Exception("File path is required")
            
            whitelist_dirs = ['/var/log', '/etc/nginx', '/etc/apache2', '/home']
            
            allowed = False
            for allowed_dir in whitelist_dirs:
                if file_path.startswith(allowed_dir):
                    allowed = True
                    break
            
            if not allowed:
                raise Exception(f"Access denied: {file_path}")
            
            if not os.path.exists(file_path):
                raise Exception(f"File not found: {file_path}")
            
            if not os.path.isfile(file_path):
                raise Exception(f"Not a file: {file_path}")
            
            with open(file_path, 'r') as f:
                if lines_limit:
                    lines = [f.readline() for _ in range(lines_limit)]
                    content = ''.join(lines)
                else:
                    content = f.read()
            
            return {"content": content, "path": file_path}
            
        except Exception as e:
            raise Exception(f"Failed to read file: {str(e)}")
    
    def handle_file_write(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Write file content"""
        try:
            file_path = params.get('path')
            content = params.get('content')
            
            if not file_path or content is None:
                raise Exception("File path and content are required")
            
            whitelist_dirs = ['/etc/nginx', '/etc/apache2', '/home']
            
            allowed = False
            for allowed_dir in whitelist_dirs:
                if file_path.startswith(allowed_dir):
                    allowed = True
                    break
            
            if not allowed:
                raise Exception(f"Write access denied: {file_path}")
            
            dir_path = os.path.dirname(file_path)
            if not os.path.exists(dir_path):
                os.makedirs(dir_path)
            
            with open(file_path, 'w') as f:
                f.write(content)
            
            return {"success": True, "path": file_path, "size": len(content)}
            
        except Exception as e:
            raise Exception(f"Failed to write file: {str(e)}")
    
    def handle_file_stat(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get file metadata"""
        try:
            file_path = params.get('path')
            
            if not file_path:
                raise Exception("File path is required")
            
            if not os.path.exists(file_path):
                raise Exception(f"File not found: {file_path}")
            
            stat = os.stat(file_path)
            
            return {
                "path": file_path,
                "size": stat.st_size,
                "modified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                "created": datetime.fromtimestamp(stat.st_ctime).isoformat(),
                "permissions": oct(stat.st_mode)[-3:],
                "is_file": os.path.isfile(file_path),
                "is_dir": os.path.isdir(file_path)
            }
            
        except Exception as e:
            raise Exception(f"Failed to get file stat: {str(e)}")
    
    def handle_file_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """List directory contents"""
        try:
            dir_path = params.get('path', '/home')
            show_hidden = params.get('showHidden', False)
            
            whitelist_dirs = ['/var/log', '/etc/nginx', '/etc/apache2', '/home', '/opt', '/usr/local']
            
            try:
                real_path = os.path.realpath(dir_path)
            except (OSError, ValueError):
                raise Exception(f"Invalid path: {dir_path}")
            
            allowed = any(
                real_path == os.path.realpath(allowed_dir) or 
                real_path.startswith(os.path.realpath(allowed_dir) + os.sep)
                for allowed_dir in whitelist_dirs
            )
            
            if not allowed:
                raise Exception(f"Access denied: {dir_path}")
            
            if not os.path.exists(real_path):
                raise Exception(f"Directory not found: {dir_path}")
            
            if not os.path.isdir(real_path):
                raise Exception(f"Not a directory: {dir_path}")
            
            entries = []
            try:
                for entry_name in os.listdir(real_path):
                    if not show_hidden and entry_name.startswith('.'):
                        continue
                    
                    entry_path = os.path.join(real_path, entry_name)
                    
                    try:
                        stat = os.stat(entry_path)
                        is_file = os.path.isfile(entry_path)
                        is_dir = os.path.isdir(entry_path)
                        
                        entries.append({
                            "name": entry_name,
                            "path": entry_path,
                            "size": stat.st_size if is_file else 0,
                            "modified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                            "permissions": oct(stat.st_mode)[-3:],
                            "isFile": is_file,
                            "isDir": is_dir,
                            "isSymlink": os.path.islink(entry_path)
                        })
                    except PermissionError:
                        entries.append({
                            "name": entry_name,
                            "path": entry_path,
                            "error": "Permission denied"
                        })
                    except Exception:
                        continue
                
                entries.sort(key=lambda x: (not x.get('isDir', False), x.get('name', '').lower()))
                
            except PermissionError:
                raise Exception(f"Permission denied: {real_path}")
            
            parent_dir = os.path.dirname(real_path) if real_path != '/' else None
            
            return {
                "path": real_path,
                "entries": entries,
                "parentDir": parent_dir,
                "count": len(entries)
            }
            
        except Exception as e:
            raise Exception(f"Failed to list directory: {str(e)}")
    
    def handle_backup_status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Check backup status"""
        import subprocess
        import glob
        
        try:
            backups = []
            
            backup_paths = [
                '/var/backups',
                '/backup',
                '/home/*/backups',
            ]
            
            for pattern in backup_paths:
                for path in glob.glob(pattern):
                    if os.path.isdir(path):
                        try:
                            files = os.listdir(path)
                            if files:
                                latest_file = max([os.path.join(path, f) for f in files], key=os.path.getmtime)
                                stat = os.stat(latest_file)
                                
                                backups.append({
                                    "name": os.path.basename(path),
                                    "location": path,
                                    "lastBackup": datetime.fromtimestamp(stat.st_mtime).isoformat(),
                                    "size": sum(os.path.getsize(os.path.join(path, f)) for f in files if os.path.isfile(os.path.join(path, f))),
                                    "status": "success",
                                    "filesCount": len(files)
                                })
                        except:
                            continue
            
            try:
                result = subprocess.run(['which', 'restic'], capture_output=True, timeout=5)
                if result.returncode == 0:
                    restic_result = subprocess.run(['restic', 'snapshots', '--json'], capture_output=True, text=True, timeout=10)
                    if restic_result.returncode == 0:
                        snapshots = json.loads(restic_result.stdout)
                        if snapshots:
                            latest = snapshots[-1]
                            backups.append({
                                "name": "Restic Backup",
                                "location": "restic repository",
                                "lastBackup": latest.get('time'),
                                "size": 0,
                                "status": "success",
                                "filesCount": len(snapshots)
                            })
            except:
                pass
            
            return {"backups": backups}
            
        except Exception as e:
            raise Exception(f"Failed to check backup status: {str(e)}")
    
    def handle_agent_get_version(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get current agent version"""
        return {
            "version": AGENT_VERSION,
            "file": __file__,
            "python": sys.version
        }
    
    def handle_agent_status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get agent status including update info"""
        try:
            import glob
            
            backup_dir = os.path.dirname(__file__)
            backup_base = os.path.basename(__file__)
            backup_pattern = os.path.join(backup_dir, f".{backup_base}.backup_*")
            backups = sorted(glob.glob(backup_pattern), reverse=True)
            
            log_path = "/var/log/monitoring-agent-updates.log"
            if not os.path.exists(log_path):
                log_path = "/tmp/monitoring-agent-updates.log"
            
            last_update_log = ""
            if os.path.exists(log_path):
                with open(log_path, 'r') as f:
                    lines = f.readlines()
                    if lines:
                        last_update_log = lines[-1].strip()
            
            config = load_config()
            
            return {
                "version": AGENT_VERSION,
                "file": __file__,
                "pid": os.getpid(),
                "uptime": time.time() - psutil.Process(os.getpid()).create_time(),
                "backups": len(backups),
                "backupFiles": backups[:5],
                "lastUpdateLog": last_update_log,
                "python": sys.version,
                "platform": sys.platform,
                "auto_update_enabled": config.get("auto_update", False)
            }
        except Exception as e:
            return {
                "version": AGENT_VERSION,
                "error": str(e)
            }
    
    def handle_agent_check_update(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Check for available updates"""
        try:
            config = load_config()
            update_available, new_version, checksum = check_for_updates(config)
            
            return {
                "updateAvailable": update_available,
                "currentVersion": AGENT_VERSION,
                "newVersion": new_version,
                "checksum": checksum
            }
        except Exception as e:
            raise Exception(f"Failed to check for updates: {str(e)}")
    
    def handle_agent_force_update(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Force update the agent"""
        try:
            config = load_config()
            update_available, new_version, checksum = check_for_updates(config)
            
            if not update_available or not new_version:
                return {
                    "data": {
                        "success": False,
                        "message": "No update available",
                        "currentVersion": AGENT_VERSION
                    }
                }
            
            # Get command context for WebSocket response (passed via params by main handler)
            command_id = params.get('_command_id')
            
            def delayed_update():
                time.sleep(1)
                # Pass command_id and ws_client to auto_update for proper WebSocket notification
                auto_update(config, new_version, checksum, 
                           ws_client=self.ws_client, 
                           command_id=command_id)
            
            thread = threading.Thread(target=delayed_update, daemon=True)
            thread.start()
            
            return {
                "data": {
                    "success": True,
                    "status": "downloading",
                    "message": f"Update to v{new_version} initiated",
                    "currentVersion": AGENT_VERSION,
                    "newVersion": new_version
                }
            }
        except Exception as e:
            raise Exception(f"Failed to initiate update: {str(e)}")
    
    def handle_agent_get_update_status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Get full update status information"""
        try:
            config = load_config()
            
            return {
                "current_version": AGENT_VERSION,
                "auto_update_enabled": config.get("auto_update", False)
            }
        except Exception as e:
            return {
                "current_version": AGENT_VERSION,
                "error": str(e)
            }
    
    def handle_shell_execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Execute shell command"""
        import subprocess
        
        cmd_timeout = params.get('timeout', 30)
        try:
            command = params.get('command')
            
            if not command:
                raise Exception("Command is required")
            
            safe_commands = ['ls', 'pwd', 'whoami', 'date', 'uptime', 'df', 'free', 'top', 'ps', 'netstat', 'ss', 'cat', 'grep', 'tail', 'head']
            
            first_word = command.split()[0] if command.split() else ""
            if first_word not in safe_commands:
                raise Exception(f"Command not allowed: {first_word}")
            
            result = subprocess.run(
                command,
                shell=True,
                capture_output=True,
                text=True,
                timeout=cmd_timeout
            )
            
            return {
                "stdout": result.stdout,
                "stderr": result.stderr,
                "exitCode": result.returncode,
                "success": result.returncode == 0
            }
            
        except subprocess.TimeoutExpired:
            raise Exception(f"Command timed out after {cmd_timeout} seconds")
        except Exception as e:
            raise Exception(f"Failed to execute command: {str(e)}")
    
    def handle_terminal_start(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Start PTY terminal session"""
        import pty
        import select
        
        session_id = params.get('sessionId', f"term-{time.time()}")
        cols = params.get('cols', 80)
        rows = params.get('rows', 24)
        
        try:
            master, slave = pty.openpty()
            
            shell = os.environ.get('SHELL', '/bin/bash')
            pid = os.fork()
            
            if pid == 0:
                os.setsid()
                os.dup2(slave, 0)
                os.dup2(slave, 1)
                os.dup2(slave, 2)
                os.close(master)
                os.close(slave)
                
                os.execv(shell, [shell])
            
            os.close(slave)
            
            self.terminal_sessions[session_id] = {
                'master': master,
                'pid': pid,
                'running': True
            }
            
            def read_output():
                while self.terminal_sessions.get(session_id, {}).get('running', False):
                    try:
                        r, _, _ = select.select([master], [], [], 0.1)
                        if r:
                            data = os.read(master, 1024)
                            if data and self.ws_client:
                                self.ws_client.send(json.dumps({
                                    'type': 'terminal_output',
                                    'sessionId': session_id,
                                    'data': data.decode('utf-8', errors='replace')
                                }))
                    except (OSError, ValueError):
                        break
            
            thread = threading.Thread(target=read_output, daemon=True)
            thread.start()
            
            return {"message": f"Terminal session {session_id} started", "sessionId": session_id}
            
        except Exception as e:
            raise Exception(f"Failed to start terminal: {str(e)}")
    
    def handle_terminal_input(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Send input to PTY terminal"""
        session_id = params.get('sessionId')
        data = params.get('data', '')
        
        if not session_id or session_id not in self.terminal_sessions:
            raise Exception(f"Terminal session not found: {session_id}")
        
        try:
            master = self.terminal_sessions[session_id]['master']
            os.write(master, data.encode('utf-8'))
            return {"message": "Input sent"}
            
        except Exception as e:
            raise Exception(f"Failed to send input: {str(e)}")
    
    def handle_terminal_resize(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Resize PTY terminal"""
        import struct
        import fcntl
        import termios
        
        session_id = params.get('sessionId')
        cols = params.get('cols', 80)
        rows = params.get('rows', 24)
        
        if not session_id or session_id not in self.terminal_sessions:
            raise Exception(f"Terminal session not found: {session_id}")
        
        try:
            master = self.terminal_sessions[session_id]['master']
            size = struct.pack("HHHH", rows, cols, 0, 0)
            fcntl.ioctl(master, termios.TIOCSWINSZ, size)
            return {"message": "Terminal resized"}
            
        except Exception as e:
            raise Exception(f"Failed to resize terminal: {str(e)}")
    
    def handle_terminal_stop(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Stop PTY terminal session"""
        import signal
        
        session_id = params.get('sessionId')
        
        if not session_id or session_id not in self.terminal_sessions:
            return {"message": "Session not found or already stopped"}
        
        try:
            session = self.terminal_sessions[session_id]
            session['running'] = False
            
            try:
                os.kill(session['pid'], signal.SIGTERM)
                time.sleep(0.1)
                os.kill(session['pid'], signal.SIGKILL)
            except:
                pass
            
            try:
                os.close(session['master'])
            except:
                pass
            
            del self.terminal_sessions[session_id]
            
            return {"message": f"Terminal session {session_id} stopped"}
            
        except Exception as e:
            raise Exception(f"Failed to stop terminal: {str(e)}")


class SystemMetadata(TypedDict, total=False):
    """Type definition for system metadata"""
    hostname: str
    osInfo: str
    architecture: str
    agentVersion: str
    cpuCores: int
    ramTotal: int
    diskTotal: int
    internalIp: str
    externalIp: str


def get_system_metadata() -> SystemMetadata:
    """
    Collect comprehensive system metadata for agent registration
    
    Returns:
        SystemMetadata: System metadata including hostname, IPs, OS info, hardware specs
    """
    import platform
    import socket
    
    metadata: SystemMetadata = {
        "hostname": platform.node() or socket.gethostname(),
        "osInfo": f"{platform.system()} {platform.release()}",
        "architecture": platform.machine(),
        "agentVersion": AGENT_VERSION,
    }
    
    try:
        cpu_info = psutil.cpu_count(logical=False) or psutil.cpu_count(logical=True)
        metadata["cpuCores"] = cpu_info if cpu_info else 1
    except:
        metadata["cpuCores"] = 1
    
    try:
        mem_info = psutil.virtual_memory()
        metadata["ramTotal"] = mem_info.total
    except:
        metadata["ramTotal"] = 0
    
    try:
        disk_info = psutil.disk_usage('/')
        metadata["diskTotal"] = disk_info.total
    except:
        metadata["diskTotal"] = 0
    
    try:
        internal_ip = socket.gethostbyname(socket.gethostname())
        if internal_ip and internal_ip != "127.0.0.1":
            metadata["internalIp"] = internal_ip
    except:
        pass
    
    try:
        response = requests.get('https://api.ipify.org?format=json', timeout=5, verify=False)
        if response.status_code == 200:
            metadata["externalIp"] = response.json().get('ip')
    except:
        pass
    
    return metadata


def register_agent(hub_url: str, api_key: str, max_retries: int = 5) -> Optional[Dict[str, Any]]:
    """
    Register agent with the hub and send system metadata
    
    Args:
        hub_url: Base URL of the productivity hub
        api_key: API key for authentication
        max_retries: Maximum number of registration attempts
        
    Returns:
        dict: Registration response with config
    """
    retry_delays = [2, 5, 10, 30, 60]  # seconds
    
    for attempt in range(max_retries):
        try:
            metadata = get_system_metadata()
            
            register_url = f"{hub_url}/api/agent/register"
            headers = {
                "X-API-Key": api_key,
                "Content-Type": "application/json"
            }
            
            if attempt == 0:
                print(f"[REGISTER] Registering agent with hub: {hub_url}")
                print(f"[REGISTER] Hostname: {metadata.get('hostname')}")
                print(f"[REGISTER] OS: {metadata.get('osInfo')}")
                print(f"[REGISTER] CPU Cores: {metadata.get('cpuCores')}")
                
                ram_total = metadata.get('ramTotal', 0)
                disk_total = metadata.get('diskTotal', 0)
                
                ram_gb = 0.0
                disk_gb = 0.0
                
                if ram_total and isinstance(ram_total, int):
                    ram_gb = ram_total / (1024**3)
                
                if disk_total and isinstance(disk_total, int):
                    disk_gb = disk_total / (1024**3)
                
                print(f"[REGISTER] RAM: {ram_gb:.1f} GB")
                print(f"[REGISTER] Disk: {disk_gb:.1f} GB")
                
                if metadata.get('internalIp'):
                    print(f"[REGISTER] Internal IP: {metadata.get('internalIp')}")
                else:
                    print(f"[REGISTER] Internal IP: Not detected")
                    
                if metadata.get('externalIp'):
                    print(f"[REGISTER] External IP: {metadata.get('externalIp')}")
                else:
                    print(f"[REGISTER] External IP: Not detected")
            else:
                print(f"[REGISTER] Retry attempt {attempt + 1}/{max_retries}")
            
            response = requests.post(
                register_url,
                json=metadata,
                headers=headers,
                timeout=15,
                verify=False
            )
            
            if response.status_code == 200:
                data = response.json()
                print(f"[REGISTER] ✓ Registration successful")
                if data.get('serverId'):
                    print(f"[REGISTER] Server ID: {data['serverId']}")
                return data
            elif response.status_code == 401:
                print(f"[REGISTER] ✗ Authentication failed - Invalid API key")
                print(f"[REGISTER] Please check your API_KEY configuration")
                return None
            else:
                print(f"[REGISTER] ✗ Registration failed: HTTP {response.status_code}")
                print(f"[REGISTER] Response: {response.text[:200]}")
                
                if attempt < max_retries - 1:
                    delay = retry_delays[attempt]
                    print(f"[REGISTER] Retrying in {delay} seconds...")
                    time.sleep(delay)
                    continue
                else:
                    print(f"[REGISTER] ✗ Failed after {max_retries} attempts")
                    return None
                    
        except requests.exceptions.Timeout:
            print(f"[REGISTER] ✗ Timeout during registration (attempt {attempt + 1}/{max_retries})")
            if attempt < max_retries - 1:
                delay = retry_delays[attempt]
                print(f"[REGISTER] Retrying in {delay} seconds...")
                time.sleep(delay)
            else:
                return None
        except requests.exceptions.ConnectionError as e:
            print(f"[REGISTER] ✗ Connection error: {e}")
            print(f"[REGISTER] Cannot reach hub at {hub_url}")
            if attempt < max_retries - 1:
                delay = retry_delays[attempt]
                print(f"[REGISTER] Retrying in {delay} seconds...")
                time.sleep(delay)
            else:
                return None
        except requests.exceptions.RequestException as e:
            print(f"[REGISTER] ✗ Network error during registration: {e}")
            if attempt < max_retries - 1:
                delay = retry_delays[attempt]
                print(f"[REGISTER] Retrying in {delay} seconds...")
                time.sleep(delay)
            else:
                return None
        except Exception as e:
            print(f"[REGISTER] ✗ Unexpected error during registration: {e}")
            import traceback
            traceback.print_exc()
            return None
    
    return None


def load_config() -> Dict[str, Any]:
    """
    Load configuration from file or environment variables
    
    Priority:
    1. /etc/monitoring-agent/config.json (if exists)
    2. Environment variables (fallback)
    
    Returns:
        dict: Configuration dictionary with server_url, api_key, interval, enabled_metrics
    """
    config_file_path = "/etc/monitoring-agent/config.json"
    
    if os.path.exists(config_file_path):
        try:
            with open(config_file_path, 'r') as f:
                config = json.load(f)
            
            print(f"[CONFIG] Loaded configuration from file: {config_file_path}")
            
            if not config.get("api_key"):
                print("ERROR: Missing 'api_key' in config file")
                sys.exit(1)
            
            hub_url = config.get("hub_url")
            server_url = config.get("server_url")
            
            # Derive server_url from hub_url if not explicitly provided
            if hub_url and not server_url:
                server_url = f"{hub_url}/api/metrics"
                print(f"[CONFIG] Using hub_url: {hub_url}")
                print(f"[CONFIG] Derived server_url: {server_url}")
            elif server_url and not hub_url:
                hub_url = server_url.replace('/api/metrics', '')
                print(f"[CONFIG] Using server_url: {server_url}")
                print(f"[CONFIG] Derived hub_url: {hub_url}")
            elif hub_url and server_url:
                print(f"[CONFIG] Using hub_url: {hub_url}")
                print(f"[CONFIG] Using server_url: {server_url}")
            else:
                print("ERROR: Missing 'hub_url' or 'server_url' in config file")
                sys.exit(1)
            
            # Support both 'interval' and 'metrics_interval' for compatibility
            interval = config.get("interval") or config.get("metrics_interval", 60)
            
            return {
                "hub_url": hub_url,
                "server_url": server_url,
                "api_key": config["api_key"],
                "interval": interval,
                "auto_update": config.get("auto_update", False),
                "enabled_metrics": config.get("enabled_metrics", ["cpu", "ram", "disk", "network", "system", "docker"]),
                "monitor_processes": config.get("monitor_processes", []),
                "collect_all_processes": config.get("collect_all_processes", True),
                "process_collection_limit": config.get("process_collection_limit", 100)
            }
            
        except json.JSONDecodeError as e:
            print(f"ERROR: Failed to parse config file {config_file_path}: {e}")
            sys.exit(1)
        except Exception as e:
            print(f"ERROR: Failed to read config file {config_file_path}: {e}")
            sys.exit(1)
    
    print("[CONFIG] Config file not found, loading from environment variables")
    
    hub_url = os.environ.get("HUB_URL")
    server_url = os.environ.get("SERVER_URL") or os.environ.get("API_ENDPOINT")
    api_key = os.environ.get("API_KEY")
    interval = int(os.environ.get("COLLECTION_INTERVAL", "60"))
    update_check_interval = int(os.environ.get("UPDATE_CHECK_INTERVAL", "6"))  # hours
    
    if hub_url:
        server_url = f"{hub_url}/api/metrics"
        print(f"[CONFIG] Using HUB_URL: {hub_url}")
    elif not server_url:
        print("ERROR: Missing HUB_URL or SERVER_URL environment variable")
        print("Please set one of the following:")
        print("  export HUB_URL=https://your-hub.example.com")
        print("  export SERVER_URL=https://your-hub.example.com/api/metrics")
        sys.exit(1)
    
    if not api_key:
        print("ERROR: Missing API_KEY environment variable")
        print("Please set: export API_KEY=your-api-key-here")
        sys.exit(1)
    
    print("[CONFIG] Loaded configuration from environment variables")
    
    return {
        "hub_url": hub_url or server_url.replace('/api/metrics', ''),
        "server_url": server_url,
        "api_key": api_key,
        "interval": interval,
        "update_check_interval": update_check_interval,
        "enabled_metrics": ["cpu", "ram", "disk", "network", "system", "docker"],
        "monitor_processes": [],
        "collect_all_processes": True,
        "process_collection_limit": 100
    }


def compare_versions(version1: str, version2: str) -> int:
    """
    Compare two semver version strings
    
    Args:
        version1: First version string (e.g., "1.0.0")
        version2: Second version string (e.g., "1.1.0")
        
    Returns:
        int: -1 if version1 < version2, 0 if equal, 1 if version1 > version2
    """
    try:
        v1_parts = [int(x) for x in version1.lstrip('v').split('.')]
        v2_parts = [int(x) for x in version2.lstrip('v').split('.')]
        
        for i in range(max(len(v1_parts), len(v2_parts))):
            v1_part = v1_parts[i] if i < len(v1_parts) else 0
            v2_part = v2_parts[i] if i < len(v2_parts) else 0
            
            if v1_part < v2_part:
                return -1
            elif v1_part > v2_part:
                return 1
        
        return 0
    except (ValueError, AttributeError) as e:
        print(f"[UPDATE] Error comparing versions: {e}")
        return 0


def validate_python_syntax(file_path: str) -> Tuple[bool, Optional[str]]:
    """
    Validate Python syntax of a file
    
    Args:
        file_path: Path to the Python file
        
    Returns:
        tuple: (bool, str) - (True if valid, error_message if invalid)
    """
    try:
        import ast
        with open(file_path, 'r', encoding='utf-8') as f:
            source = f.read()
        ast.parse(source)
        print(f"[UPDATE] Syntax validation passed for {file_path}")
        return True, None
    except SyntaxError as e:
        error_msg = f"Syntax error at line {e.lineno}: {e.msg}"
        print(f"[UPDATE] Syntax validation failed: {error_msg}")
        return False, error_msg
    except Exception as e:
        error_msg = f"Failed to validate syntax: {str(e)}"
        print(f"[UPDATE] {error_msg}")
        return False, error_msg


def calculate_checksum(file_path: str) -> Optional[str]:
    """
    Calculate SHA256 checksum of a file
    
    Args:
        file_path: Path to the file
        
    Returns:
        str: SHA256 hexdigest or None if failed
    """
    try:
        import hashlib
        sha256_hash = hashlib.sha256()
        with open(file_path, "rb") as f:
            for byte_block in iter(lambda: f.read(4096), b""):
                sha256_hash.update(byte_block)
        return sha256_hash.hexdigest()
    except Exception as e:
        print(f"[UPDATE] Failed to calculate checksum: {e}")
        return None


def verify_checksum(file_path: str, expected_checksum: str) -> bool:
    """
    Verify checksum of a file matches expected value
    
    Args:
        file_path: Path to the file
        expected_checksum: Expected SHA256 checksum
        
    Returns:
        bool: True if checksum matches
    """
    actual_checksum = calculate_checksum(file_path)
    if actual_checksum is None:
        return False
    
    matches = actual_checksum.lower() == expected_checksum.lower()
    if matches:
        print(f"[UPDATE] Checksum verified: {actual_checksum[:16]}...")
    else:
        print(f"[UPDATE] Checksum mismatch! Expected: {expected_checksum[:16]}..., Got: {actual_checksum[:16]}...")
    return matches


def manage_backups(current_file: str, max_backups: int = 3) -> Optional[str]:
    """
    Create a backup and manage backup rotation
    
    Args:
        current_file: Path to the current agent file
        max_backups: Maximum number of backups to keep
        
    Returns:
        str: Path to the created backup or None if failed
    """
    try:
        backup_dir = os.path.dirname(current_file)
        backup_base = os.path.basename(current_file)
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        backup_file = os.path.join(backup_dir, f".{backup_base}.backup_{timestamp}")
        
        shutil.copy2(current_file, backup_file)
        print(f"[UPDATE] Created backup at {backup_file}")
        
        backup_pattern = os.path.join(backup_dir, f".{backup_base}.backup_*")
        import glob
        backups = sorted(glob.glob(backup_pattern), reverse=True)
        
        for old_backup in backups[max_backups:]:
            try:
                os.remove(old_backup)
                print(f"[UPDATE] Removed old backup: {old_backup}")
            except Exception as e:
                print(f"[UPDATE] Failed to remove old backup {old_backup}: {e}")
        
        return backup_file
    except Exception as e:
        print(f"[UPDATE] Failed to create backup: {e}")
        return None


def rollback_update(backup_file: str, current_file: str) -> bool:
    """
    Rollback to a previous version from backup
    
    Args:
        backup_file: Path to the backup file
        current_file: Path to the current agent file
        
    Returns:
        bool: True if rollback successful
    """
    try:
        if not os.path.exists(backup_file):
            print(f"[UPDATE] Backup file not found: {backup_file}")
            return False
        
        os.replace(backup_file, current_file)
        log_update(f"Rolled back to backup: {backup_file}")
        print(f"[UPDATE] Successfully rolled back from {backup_file}")
        return True
    except Exception as e:
        log_update(f"Rollback failed: {e}")
        print(f"[UPDATE] Rollback failed: {e}")
        return False


def check_for_updates(config: Dict[str, Any], ws_client: Optional[Any] = None) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Check if a new version is available on the server
    
    Args:
        config: Configuration dictionary with server_url and api_key
        ws_client: Optional WebSocket client (unused, kept for compatibility)
        
    Returns:
        tuple: (bool, str, str) - (True if update available, new_version, checksum)
    """
    try:
        base_url = config['server_url'].replace('/api/metrics', '')
        version_url = f"{base_url}/api/agent/version"
        
        headers = {
            "X-API-Key": config["api_key"]
        }
        
        response = requests.get(
            version_url,
            headers=headers,
            timeout=10,
            verify=False
        )
        
        if response.status_code == 200:
            try:
                data = response.json()
                server_version = data.get('version', '')
                checksum = data.get('checksum', '')
                
                if not server_version:
                    print("[UPDATE] No version found in server response")
                    return False, None, None
                
                print(f"[UPDATE] Local version: {AGENT_VERSION}, Server version: {server_version}")
                
                if compare_versions(AGENT_VERSION, server_version) < 0:
                    print(f"[UPDATE] New version available: {server_version}")
                    return True, server_version, checksum
                else:
                    print("[UPDATE] Already running the latest version")
                    return False, None, None
                    
            except (json.JSONDecodeError, KeyError) as e:
                print(f"[UPDATE] Error parsing version response: {e}")
                return False, None, None
        else:
            print(f"[UPDATE] Failed to check version, status code: {response.status_code}")
            return False, None, None
            
    except requests.exceptions.Timeout:
        print("[UPDATE] Timeout while checking for updates")
        return False, None, None
    except requests.exceptions.RequestException as e:
        print(f"[UPDATE] Network error while checking for updates: {e}")
        return False, None, None
    except Exception as e:
        print(f"[UPDATE] Unexpected error while checking for updates: {e}")
        return False, None, None


def log_update(message: str) -> None:
    """
    Log update messages to update log file
    
    Args:
        message: Message to log
    """
    log_file_path = "/var/log/monitoring-agent-updates.log"
    fallback_path = "/tmp/monitoring-agent-updates.log"
    
    timestamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    log_message = f"[{timestamp}] {message}\n"
    
    try:
        with open(log_file_path, 'a') as f:
            f.write(log_message)
        print(f"[UPDATE] Logged: {message}")
    except (OSError, IOError, PermissionError):
        try:
            with open(fallback_path, 'a') as f:
                f.write(log_message)
            print(f"[UPDATE] Logged to fallback: {message}")
        except Exception as e:
            print(f"[UPDATE] Failed to log update: {e}")


def auto_update(config: Dict[str, Any], new_version: str, expected_checksum: Optional[str] = None, 
                ws_client: Optional[Any] = None, command_id: Optional[str] = None) -> bool:
    """
    Download and install new agent version with validation
    
    Args:
        config: Configuration dictionary with server_url and api_key
        new_version: New version string
        expected_checksum: Optional SHA256 checksum for verification
        ws_client: Optional WebSocket client for sending update status
        command_id: Optional command ID for WebSocket response
        
    Returns:
        bool: True if update was successful
    """
    backup_file = None
    temp_file = "/tmp/monitoring_agent_new.py"
    
    try:
        base_url = config['server_url'].replace('/api/metrics', '')
        download_url = f"{base_url}/api/agent/download"
        
        headers = {
            "X-API-Key": config["api_key"]
        }
        
        print(f"[UPDATE] Downloading new agent from {download_url}")
        log_update(f"Starting update to v{new_version}")
        
        response = requests.get(
            download_url,
            headers=headers,
            timeout=60,
            stream=True,
            verify=False
        )
        
        if response.status_code != 200:
            error_msg = f"Download failed: HTTP {response.status_code}"
            log_update(f"Failed to download update: HTTP {response.status_code}")
            print(f"[UPDATE] Download failed, status code: {response.status_code}")
            send_update_result(config, False, new_version, error_msg)
            send_ws_update_failure(ws_client, command_id, new_version, error_msg)
            return False
        
        content_type = response.headers.get('Content-Type', '')
        if 'python' not in content_type and 'octet-stream' not in content_type and 'text' not in content_type:
            error_msg = f"Invalid Content-Type: {content_type}"
            log_update(f"Invalid Content-Type: {content_type}")
            print(f"[UPDATE] Invalid Content-Type: {content_type}")
            send_update_result(config, False, new_version, error_msg)
            send_ws_update_failure(ws_client, command_id, new_version, error_msg)
            return False
        
        total_size = 0
        with open(temp_file, 'wb') as f:
            for chunk in response.iter_content(chunk_size=8192):
                if chunk:
                    f.write(chunk)
                    total_size += len(chunk)
        
        if not os.path.exists(temp_file) or os.path.getsize(temp_file) == 0:
            error_msg = "Failed to save downloaded file or file is empty"
            log_update("Failed to save downloaded file or file is empty")
            print("[UPDATE] Failed to save downloaded file")
            send_update_result(config, False, new_version, error_msg)
            send_ws_update_failure(ws_client, command_id, new_version, error_msg)
            return False
        
        print(f"[UPDATE] Downloaded {total_size} bytes to {temp_file}")
        
        if expected_checksum:
            if not verify_checksum(temp_file, expected_checksum):
                error_msg = "Checksum verification failed"
                log_update(f"Checksum verification failed for v{new_version}")
                print("[UPDATE] Checksum verification failed - aborting update")
                os.remove(temp_file)
                send_update_result(config, False, new_version, error_msg)
                send_ws_update_failure(ws_client, command_id, new_version, error_msg)
                return False
            print("[UPDATE] Checksum verification passed")
        else:
            print("[UPDATE] No checksum provided, skipping verification")
        
        syntax_valid, syntax_error = validate_python_syntax(temp_file)
        if not syntax_valid:
            error_msg = f"Syntax validation failed: {syntax_error}"
            log_update(f"Syntax validation failed: {syntax_error}")
            print(f"[UPDATE] Syntax validation failed - aborting update: {syntax_error}")
            os.remove(temp_file)
            send_update_result(config, False, new_version, error_msg)
            send_ws_update_failure(ws_client, command_id, new_version, error_msg)
            return False
        print("[UPDATE] Syntax validation passed")
        
        backup_file = manage_backups(__file__, max_backups=5)
        if not backup_file:
            log_update("Warning: Failed to create backup, proceeding anyway")
            print("[UPDATE] Warning: Failed to create backup")
        
        try:
            os.replace(temp_file, __file__)
            print(f"[UPDATE] Successfully replaced {__file__}")
        except Exception as e:
            error_msg = f"Failed to replace agent file: {e}"
            log_update(f"Failed to replace agent file: {e}")
            print(f"[UPDATE] Failed to replace agent file: {e}")
            if backup_file and os.path.exists(backup_file):
                rollback_update(backup_file, __file__)
            send_update_result(config, False, new_version, error_msg)
            send_ws_update_failure(ws_client, command_id, new_version, error_msg)
            return False
        
        log_update(f"Successfully updated from v{AGENT_VERSION} to v{new_version}")
        print(f"[UPDATE] Successfully updated from v{AGENT_VERSION} to v{new_version}")
        
        # Send HTTP update result for backwards compatibility
        send_update_result(config, True, new_version)
        
        # Send WebSocket command result BEFORE restart (critical for frontend state)
        if ws_client and command_id and hasattr(ws_client, 'send_message') and ws_client.is_connected():
            try:
                print(f"[UPDATE] Sending WebSocket update completion for command {command_id[:8]}...")
                ws_client.send_message({
                    "type": "command_result",
                    "commandId": command_id,
                    "action": "agent.force_update",
                    "success": True,
                    "data": {
                        "status": "complete",
                        "previousVersion": AGENT_VERSION,
                        "newVersion": new_version,
                        "message": f"Successfully updated to v{new_version}, restarting..."
                    },
                    "timestamp": datetime.now(UTC).isoformat() + "Z"
                })
                print("[UPDATE] WebSocket update result sent")
            except Exception as ws_err:
                print(f"[UPDATE] Warning: Failed to send WebSocket result: {ws_err}")
        
        print("[UPDATE] Waiting 2 seconds before restart to ensure status is sent...")
        time.sleep(2)
        
        print("[UPDATE] Restarting agent...")
        os.execv(sys.executable, ['python3'] + sys.argv)
        return True
        
    except requests.exceptions.Timeout:
        error_msg = "Timeout while downloading update"
        log_update(error_msg)
        print(f"[UPDATE] {error_msg}")
        send_update_result(config, False, new_version, error_msg)
        send_ws_update_failure(ws_client, command_id, new_version, error_msg)
        return False
    except requests.exceptions.RequestException as e:
        error_msg = f"Network error while downloading update: {e}"
        log_update(error_msg)
        print(f"[UPDATE] {error_msg}")
        send_update_result(config, False, new_version, error_msg)
        send_ws_update_failure(ws_client, command_id, new_version, error_msg)
        return False
    except Exception as e:
        error_msg = f"Unexpected error: {e}"
        log_update(f"Unexpected error during update: {e}")
        print(f"[UPDATE] Unexpected error during update: {e}")
        if backup_file and os.path.exists(backup_file):
            print("[UPDATE] Attempting rollback...")
            rollback_update(backup_file, __file__)
        send_update_result(config, False, new_version, error_msg)
        send_ws_update_failure(ws_client, command_id, new_version, error_msg)
        return False
    finally:
        if os.path.exists(temp_file):
            try:
                os.remove(temp_file)
            except:
                pass


def send_ws_update_failure(ws_client: Optional[Any], command_id: Optional[str], 
                           version: str, error_msg: str) -> None:
    """
    Send WebSocket command result for update failure.
    
    Args:
        ws_client: Optional WebSocket client for sending update status
        command_id: Optional command ID for WebSocket response  
        version: Version that was attempted
        error_msg: Error message describing the failure
    """
    if ws_client and command_id and hasattr(ws_client, 'send_message') and ws_client.is_connected():
        try:
            print(f"[UPDATE] Sending WebSocket failure notification for command {command_id[:8]}...")
            ws_client.send_message({
                "type": "command_result",
                "commandId": command_id,
                "action": "agent.force_update",
                "success": False,
                "data": {
                    "status": "failed",
                    "currentVersion": AGENT_VERSION,
                    "newVersion": version,
                    "message": error_msg
                },
                "error": error_msg,
                "timestamp": datetime.now(UTC).isoformat() + "Z"
            })
            print("[UPDATE] WebSocket failure result sent")
        except Exception as ws_err:
            print(f"[UPDATE] Warning: Failed to send WebSocket failure result: {ws_err}")


def send_update_result(config: Dict[str, Any], success: bool, version: str, error: Optional[str] = None) -> bool:
    """
    Send update result to server
    
    Args:
        config: Configuration dictionary with server_url and api_key
        success: Whether update was successful
        version: Version that was attempted to install
        error: Error message if update failed
        
    Returns:
        bool: True if result was sent successfully
    """
    try:
        base_url = config['server_url'].replace('/api/metrics', '')
        result_url = f"{base_url}/api/agent/update-result"
        
        headers = {
            "X-API-Key": config["api_key"],
            "Content-Type": "application/json"
        }
        
        payload = {
            "success": success,
            "version": version,
            "error": error
        }
        
        response = requests.post(
            result_url,
            headers=headers,
            json=payload,
            timeout=10,
            verify=False
        )
        
        if response.status_code == 200:
            print(f"[UPDATE] Result sent to server: {'success' if success else 'failed'}")
            return True
        else:
            print(f"[UPDATE] Failed to send result: HTTP {response.status_code}")
            return False
            
    except Exception as e:
        print(f"[UPDATE] Error sending update result: {e}")
        return False


def check_and_update(config: Dict[str, Any]) -> bool:
    """
    Check for updates and auto-update if available
    
    Args:
        config: Configuration dictionary
        
    Returns:
        bool: True if update was performed
    """
    try:
        print("[UPDATE] Checking for updates...")
        
        update_available, new_version, checksum = check_for_updates(config)
        
        if update_available and new_version:
            print(f"[UPDATE] New version available: {new_version}, updating...")
            return auto_update(config, new_version, checksum)
        else:
            print("[UPDATE] No updates available")
            return False
            
    except Exception as e:
        print(f"[UPDATE] Error during update check: {e}")
        return False


def schedule_update_check(config: Dict[str, Any], interval_hours: int = 24) -> None:
    """
    Schedule periodic update checks
    
    Args:
        config: Configuration dictionary
        interval_hours: Hours between update checks (default 24)
    """
    try:
        check_and_update(config)
    except Exception as e:
        print(f"[UPDATE] Error in scheduled update check: {e}")
    finally:
        timer = threading.Timer(
            interval_hours * 3600,
            schedule_update_check,
            args=[config, interval_hours]
        )
        timer.daemon = True
        timer.start()


class MetricsQueue:
    """Thread-safe metrics queue with file locking and FIFO limit"""
    
    MAX_QUEUE_SIZE = 1000
    
    def __init__(self) -> None:
        """Initialize queue with proper directory handling and fallback"""
        self.queue_path: str = self._initialize_queue_path()
        self._ensure_queue_file_exists()
    
    def _initialize_queue_path(self) -> str:
        """Determine queue file path with fallback"""
        preferred_dir = "/var/lib/monitoring-agent"
        preferred_path = os.path.join(preferred_dir, "queue.json")
        fallback_path = "/tmp/monitoring-agent-queue.json"
        
        try:
            os.makedirs(preferred_dir, exist_ok=True)
            
            with open(preferred_path, 'a') as test_file:
                pass
            
            print(f"[QUEUE] Using queue file: {preferred_path}")
            return preferred_path
            
        except (OSError, IOError, PermissionError) as e:
            print(f"[QUEUE] Warning: Cannot access {preferred_dir}: {e}")
            print(f"[QUEUE] Falling back to: {fallback_path}")
            return fallback_path
    
    def _ensure_queue_file_exists(self) -> None:
        """Create queue file if it doesn't exist"""
        try:
            if not os.path.exists(self.queue_path):
                with open(self.queue_path, 'w') as f:
                    json.dump([], f)
        except Exception as e:
            print(f"[QUEUE] Warning: Failed to create queue file: {e}")
    
    def _read_queue(self, file_handle: Any) -> List[Dict[str, Any]]:
        """Read queue from file handle"""
        try:
            file_handle.seek(0)
            content = file_handle.read()
            if not content or content.strip() == "":
                return []
            return json.loads(content)
        except json.JSONDecodeError:
            return []
        except Exception as e:
            print(f"[QUEUE] Error reading queue: {e}")
            return []
    
    def _write_queue(self, file_handle: Any, queue_data: List[Dict[str, Any]]) -> None:
        """Write queue to file handle"""
        try:
            file_handle.seek(0)
            file_handle.truncate()
            json.dump(queue_data, file_handle, indent=2)
            file_handle.flush()
        except Exception as e:
            print(f"[QUEUE] Error writing queue: {e}")
    
    def add(self, metrics_payload: Dict[str, Any]) -> None:
        """Add metrics to queue with FIFO limit"""
        try:
            with open(self.queue_path, 'r+') as f:
                fcntl.flock(f.fileno(), fcntl.LOCK_EX)
                
                try:
                    queue = self._read_queue(f)
                    
                    entry = {
                        "timestamp": datetime.now(UTC).strftime('%Y-%m-%dT%H:%M:%SZ'),
                        "metrics": metrics_payload
                    }
                    
                    queue.append(entry)
                    
                    if len(queue) > self.MAX_QUEUE_SIZE:
                        queue = queue[-self.MAX_QUEUE_SIZE:]
                    
                    self._write_queue(f, queue)
                    
                    print(f"[QUEUE] Added metrics to queue (size: {len(queue)}/{self.MAX_QUEUE_SIZE})")
                    
                finally:
                    fcntl.flock(f.fileno(), fcntl.LOCK_UN)
                    
        except Exception as e:
            print(f"[QUEUE] Error adding to queue: {e}")
    
    def get_all(self) -> List[Dict[str, Any]]:
        """Get all metrics from queue"""
        try:
            with open(self.queue_path, 'r') as f:
                fcntl.flock(f.fileno(), fcntl.LOCK_SH)
                
                try:
                    queue = self._read_queue(f)
                    return queue
                    
                finally:
                    fcntl.flock(f.fileno(), fcntl.LOCK_UN)
                    
        except Exception as e:
            print(f"[QUEUE] Error reading queue: {e}")
            return []
    
    def clear(self) -> None:
        """Clear all metrics from queue"""
        try:
            with open(self.queue_path, 'r+') as f:
                fcntl.flock(f.fileno(), fcntl.LOCK_EX)
                
                try:
                    self._write_queue(f, [])
                    
                finally:
                    fcntl.flock(f.fileno(), fcntl.LOCK_UN)
                    
        except Exception as e:
            print(f"[QUEUE] Error clearing queue: {e}")
    
    def size(self) -> int:
        """Get current queue size"""
        try:
            with open(self.queue_path, 'r') as f:
                fcntl.flock(f.fileno(), fcntl.LOCK_SH)
                
                try:
                    queue = self._read_queue(f)
                    return len(queue)
                    
                finally:
                    fcntl.flock(f.fileno(), fcntl.LOCK_UN)
                    
        except Exception as e:
            print(f"[QUEUE] Error getting queue size: {e}")
            return 0


# Network tracking
last_network_stats = None
last_network_time = None


def get_network_speed() -> Tuple[int, int]:
    """Calculate network speed in bytes/second"""
    global last_network_stats, last_network_time
    
    current_stats = psutil.net_io_counters()
    current_time = time.time()
    
    if last_network_stats is None or last_network_time is None:
        last_network_stats = current_stats
        last_network_time = current_time
        return 0, 0
    
    time_diff = current_time - last_network_time
    if time_diff == 0:
        return 0, 0
    
    rx_bytes_diff = current_stats.bytes_recv - last_network_stats.bytes_recv
    tx_bytes_diff = current_stats.bytes_sent - last_network_stats.bytes_sent
    
    rx_speed = rx_bytes_diff / time_diff
    tx_speed = tx_bytes_diff / time_diff
    
    last_network_stats = current_stats
    last_network_time = current_time
    
    return int(rx_speed), int(tx_speed)


def get_cpu_metrics() -> Optional[Dict[str, Any]]:
    """Collect CPU metrics"""
    try:
        cpu_usage = round(psutil.cpu_percent(interval=1), 2)
        cpu_cores = psutil.cpu_count()
        
        try:
            load_average = round(psutil.getloadavg()[0], 2)
        except (AttributeError, OSError):
            load_average = cpu_usage / 100.0 * cpu_cores
        
        return {
            "cpuUsage": cpu_usage,
            "cpuCores": cpu_cores,
            "loadAverage": load_average
        }
    except Exception as e:
        print(f"Error collecting CPU metrics: {e}")
        return None


def get_memory_metrics() -> Optional[Dict[str, Any]]:
    """Collect memory metrics"""
    try:
        memory = psutil.virtual_memory()
        return {
            "ramTotal": memory.total,
            "ramUsed": memory.used
        }
    except Exception as e:
        print(f"Error collecting memory metrics: {e}")
        return None


def get_disk_metrics() -> Optional[Dict[str, Any]]:
    """Collect disk metrics"""
    try:
        disk = psutil.disk_usage('/')
        return {
            "diskTotal": disk.total,
            "diskUsed": disk.used
        }
    except Exception as e:
        print(f"Error collecting disk metrics: {e}")
        return None


def get_network_metrics() -> Optional[Dict[str, Any]]:
    """Collect network metrics"""
    try:
        network_rx, network_tx = get_network_speed()
        return {
            "networkRx": network_rx,
            "networkTx": network_tx
        }
    except Exception as e:
        print(f"[NETWORK] Error collecting network metrics: {e}")
        return None


def get_system_metrics() -> Optional[Dict[str, Any]]:
    """Collect system metrics"""
    try:
        return {
            "uptime": int(time.time() - psutil.boot_time()),
            "processes": len(psutil.pids())
        }
    except Exception as e:
        print(f"Error collecting system metrics: {e}")
        return None


def get_docker_metrics() -> Optional[Dict[str, Any]]:
    """Collect Docker container metrics"""
    try:
        client = _get_docker_client()
        containers = client.containers.list(all=True)
        
        total = len(containers)
        running_containers = [c for c in containers if getattr(c, 'status', None) == 'running']
        running = len(running_containers)
        stopped = total - running
        
        total_cpu = 0
        total_ram = 0
        
        # Collect CPU/RAM for running containers
        for container in running_containers:
            try:
                stats_method = getattr(container, 'stats', None)
                if not stats_method or not callable(stats_method):
                    continue
                stats = stats_method(stream=False)
                
                # CPU calculation with safe error handling
                try:
                    cpu_usage = stats.get('cpu_stats', {}).get('cpu_usage', {})
                    precpu_usage = stats.get('precpu_stats', {}).get('cpu_usage', {})
                    
                    cpu_delta = cpu_usage.get('total_usage', 0) - precpu_usage.get('total_usage', 0)
                    system_delta = stats.get('cpu_stats', {}).get('system_cpu_usage', 0) - \
                                  stats.get('precpu_stats', {}).get('system_cpu_usage', 0)
                    cpu_count = stats.get('cpu_stats', {}).get('online_cpus', 1)
                    
                    if system_delta > 0 and cpu_count > 0:
                        cpu_percent = (cpu_delta / system_delta) * cpu_count * 100
                        total_cpu += cpu_percent
                except (KeyError, TypeError, ZeroDivisionError):
                    pass
                
                # RAM usage
                try:
                    ram_usage = stats.get('memory_stats', {}).get('usage', 0)
                    total_ram += ram_usage
                except (KeyError, TypeError):
                    pass
            except Exception as e:
                continue
        
        return {
            "dockerContainersTotal": total,
            "dockerContainersRunning": running,
            "dockerContainersStopped": stopped,
            "dockerCpuUsageTotal": round(total_cpu, 2),
            "dockerRamUsageTotal": total_ram
        }
    except ImportError:
        return None
    except (FileNotFoundError, OSError) as e:
        return None
    except Exception as e:
        error_msg = str(e).lower()
        if any(phrase in error_msg for phrase in [
            'no such file or directory',
            'connection aborted',
            'connection refused', 
            'docker daemon',
            'is the docker daemon running',
            'cannot connect to the docker'
        ]):
            return None
        print(f"Error collecting Docker metrics: {e}")
        return None


def get_disk_io_metrics() -> Optional[Dict[str, Any]]:
    """Collect disk I/O metrics"""
    try:
        disk_io = psutil.disk_io_counters()
        if disk_io:
            return {
                "diskReadBytes": disk_io.read_bytes,
                "diskWriteBytes": disk_io.write_bytes
            }
        return None
    except AttributeError:
        print("Disk I/O metrics not supported on this system")
        return None
    except Exception as e:
        print(f"Error collecting disk I/O metrics: {e}")
        return None


def get_cpu_temperature() -> Optional[Dict[str, Any]]:
    """Collect CPU temperature metrics"""
    try:
        temps = psutil.sensors_temperatures()
        
        if not temps:
            return None
        
        sensor_keys = ['coretemp', 'cpu_thermal', 'cpu-thermal']
        
        for key in sensor_keys:
            if key in temps and temps[key]:
                temp_value = temps[key][0].current
                return {
                    "cpuTemperature": round(temp_value, 2)
                }
        
        return None
        
    except AttributeError:
        return None
    except (KeyError, IndexError):
        return None
    except Exception as e:
        print(f"Error collecting CPU temperature: {e}")
        return None


def collect_process_metrics(process_names: List[str]) -> Optional[List[Dict[str, Any]]]:
    """
    Collect metrics for specified processes
    
    Args:
        process_names: List of process names to monitor
        
    Returns:
        list: List of process metrics [{"name": str, "pid": int, "status": str, "cpu": float, "ram": int}]
              Returns None if process_names is empty. cpu is in percent, ram is in bytes.
    """
    if not process_names:
        return None
    
    process_metrics = {name: {"cpu": 0, "ram": 0, "status": "stopped", "pids": [], "count": 0} for name in process_names}
    
    try:
        for proc in psutil.process_iter(['name', 'memory_info', 'status', 'pid']):
            try:
                proc_name_info = proc.info.get('name')
                if not proc_name_info:
                    continue
                
                for target_name in process_names:
                    if target_name.lower() in proc_name_info.lower():
                        cpu_percent = proc.cpu_percent(interval=0.1)
                        
                        mem_info = proc.info.get('memory_info')
                        ram_bytes = mem_info.rss if mem_info else 0
                        
                        process_metrics[target_name]["cpu"] += cpu_percent
                        process_metrics[target_name]["ram"] += ram_bytes
                        process_metrics[target_name]["status"] = "running"
                        process_metrics[target_name]["pids"].append(proc.info['pid'])
                        process_metrics[target_name]["count"] += 1
                        
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
        
        for proc_name, data in process_metrics.items():
            if data["status"] == "running":
                data["cpu"] = round(data["cpu"], 2)
                ram_mb = data["ram"] / (1024 * 1024)
                print(f"[PROCESS_METRICS] {proc_name}: CPU={data['cpu']:.2f}%, RAM={ram_mb:.2f}MB, Count={data['count']}")
            else:
                print(f"[PROCESS_METRICS] {proc_name}: Not running")
                
    except Exception as e:
        print(f"[PROCESS_METRICS] Error during process monitoring: {e}")
    
    # Convert dict to list format as required
    result = []
    for proc_name, data in process_metrics.items():
        result.append({
            "name": proc_name,
            "pid": data["pids"][0] if data["pids"] else None,
            "status": data["status"],
            "cpu": data["cpu"],
            "ram": data["ram"]
        })
    
    return result if result else None


def get_practical_process_status(os_status: str, cpu_percent: float) -> str:
    """
    Determine practical process status based on OS status and CPU activity.
    
    In Linux, most processes show as 'sleeping' even when actively working,
    because they're waiting for I/O, network, or other events between CPU bursts.
    This function provides a more user-friendly status:
    
    - 'running': Process is actively using CPU (cpu > 0) OR OS reports 'running'
    - 'sleeping': Process is truly idle (no CPU usage, OS reports sleeping/idle)
    - 'disk-sleep': Process waiting for disk I/O (uninterruptible sleep)
    - 'stopped', 'zombie', 'dead': Keep as-is (terminal states)
    """
    os_status = (os_status or 'unknown').lower()
    
    # Terminal/special states - keep as-is
    if os_status in ['stopped', 'zombie', 'dead', 'tracing-stop']:
        return os_status
    
    # Disk I/O wait - keep as disk-sleep
    if os_status in ['disk-sleep', 'uninterruptible']:
        return 'disk-sleep'
    
    # If OS says running, it's running
    if os_status == 'running':
        return 'running'
    
    # Key logic: if process has CPU activity, it's "running" from user perspective
    # even if OS shows it as sleeping (which is normal between CPU bursts)
    if cpu_percent is not None and cpu_percent > 0:
        return 'running'
    
    # Truly idle processes
    if os_status in ['sleeping', 'idle', 'waiting', 'parked', 'waking']:
        return 'sleeping'
    
    return os_status if os_status else 'unknown'


def collect_all_processes_metrics(limit: int = 100, sort_by: str = 'cpu') -> Optional[List[Dict[str, Any]]]:
    """
    Collect metrics for ALL processes with full information.
    Optimized for periodic collection - does not use cpu_percent(interval=...) for each process.
    
    Uses psutil.process_iter() with cpu_percent attribute which returns cached values
    from the last call, making it much faster than calling cpu_percent() with interval.
    
    Args:
        limit: Maximum number of processes to return (default: 100, top processes by sort_by)
        sort_by: Sort field - 'cpu' or 'memory' (default: 'cpu')
        
    Returns:
        list: List of process metrics with full information:
              [{"pid": int, "name": str, "user": str, "cpu": float, "memory": float, 
                "memoryRss": int, "memoryVms": int, "status": str, "started": str,
                "command": str, "ppid": int, "threads": int, "nice": int, "fds": int}]
              Returns None if no processes collected.
    """
    try:
        processes = []
        attrs = ['pid', 'name', 'username', 'cpu_percent', 'memory_percent', 
                 'status', 'create_time', 'cmdline', 'ppid', 'num_threads',
                 'memory_info', 'nice', 'num_fds']
        
        for proc in psutil.process_iter(attrs):
            try:
                pinfo = proc.info
                
                mem_info = pinfo.get('memory_info')
                rss = mem_info.rss if mem_info else 0
                vms = mem_info.vms if mem_info else 0
                
                cmdline = pinfo.get('cmdline')
                command = ' '.join(cmdline) if cmdline else pinfo['name'] or ''
                
                # Get practical status based on OS status + CPU activity
                os_status = pinfo['status'] or 'unknown'
                cpu_percent = pinfo['cpu_percent'] or 0
                proc_status = get_practical_process_status(os_status, cpu_percent)
                
                processes.append({
                    "pid": pinfo['pid'],
                    "name": pinfo['name'] or 'unknown',
                    "user": pinfo['username'] or 'unknown',
                    "cpu": cpu_percent,
                    "memory": pinfo['memory_percent'] or 0,
                    "memoryRss": rss,
                    "memoryVms": vms,
                    "status": proc_status,
                    "started": datetime.fromtimestamp(pinfo['create_time']).isoformat() if pinfo.get('create_time') else None,
                    "command": command[:500] if command else '',
                    "ppid": pinfo.get('ppid'),
                    "threads": pinfo.get('num_threads') or 0,
                    "nice": pinfo.get('nice'),
                    "fds": pinfo.get('num_fds') or 0
                })
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue
            except Exception:
                continue
        
        if sort_by == 'memory':
            processes.sort(key=lambda x: x['memory'] or 0, reverse=True)
        else:
            processes.sort(key=lambda x: x['cpu'] or 0, reverse=True)
        
        if limit > 0:
            processes = processes[:limit]
        
        total_collected = len(processes)
        if total_collected > 0:
            print(f"[ALL_PROCESSES] Collected {total_collected} processes (sorted by {sort_by})")
        
        return processes if processes else None
        
    except Exception as e:
        print(f"[ALL_PROCESSES] Error collecting all processes: {e}")
        return None


def collect_metrics(config: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    """Collect system metrics with graceful degradation"""
    metrics = {}
    
    # Collect CPU metrics
    cpu = get_cpu_metrics()
    if cpu:
        metrics.update(cpu)
    
    # Collect memory metrics
    memory = get_memory_metrics()
    if memory:
        metrics.update(memory)
    
    # Collect disk metrics
    disk = get_disk_metrics()
    if disk:
        metrics.update(disk)
    
    # Collect disk I/O metrics
    disk_io = get_disk_io_metrics()
    if disk_io:
        metrics.update(disk_io)
    
    # Collect network metrics
    network = get_network_metrics()
    if network:
        metrics.update(network)
    
    # Collect system metrics
    system = get_system_metrics()
    if system:
        metrics.update(system)
    
    # Collect Docker metrics
    docker = get_docker_metrics()
    if docker:
        metrics.update(docker)
    
    # Collect CPU temperature (optional, may not be supported on all systems)
    cpu_temp = get_cpu_temperature()
    if cpu_temp:
        metrics.update(cpu_temp)
    
    # Collect process metrics if config is provided
    process_metrics = None
    all_processes = None
    if config:
        # Check if we should collect all processes (new behavior, default: true)
        collect_all = config.get("collect_all_processes", True)
        process_limit = config.get("process_collection_limit", 100)
        
        if collect_all:
            # Collect all processes with full information
            all_processes = collect_all_processes_metrics(limit=process_limit)
        
        # Backward compatibility: also collect specific monitored processes if specified
        monitor_processes = config.get("monitor_processes")
        if monitor_processes and isinstance(monitor_processes, list):
            process_metrics = collect_process_metrics(monitor_processes)
    
    # If no metrics were collected, return None
    if not metrics:
        print("Error: All metric collection functions failed")
        return None
    
    # Return metrics with default values for missing fields
    result = {
        "cpuUsage": metrics.get("cpuUsage", 0),
        "cpuCores": metrics.get("cpuCores", 0),
        "loadAverage": metrics.get("loadAverage", 0),
        "ramTotal": metrics.get("ramTotal", 0),
        "ramUsed": metrics.get("ramUsed", 0),
        "diskTotal": metrics.get("diskTotal", 0),
        "diskUsed": metrics.get("diskUsed", 0),
        "diskReadBytes": metrics.get("diskReadBytes", 0),
        "diskWriteBytes": metrics.get("diskWriteBytes", 0),
        "networkRx": metrics.get("networkRx", 0),
        "networkTx": metrics.get("networkTx", 0),
        "uptime": metrics.get("uptime", 0),
        "processes": metrics.get("processes", 0),
        "dockerContainersTotal": metrics.get("dockerContainersTotal", 0),
        "dockerContainersRunning": metrics.get("dockerContainersRunning", 0),
        "dockerContainersStopped": metrics.get("dockerContainersStopped", 0),
        "dockerCpuUsageTotal": metrics.get("dockerCpuUsageTotal", 0),
        "dockerRamUsageTotal": metrics.get("dockerRamUsageTotal", 0),
        "cpuTemperature": metrics.get("cpuTemperature"),
    }
    
    if process_metrics:
        result["processMetrics"] = process_metrics
    
    if all_processes:
        result["allProcesses"] = all_processes
    
    return result


def send_metrics(metrics: Dict[str, Any], config: Dict[str, Any], queue: Any) -> bool:
    """Send metrics to the monitoring server with retry logic and offline queue support"""
    max_retries = 3
    retry_delays = [1, 2, 4]  # seconds
    
    for attempt in range(max_retries):
        try:
            headers = {
                "Content-Type": "application/json",
                "X-API-Key": config["api_key"]
            }
            
            response = requests.post(
                config["server_url"],
                json=metrics,
                headers=headers,
                timeout=10,
                verify=False
            )
            
            if response.status_code == 201:
                print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Metrics sent successfully")
                
                queued_metrics = queue.get_all()
                if queued_metrics:
                    print(f"[QUEUE] Replaying {len(queued_metrics)} queued metrics...")
                    
                    replay_success = True
                    for i, entry in enumerate(queued_metrics):
                        try:
                            replay_response = requests.post(
                                config["server_url"],
                                json=entry["metrics"],
                                headers=headers,
                                timeout=10,
                                verify=False
                            )
                            
                            if replay_response.status_code != 201:
                                replay_success = False
                                break
                                
                        except Exception as e:
                            print(f"[QUEUE] Failed to replay queued metrics, keeping in queue")
                            replay_success = False
                            break
                    
                    if replay_success:
                        print(f"[QUEUE] Successfully replayed {len(queued_metrics)} metrics, clearing queue")
                        queue.clear()
                    else:
                        print(f"[QUEUE] Failed to replay queued metrics, keeping in queue")
                
                return True
                
            elif 400 <= response.status_code < 500:
                # Client error - don't retry
                print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Client error {response.status_code}, not retrying")
                return False
                
            elif response.status_code >= 500:
                # Server error - retry
                if attempt < max_retries - 1:
                    delay = retry_delays[attempt]
                    print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Server error {response.status_code}, retrying in {delay}s (attempt {attempt + 1}/{max_retries})")
                    time.sleep(delay)
                    continue
                else:
                    # Final retry failed - queue metrics
                    queue.add(metrics)
                    print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Server unavailable, queued metrics (queue size: {queue.size()})")
                    return False
                
        except requests.exceptions.RequestException as e:
            if attempt < max_retries - 1:
                delay = retry_delays[attempt]
                print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Network error, retrying in {delay}s (attempt {attempt + 1}/{max_retries}): {e}")
                time.sleep(delay)
            else:
                # Final retry failed - queue metrics
                queue.add(metrics)
                print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Server unavailable, queued metrics (queue size: {queue.size()})")
                return False
    
    return False


class WebSocketClient:
    """WebSocket client with auto-reconnect and heartbeat"""
    
    def __init__(self, hub_url: str, api_key: str, on_message_callback=None):
        self.hub_url = hub_url
        self.api_key = api_key
        self.on_message_callback = on_message_callback
        
        parsed = urlparse(hub_url)
        ws_scheme = 'wss' if parsed.scheme == 'https' else 'ws'
        self.ws_url = f"{ws_scheme}://{parsed.netloc}/ws-agent?api_key={api_key}"
        
        self.ws: Optional[WebSocketApp] = None
        self.connected = False
        self.reconnect_delay = 1
        self.max_reconnect_delay = 60
        self.last_ping_time = 0
        self.ping_interval = 30
        self.running = False
        self.thread: Optional[threading.Thread] = None
        
        self.failed_connect_count = 0
        self.max_failed_connects_before_http = 10
        
    def connect(self) -> None:
        """Establish WebSocket connection"""
        try:
            print(f"[WS] Connecting to {self.ws_url}")
            print(f"[WS] Using API key: {self.api_key[:10]}...")
            
            self.ws = WebSocketApp(
                self.ws_url,
                header={'X-API-Key': self.api_key},
                on_open=self._on_open,
                on_message=self._on_message,
                on_error=self._on_error,
                on_close=self._on_close,
                on_ping=self._on_ping,
                on_pong=self._on_pong
            )
            
            self.running = True
            sslopt = {"cert_reqs": ssl.CERT_NONE, "check_hostname": False}
            self.ws.run_forever(ping_interval=self.ping_interval, ping_timeout=10, sslopt=sslopt)
            
        except Exception as e:
            print(f"[WS] Connection error: {e}")
            import traceback
            traceback.print_exc()
            self._schedule_reconnect()
    
    def _on_open(self, ws: Any) -> None:
        """Called when connection is established"""
        self.connected = True
        self.reconnect_delay = 1
        self.failed_connect_count = 0
        self.last_ping_time = time.time()
        print(f"[WS] ✓ Connected successfully to {self.ws_url}")
        
    def _on_message(self, ws: Any, message: str) -> None:
        """Handle incoming WebSocket messages"""
        try:
            # Log raw message for debugging (only first 200 chars for large messages)
            msg_preview = message[:200] + '...' if len(message) > 200 else message
            logger.debug(f"[WS] Raw message received: {msg_preview}")
            
            data = json.loads(message)
            msg_type = data.get('type')
            
            if msg_type == 'pong':
                pass
            elif msg_type == 'command':
                action = data.get('action', 'unknown')
                command_id = data.get('commandId', 'no-id')
                print(f"[WS] Received command: {action} (id: {command_id[:8]}...)")
                logger.info(f"[WS] Received command: {action}, commandId: {command_id}")
                
                # Send acknowledgment that command was received
                self.send_message({
                    "type": "command_received",
                    "commandId": command_id,
                    "action": action,
                    "timestamp": datetime.now(UTC).isoformat() + "Z"
                })
                
                if self.on_message_callback:
                    try:
                        self.on_message_callback(data)
                    except Exception as callback_error:
                        print(f"[WS] Error in command callback: {callback_error}")
                        logger.error(f"[WS] Command callback error: {callback_error}", exc_info=True)
                        # Send error response back
                        self.send_message({
                            "type": "command_result",
                            "commandId": command_id,
                            "success": False,
                            "error": f"Command callback error: {str(callback_error)}",
                            "timestamp": datetime.now(UTC).isoformat() + "Z"
                        })
                else:
                    print(f"[WS] Warning: No command callback set, ignoring command: {action}")
                    logger.warning(f"[WS] No callback for command: {action}")
            elif msg_type == 'request_metrics':
                pass
            else:
                print(f"[WS] Unknown message type: {msg_type}")
                logger.warning(f"[WS] Unknown message type: {msg_type}, data keys: {list(data.keys())}")
                
        except json.JSONDecodeError as e:
            print(f"[WS] Invalid JSON received: {e}")
            logger.error(f"[WS] JSON decode error: {e}, raw message: {message[:500]}")
        except Exception as e:
            print(f"[WS] Error processing message: {e}")
            logger.error(f"[WS] Message processing error: {e}", exc_info=True)
    
    def _on_error(self, ws: Any, error: Any) -> None:
        """Handle WebSocket errors"""
        if not isinstance(error, KeyboardInterrupt):
            print(f"[WS] Error: {error}")
    
    def _on_close(self, ws: Any, close_status_code: Optional[int], close_msg: Optional[str]) -> None:
        """Handle connection close"""
        self.connected = False
        
        if self.running:
            print(f"[WS] Connection closed (code: {close_status_code}, msg: {close_msg})")
            self._schedule_reconnect()
        else:
            print(f"[WS] Connection closed gracefully")
    
    def _on_ping(self, ws: Any, message: str) -> None:
        """Handle ping from server"""
        pass
    
    def _on_pong(self, ws: Any, message: str) -> None:
        """Handle pong from server"""
        pass
    
    def _schedule_reconnect(self) -> None:
        """Schedule reconnection with exponential backoff"""
        if not self.running:
            return
            
        self.failed_connect_count += 1
        
        if self.failed_connect_count >= self.max_failed_connects_before_http:
            print(f"[WS] Failed to connect {self.failed_connect_count} times, using HTTP fallback")
            return
        
        delay = min(self.reconnect_delay, self.max_reconnect_delay)
        print(f"[WS] Reconnecting in {delay}s...")
        
        time.sleep(delay)
        
        self.reconnect_delay = min(self.reconnect_delay * 2, self.max_reconnect_delay)
        
        if self.running:
            self.connect()
    
    def send_message(self, message: Dict[str, Any]) -> bool:
        """Send message through WebSocket"""
        if not self.connected or not self.ws:
            return False
            
        try:
            self.ws.send(json.dumps(message))
            return True
        except Exception as e:
            print(f"[WS] Failed to send message: {e}")
            return False
    
    def send_metrics(self, metrics: Dict[str, Any]) -> bool:
        """Send metrics through WebSocket"""
        message = {
            "type": "metrics",
            "timestamp": datetime.now(UTC).isoformat() + "Z",
            "data": metrics
        }
        return self.send_message(message)
    
    def send_ping(self) -> bool:
        """Send heartbeat ping"""
        message = {
            "type": "ping",
            "timestamp": datetime.now(UTC).isoformat() + "Z"
        }
        return self.send_message(message)
    
    def start(self) -> None:
        """Start WebSocket client in background thread"""
        if self.thread and self.thread.is_alive():
            return
            
        self.thread = threading.Thread(target=self.connect, daemon=True)
        self.thread.start()
        print(f"[WS] Client started in background thread")
    
    def stop(self) -> None:
        """Stop WebSocket client"""
        self.running = False
        if self.ws:
            self.ws.close()
        if self.thread:
            self.thread.join(timeout=5)
        print(f"[WS] Client stopped")
    
    def is_connected(self) -> bool:
        """Check if WebSocket is connected"""
        return self.connected
    
    def should_use_http_fallback(self) -> bool:
        """Check if should use HTTP fallback"""
        return self.failed_connect_count >= self.max_failed_connects_before_http


def main() -> None:
    """Main monitoring loop"""
    config = load_config()
    
    print("=" * 60)
    print("VPS/VDS Monitoring Agent")
    print("=" * 60)
    print(f"Hub URL: {config['hub_url']}")
    print(f"API Endpoint: {config['server_url']}")
    print(f"Collection Interval: {config['interval']} seconds")
    print(f"Update Check Interval: {config.get('update_check_interval', 6)} hours")
    print(f"Enabled Metrics: {', '.join(config['enabled_metrics'])}")
    if config.get('monitor_processes'):
        print(f"Monitored Processes: {', '.join(config['monitor_processes'])}")
    print("=" * 60)
    print()
    
    # Register agent with hub on startup
    register_response = register_agent(config['hub_url'], config['api_key'])
    if register_response:
        print(f"[REGISTER] Server ID: {register_response.get('serverId')}")
        if 'config' in register_response:
            server_config = register_response['config']
            if 'metricsInterval' in server_config:
                config['interval'] = server_config['metricsInterval']
                print(f"[REGISTER] Updated interval from server: {config['interval']}s")
    print()
    
    # Initialize metrics queue
    queue = MetricsQueue()
    
    # Initialize network tracking
    get_network_speed()
    time.sleep(2)
    
    # Initialize command handler
    command_handler = CommandHandler()
    
    # Create command callback for WebSocket
    def handle_command_message(message):
        """Handle command messages from server"""
        command_id = message.get('commandId', 'unknown')
        action = message.get('action', '')
        
        try:
            params = message.get('params', {})
            
            # Parse action (format: "docker.list_containers")
            if '.' in action:
                command_type, command_action = action.split('.', 1)
            else:
                error_msg = f"Invalid action format: {action}"
                print(f"[COMMAND] {error_msg}")
                logger.error(f"[COMMAND] {error_msg}")
                if ws_client.is_connected():
                    ws_client.send_message({
                        "type": "command_result",
                        "commandId": command_id,
                        "action": action,
                        "success": False,
                        "error": error_msg,
                        "timestamp": datetime.now(UTC).isoformat() + "Z"
                    })
                return
            
            print(f"[COMMAND] Executing: {command_type}.{command_action}")
            logger.info(f"[COMMAND] Executing {command_type}.{command_action} with params: {list(params.keys())}")
            
            # For force_update command, inject command_id into params for WebSocket response
            if action == "agent.force_update":
                params['_command_id'] = command_id
            
            # Execute the command
            result = command_handler.execute_command(command_type, command_action, params)
            
            # Log result status
            if result.get("success"):
                logger.info(f"[COMMAND] {command_type}.{command_action} completed successfully")
            else:
                logger.warning(f"[COMMAND] {command_type}.{command_action} failed: {result.get('error')}")
            
            # Send result back via WebSocket
            # IMPORTANT: Include 'action' in the response so server can identify the command
            # even if pendingCommands has been cleared (e.g., due to timeout or race condition)
            if ws_client.is_connected():
                response = {
                    "type": "command_result",
                    "commandId": command_id,
                    "action": action,
                    "success": result.get("success", False),
                    "data": result.get("data"),
                    "error": result.get("error"),
                    "timestamp": datetime.now(UTC).isoformat() + "Z"
                }
                ws_client.send_message(response)
                print(f"[COMMAND] Result sent for {command_id[:8]}...")
            else:
                print(f"[COMMAND] Warning: WebSocket not connected, cannot send result for {command_id[:8]}...")
                logger.warning(f"[COMMAND] WebSocket disconnected, result not sent for {command_id}")
            
        except Exception as e:
            error_msg = f"Error handling command {action}: {str(e)}"
            print(f"[COMMAND] {error_msg}")
            logger.error(f"[COMMAND] {error_msg}", exc_info=True)
            
            if ws_client.is_connected():
                ws_client.send_message({
                    "type": "command_result",
                    "commandId": command_id,
                    "success": False,
                    "error": str(e),
                    "timestamp": datetime.now(UTC).isoformat() + "Z"
                })
    
    # Initialize WebSocket client
    ws_client = WebSocketClient(
        hub_url=config['hub_url'],
        api_key=config['api_key'],
        on_message_callback=handle_command_message
    )
    
    # Set WebSocket client reference in command handler for terminal sessions
    command_handler.ws_client = ws_client
    
    # Set global WebSocket client reference
    global _ws_client
    _ws_client = ws_client
    
    # Start WebSocket client in background
    ws_client.start()
    time.sleep(2)
    
    # Start auto-update check (runs periodically in background)
    update_interval = config.get('update_check_interval', 6)
    print(f"[UPDATE] Starting auto-update scheduler (checks every {update_interval} hours)")
    update_timer = threading.Timer(0, schedule_update_check, args=[config, update_interval])
    update_timer.daemon = True
    update_timer.start()
    
    print("Starting monitoring... (Press Ctrl+C to stop)")
    print()
    
    try:
        while True:
            metrics = collect_metrics(config)
            
            if metrics:
                success = False
                
                if ws_client.is_connected():
                    success = ws_client.send_metrics(metrics)
                    if success:
                        print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Metrics sent via WebSocket")
                
                if not success:
                    if ws_client.should_use_http_fallback():
                        success = send_metrics(metrics, config, queue)
                    else:
                        print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Waiting for WebSocket connection...")
                
                if success:
                    extra_info = ""
                    if metrics.get("processMetrics"):
                        process_count = len(metrics["processMetrics"])
                        running_count = sum(1 for p in metrics["processMetrics"] if p.get("status") == "running")
                        extra_info += f" | Processes: {running_count}/{process_count}"
                    print(f"  CPU: {metrics['cpuUsage']}% | RAM: {metrics['ramUsed'] // (1024**3)}GB/{metrics['ramTotal'] // (1024**3)}GB | Disk: {metrics['diskUsed'] // (1024**3)}GB/{metrics['diskTotal'] // (1024**3)}GB{extra_info}")
            
            time.sleep(config['interval'])
            
    except KeyboardInterrupt:
        print()
        print("Monitoring stopped by user")
        ws_client.stop()
        sys.exit(0)


if __name__ == "__main__":
    # Check if required modules are installed
    try:
        import psutil
        import requests
    except ImportError as e:
        print("ERROR: Required module not found!")
        print(f"Missing module: {e.name}")
        print()
        print("Install required modules with:")
        print("  pip3 install psutil requests")
        sys.exit(1)
    
    main()
