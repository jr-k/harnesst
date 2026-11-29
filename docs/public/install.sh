#!/usr/bin/env bash
#
# Install or update Harnesst with Docker:
#   curl -fsSL https://jr-k.github.io/harnesst/install.sh | bash
#
# Every question can be answered ahead of time, for unattended installs:
#   HARNESST_INSTALL_DIR  where the files go           (default: ./harnesst)
#   HARNESST_URL          public URL of the web app    (default: http://localhost:<port>)
#   HARNESST_PORT         host port of the web app     (default: 9000)
#   HARNESST_VERSION      image tag                    (default: latest)
#   HARNESST_START        start now: 1 or 0            (default: ask, else 1)
#   HARNESST_RESET        wipe existing data: 1 or 0   (default: ask, else 0)

set -Eeuo pipefail

DOCKER_VERSION="${DOCKER_VERSION:-28.5.0}"
INSTALL_DIR="${HARNESST_INSTALL_DIR:-${PWD}/harnesst}"
DOWNLOAD_BASE_URL="${HARNESST_DOWNLOAD_BASE_URL:-https://jr-k.github.io/harnesst}"
DOWNLOAD_BASE_URL="${DOWNLOAD_BASE_URL%/}"
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-harnesst}"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    RESET=$'\033[0m'
    BOLD=$'\033[1m'
    DIM=$'\033[2m'
    RED=$'\033[31m'
    GREEN=$'\033[32m'
    YELLOW=$'\033[33m'
    ORANGE=$'\033[38;5;209m'
else
    RESET=""
    BOLD=""
    DIM=""
    RED=""
    GREEN=""
    YELLOW=""
    ORANGE=""
fi

banner() {
    printf '\n%b%s%b\n' "${BOLD}${ORANGE}" 'Harnesst installer' "$RESET"
    printf '%b%s%b\n' "$DIM" "Your team's AI agents, self-hosted." "$RESET"
}

section() {
    printf '\n%b==>%b %b%s%b\n' "$ORANGE" "$RESET" "$BOLD" "$*" "$RESET"
}

log() {
    printf '%b  ->%b %s\n' "$ORANGE" "$RESET" "$*"
}

success() {
    printf '%b  OK%b %s\n' "${BOLD}${GREEN}" "$RESET" "$*"
}

warn() {
    printf '%b  !!%b %s\n' "${BOLD}${YELLOW}" "$RESET" "$*"
}

fail() {
    printf '\n%b  ERROR%b %s\n\n' "${BOLD}${RED}" "$RESET" "$*" >&2
    exit 1
}

command_exists() {
    command -v "$1" >/dev/null 2>&1
}

can_prompt() {
    [ -r /dev/tty ] && { : </dev/tty; } 2>/dev/null
}

# ask "Question" "hint" "default" -> the answer, or the default when it is
# left empty or nobody is there to answer (piped install, no terminal).
ask() {
    local answer=""
    if can_prompt; then
        printf '\n%b%s%b %b[%s]%b ' "$BOLD" "$1" "$RESET" "$DIM" "$2" "$RESET" >/dev/tty
        IFS= read -r answer </dev/tty || answer=""
    fi
    printf '%s' "${answer:-$3}"
}

is_yes() {
    case "$1" in
        y|Y|yes|YES|1|true|TRUE) return 0 ;;
        *) return 1 ;;
    esac
}

run_as_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command_exists sudo; then
        sudo "$@"
    else
        fail "Root privileges are required. Install sudo or run this script as root."
    fi
}

install_docker() {
    if command_exists docker; then
        success "Docker is installed."
        return
    fi

    [ "$(uname -s)" = "Linux" ] || fail "Docker is not installed. Install Docker Desktop, then run this installer again."

    log "Installing Docker ${DOCKER_VERSION}..."
    local installer
    installer="$(mktemp)"
    curl -fsSL https://get.docker.com -o "$installer"
    run_as_root sh "$installer" --version "$DOCKER_VERSION"
    rm -f "$installer"
    success "Docker ${DOCKER_VERSION} installed."
}

configure_docker_command() {
    if docker info >/dev/null 2>&1; then
        DOCKER=(docker)
    elif [ "$(id -u)" -ne 0 ] && command_exists sudo && sudo docker info >/dev/null 2>&1; then
        DOCKER=(sudo docker)
    else
        fail "Docker is installed, but its daemon is not running or cannot be accessed."
    fi

    "${DOCKER[@]}" compose version >/dev/null 2>&1 \
        || fail "Docker Compose v2 is required. Install the Docker Compose plugin and run this installer again."

    success "Docker Compose is ready."
}

