# ---- build the React client ----
FROM node:22-slim AS client
WORKDIR /app
COPY client/package.json client/package-lock.json ./client/
RUN npm --prefix client ci
COPY client ./client
RUN npm --prefix client run build

# ---- runtime ----
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app

# Debian slim (not alpine) so the bundled ffmpeg binary works for webm -> mp4.
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev

COPY server ./server
COPY --from=client /app/client/dist ./client/dist

ENV PORT=5000
ENV SERVE_CLIENT=1
EXPOSE 5000
CMD ["node", "server/src/index.js"]
