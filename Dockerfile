FROM node:25.8 AS build

WORKDIR /app

ARG VITE_backendUrl=""
ENV VITE_backendUrl=${VITE_backendUrl}
# copy package files first for layer caching
COPY package.json package-lock.json* ./

# install production and build-time deps
RUN npm ci --silent

# copy source and build
COPY . .
RUN npm run build

# Runs as a non-root user and works with the random user id OpenShift assigns
FROM nginxinc/nginx-unprivileged:stable AS runtime

ARG VITE_backendUrl=""

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/security-headers.conf

# Let the CSP allow requests and websockets to the backend
USER root
RUN origin="$(printf '%s' "$VITE_backendUrl" | sed -nE 's#^(https?://[^/]+).*#\1#p')" \
    && ws_origin="$(printf '%s' "$origin" | sed 's#^http#ws#')" \
    && sed -i "s#__BACKEND_ORIGINS__#${origin} ${ws_origin}#" /etc/nginx/security-headers.conf
USER 101

EXPOSE 8080
