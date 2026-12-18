FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:24-alpine
RUN apk add --no-cache su-exec \
  && mkdir /data /backups \
  && chown node:node /data /backups
COPY --from=build /src/packages/cli/dist /app/dist
COPY --from=build /src/packages/cli/package.json /app/package.json
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/conotes-entrypoint
RUN chmod 755 /app/dist/conotes.mjs && ln -s /app/dist/conotes.mjs /usr/local/bin/conotes
ENV NODE_ENV=production PORT=4747 CONOTES_HOST=0.0.0.0 \
  CONOTES_RELEASES=/data/releases
VOLUME /data
EXPOSE 4747
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["conotes-entrypoint"]
CMD ["conotes", "serve", "--team", "/data"]
