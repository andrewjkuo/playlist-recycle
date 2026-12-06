FROM node:16 as build-stage

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci

# Copy the rest of your application code
COPY src src
COPY public public

# Build your Vuepress project
RUN npm run build

# Use nginx as a lightweight web server
FROM nginx:alpine as production-stage

COPY default.conf /etc/nginx/conf.d/default.conf

# Copy the built Vuepress project from the previous stage
COPY --from=build-stage /app/build /usr/share/nginx/html

# Render the public analytics settings when Cloud Run starts the container.
ENV POSTHOG_PROJECT_TOKEN="" \
    POSTHOG_API_HOST="" \
    NGINX_ENVSUBST_FILTER="^POSTHOG_" \
    NGINX_ENVSUBST_OUTPUT_DIR=/usr/share/nginx/html
COPY --from=build-stage /app/build/index.html /etc/nginx/templates/index.html.template

# Expose port 8080
EXPOSE 8080

# Start nginx
CMD ["nginx", "-g", "daemon off;"]
