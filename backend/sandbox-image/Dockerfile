# Default image of OpenSandbox sandboxes: what the agent and the codebase
# tools would otherwise install in every new sandbox (Git, ripgrep, the
# Docker CLI with Compose, socat for previews), plus common toolchains.
# Versioned and published with the backend.
FROM python:3.12-slim-trixie

ENV DEBIAN_FRONTEND=noninteractive \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        ca-certificates \
        curl \
        docker-buildx \
        docker-cli \
        docker-compose \
        git \
        git-lfs \
        jq \
        less \
        nodejs \
        npm \
        openssh-client \
        procps \
        ripgrep \
        socat \
        unzip \
        util-linux \
        wget \
        zip \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g --no-fund --no-audit corepack \
    && corepack enable \
    && pip install --no-cache-dir uv \
    && git lfs install --system
