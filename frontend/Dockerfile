# Angular frontend: build with Node, serve static files with Nginx
# Build:  docker build -t <registry>/observability-frontend:<tag> frontend/

############ Stage 1: build ############
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx ng build --configuration production

# Angular 17+ outputs dist/<project>/browser, older versions dist/<project>.
# Normalise both into /out so the next stage doesn't need the project name.
RUN mkdir /out && \
    if ls -d dist/*/browser >/dev/null 2>&1; then cp -r dist/*/browser/. /out/; \
    else cp -r dist/*/. /out/; fi

############ Stage 2: runtime ############
# Unprivileged Nginx: runs as non-root and listens on 8080
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --from=build /out /usr/share/nginx/html
# *.template files are run through envsubst at startup (uses BACKEND_URL)
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

ENV BACKEND_URL=http://backend:8080
EXPOSE 8080
