# Build the TypeScript server where npm runs, then keep only its JavaScript
# and its production dependencies in the image.
FROM node:20-alpine AS build

WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY server.ts ./
COPY lib ./lib
RUN npm run build

FROM node:20-alpine

WORKDIR /usr/src/app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# Only the built server's code: no keys, no tests.
COPY --from=build /usr/src/app/dist ./dist

USER node
# Cloud Run sets PORT (8080 by default).
EXPOSE 8080
CMD ["node", "dist/server.js"]
