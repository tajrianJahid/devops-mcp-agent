# Build stage
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# Runtime stage
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY runbooks ./runbooks
USER node
# Interactive agent. Run with: docker run -it --env-file .env devops-mcp-agent
CMD ["node", "dist/agent/index.js"]
