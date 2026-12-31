# GitHub Custom UI with the plugin of this repo.
ARG VERSION=main

FROM ghcr.io/ramielrowe/github-custom-ui-builder:${VERSION} AS frontend
COPY . .
RUN build-ui --check-types && build-ui

FROM ghcr.io/ramielrowe/github-custom-ui:${VERSION}
COPY --from=frontend /srv/frontend /srv/frontend