download_file() {
    local url="$1"
    local destination="$2"

    curl -fsSL --retry 3 --connect-timeout 10 "$url" -o "${destination}.tmp" \
        || fail "Could not download ${url}."
    mv "${destination}.tmp" "$destination"
}

random_secret() {
    if command_exists openssl; then
        openssl rand -hex 32
    elif [ -r /dev/urandom ] && command_exists od; then
        od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
    else
        fail "Unable to generate a secure secret. Install openssl and run the installer again."
    fi
}

create_environment() {
    if [ -f .env ]; then
        success "Keeping the existing ${INSTALL_DIR}/.env (secrets and settings)."
        return
    fi

    local port="${HARNESST_PORT:-9000}"
    local url="${HARNESST_URL:-}"
    if [ -z "$url" ]; then
        url="$(ask 'Public URL of Harnesst' "http://localhost:${port}" "http://localhost:${port}")"
    fi
    url="${url%/}"

    local cookie_secure="false"
    case "$url" in
        https://*) cookie_secure="true" ;;
    esac

    (
        umask 077
        cat >.env.tmp <<EOF
# Harnesst settings. Restart after a change: docker compose up -d
# Reference: https://jr-k.github.io/harnesst/deploy/environment-variables/

HARNESST_VERSION=${HARNESST_VERSION:-latest}
HARNESST_PORT=${port}
FRONTEND_URL=${url}
BACKEND_COOKIE_SECURE=${cookie_secure}

# Generated secrets. Never change BACKEND_ENCRYPTION_SALT once secrets are
# stored: the API keys and credentials saved in Harnesst would be lost.
BACKEND_JWT_SECRET_KEY=$(random_secret)
BACKEND_ENCRYPTION_SALT=$(random_secret)
DB_PASSWORD=$(random_secret)
DBHUB_AUTH_TOKEN=$(random_secret)

# Optional: LLM providers can also be configured from Settings > Models.
# OPENAI_API_KEY=
# ANTHROPIC_API_KEY=
# GOOGLE_API_KEY=
EOF
    )
    mv .env.tmp .env
    chmod 600 .env
    success "Generated ${INSTALL_DIR}/.env with random secrets."
}

env_value() {
    sed -n "s/^$1=//p" .env | tail -n 1
}

reset_existing_installation() {
    local volume="${PROJECT_NAME}_postgres-data"
    "${DOCKER[@]}" volume inspect "$volume" >/dev/null 2>&1 || return 0

    local answer="${HARNESST_RESET:-}"
    if [ -z "$answer" ]; then
        answer="$(ask 'Existing Harnesst data was found. Delete it and start fresh?' 'y/N' 'no')"
    fi

    if is_yes "$answer"; then
        warn "Removing the existing Harnesst containers and data..."
        "${DOCKER[@]}" compose down -v --remove-orphans
        success "Existing data removed."
    else
        success "Keeping the existing data."
    fi
}

should_start_now() {
    local answer="${HARNESST_START:-}"
    if [ -z "$answer" ]; then
        answer="$(ask 'Start Harnesst now?' 'Y/n' 'yes')"
    fi
    is_yes "$answer"
}

main() {
    banner

    section "Checking prerequisites"
    command_exists curl || fail "curl is required."
    install_docker
    configure_docker_command

    section "Preparing ${INSTALL_DIR}"
    mkdir -p "$INSTALL_DIR"
    cd "$INSTALL_DIR"
    download_file "${DOWNLOAD_BASE_URL}/install/docker-compose.yml" docker-compose.yml
    # Installs before the harnesst-dbhub image mounted a relay script from here.
    rm -f docker/dbhub-reloader.mjs
    rmdir docker 2>/dev/null || true
    success "Downloaded the production configuration."
    create_environment

    section "Checking existing data"
    reset_existing_installation

    section "Starting Harnesst"
    if should_start_now; then
        log "Pulling the images..."
        "${DOCKER[@]}" compose pull --quiet
        "${DOCKER[@]}" compose up -d --remove-orphans
        printf '\n%b%s%b\n' "${BOLD}${GREEN}" 'Harnesst is starting.' "$RESET"
        printf 'Open %b%s%b in a minute: the first account becomes the admin.\n' \
            "$ORANGE" "$(env_value FRONTEND_URL)" "$RESET"
        printf '%bUpdate later by running this installer again.%b\n\n' "$DIM" "$RESET"
    else
        success "Installation files are ready in ${INSTALL_DIR}."
        printf '%bStart later with:%b cd "%s" && docker compose up -d\n\n' "$DIM" "$RESET" "$INSTALL_DIR"
    fi
}

main "$@"
