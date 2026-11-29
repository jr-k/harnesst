# DBHub with Harnesst's config relay built in: the backend writes the generated
# config to the shared volume mounted at DBHUB_SOURCE_CONFIG, and this image
# keeps DBHub reloading it. Versioned and published with the backend.
FROM bytebase/dbhub:1.5.0

COPY entrypoint.mjs /opt/harnesst/entrypoint.mjs

ENV DBHUB_SOURCE_CONFIG=/var/lib/harnesst/dbhub/dbhub.toml

USER node

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=6 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

ENTRYPOINT ["node", "/opt/harnesst/entrypoint.mjs"]
CMD ["--transport", "http", "--host", "0.0.0.0", "--port", "8080"]
