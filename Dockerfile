FROM node:24-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3080
ENV HOSTNAME="0.0.0.0"

RUN addgroup -g 10001 -S appgroup && adduser -u 10001 -S appuser -G appgroup

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/vision-reader ./vision-reader
RUN mkdir -p /app/data/uploads && chown -R appuser:appgroup /app/data

USER appuser
EXPOSE 3080
CMD ["node", "server.js"]
