# The self-hosted Dollar Duty server (docs/self-hosting.md).
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ARG APP_COMMIT=unknown
RUN APP_COMMIT=$APP_COMMIT npm run build:server

FROM node:24-alpine
WORKDIR /dollar-duty
COPY --from=build /src/dist-server ./
# The licences of the code inside are served with the app (third-party-notices.txt).
RUN mkdir /budgets /state && chown node:node /budgets /state
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8484 DOLLAR_DUTY_FOLDER=/budgets DOLLAR_DUTY_STATE=/state
USER node
EXPOSE 8484
VOLUME ["/budgets", "/state"]
CMD ["node", "server.mjs"]
