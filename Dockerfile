# wallmap in a container: the CLI and the MCP server. It installs the published npm package, so the image and npm stay the same build.
# Build: docker buildx build --build-arg VERSION=0.1.0 -t rachitasthana/wallmap:0.1.0 .
FROM node:22-bookworm-slim
ARG VERSION=latest
RUN npm install -g wallmap@${VERSION} && npm cache clean --force \
 && mkdir -p /data && chown node:node /data
LABEL io.modelcontextprotocol.server.name="io.github.racstan/wallmap" \
      org.opencontainers.image.title="wallmap" \
      org.opencontainers.image.description="A local-first wall of Images: one infinite canvas per file, with a CLI and an MCP server." \
      org.opencontainers.image.source="https://github.com/racstan/wallmap" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
USER node
# Walls live in /data and wallmap's own settings in /home/node/.wallmap: mount a folder on /data to keep your Walls.
ENV WALLMAP_WALLS=/data
WORKDIR /data
VOLUME /data
# The dashboard: `docker run --rm -p 127.0.0.1:27896:27896 -v "$PWD:/data" rachitasthana/wallmap serve`, then open
# http://localhost:27896. WALLMAP_HOST makes it listen on the container's own address; it still answers only to
# localhost names, so publish the port on 127.0.0.1.
ENV WALLMAP_HOST=0.0.0.0
EXPOSE 27896
ENTRYPOINT ["wallmap"]
# `docker run -i --rm -v "$PWD:/data" rachitasthana/wallmap mcp` runs the MCP server on stdio.
CMD ["--help"]
