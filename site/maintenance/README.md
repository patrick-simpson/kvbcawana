# Maintenance mode (owner 2026-12-12)

While the file `site/maintenance/ON` exists, ci.yml publishes THIS page to both
Pages projects instead of the real site: awana.kvbchurch.org (kvbcawana) and
cast.kvbchurch.org (kvbc-cast). Every address answers the one page (there is no
404.html, so Pages serves index.html for every path). `/api/*` still reaches the
sync Worker, which answers 503 `paused` while `PAUSED = "on"` in
worker/wrangler.toml (the deploy's own build check still works).

To turn everything back on:
1. Delete `site/maintenance/ON`.
2. Set `PAUSED = "off"` in worker/wrangler.toml.
3. Push to main. The next CI run publishes the real site and the Worker.
