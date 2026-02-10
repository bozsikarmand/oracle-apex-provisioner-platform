#!/bin/bash
#
# Setup Static Files for Landing Page
# Copies static files to Tomcat ROOT webapp
#
set -euo pipefail

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${BLUE}[INFO]${NC} $(date '+%H:%M:%S') $*"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $(date '+%H:%M:%S') $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $(date '+%H:%M:%S') $*" >&2; }

# Log file
LOG_FILE="/var/log/setup-static-files.log"
exec > >(tee -a "$LOG_FILE") 2>&1

TOMCAT_ROOT="/opt/tomcat/webapps/ROOT"
STATIC_SRC="/opt/install/static"

log_info "Setting up static files for landing page..."

# Create ROOT webapp directory if it doesn't exist
mkdir -p "$TOMCAT_ROOT"

# Copy static files if they were uploaded
if [[ -d "$STATIC_SRC" ]]; then
    log_info "Copying static files from $STATIC_SRC..."
    cp -v "$STATIC_SRC"/* "$TOMCAT_ROOT/" 2>/dev/null || true
else
    log_info "No static files uploaded, creating defaults..."
fi

# Deploy landing page index.html (always overwrite - deploy_ords may leave a redirect stub)
log_info "Deploying landing page index.html..."
cat > "$TOMCAT_ROOT/index.html" << 'HTMLEOF'
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Portfolio</title>
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: system-ui, -apple-system, sans-serif;
            background: #0a0a0f;
            color: #e0e0e0;
            min-height: 100vh;
            line-height: 1.6;
        }
        .container { max-width: 1200px; margin: 0 auto; padding: 2rem; }
        header { text-align: center; padding: 3rem 0; border-bottom: 1px solid #1a1a2e; margin-bottom: 3rem; }
        h1 { font-size: 2rem; font-weight: 300; color: #fff; margin-bottom: 0.5rem; }
        .subtitle { color: #666; font-size: 1rem; }
        .portfolio-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 2rem; }
        .app-card { background: #12121a; border-radius: 12px; overflow: hidden; border: 1px solid #1a1a2e; transition: transform 0.2s, border-color 0.2s; }
        .app-card:hover { transform: translateY(-4px); border-color: #3b82f6; }
        .app-image { width: 100%; height: 180px; object-fit: cover; background: #1a1a2e; }
        .app-image-placeholder { width: 100%; height: 180px; background: linear-gradient(135deg, #1a1a2e 0%, #12121a 100%); display: flex; align-items: center; justify-content: center; color: #333; font-size: 3rem; }
        .app-content { padding: 1.5rem; }
        .app-name { font-size: 1.25rem; font-weight: 500; color: #fff; margin-bottom: 0.5rem; }
        .app-description { color: #888; font-size: 0.9rem; margin-bottom: 1rem; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
        .app-tags { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
        .tag { background: #1a1a2e; color: #3b82f6; padding: 0.25rem 0.75rem; border-radius: 999px; font-size: 0.75rem; }
        .app-link { display: inline-block; color: #3b82f6; text-decoration: none; font-size: 0.9rem; transition: color 0.2s; }
        .app-link:hover { color: #60a5fa; }
        .app-date { color: #444; font-size: 0.8rem; margin-top: 0.5rem; }
        .loading, .empty-state { text-align: center; padding: 4rem; color: #666; }
        .empty-state h2 { color: #888; font-weight: 400; margin-bottom: 0.5rem; }
        footer { text-align: center; padding: 3rem 0; margin-top: 3rem; border-top: 1px solid #1a1a2e; color: #444; font-size: 0.85rem; }
        footer a { color: #666; text-decoration: none; }
        footer a:hover { color: #888; }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <h1>Portfolio</h1>
            <p class="subtitle">Web Applications</p>
        </header>
        <main id="portfolio">
            <div class="loading">Loading applications...</div>
        </main>
        <footer>
            <p>&copy; 2025</p>
        </footer>
    </div>
    <script>
        const API_URL = '/api/apps';
        async function loadPortfolio() {
            const container = document.getElementById('portfolio');
            try {
                const response = await fetch(API_URL);
                if (!response.ok) throw new Error('API not available');
                const data = await response.json();
                const apps = data.items || [];
                if (apps.length === 0) {
                    container.innerHTML = '<div class="empty-state"><h2>No applications published yet</h2><p>Check back later for new projects.</p></div>';
                    return;
                }
                container.innerHTML = '<div class="portfolio-grid">' + apps.map(renderApp).join('') + '</div>';
            } catch (error) {
                console.error('Failed to load portfolio:', error);
                container.innerHTML = '<div class="empty-state"><h2>Portfolio</h2><p>Applications coming soon.</p></div>';
            }
        }
        function renderApp(app) {
            const tags = app.tags ? app.tags.split(',').map(t => '<span class="tag">' + t.trim() + '</span>').join('') : '';
            const date = app.published_date ? new Date(app.published_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short' }) : '';
            const image = app.image_url
                ? '<img src="' + escapeHtml(app.image_url) + '" alt="' + escapeHtml(app.app_name) + '" class="app-image" loading="lazy">'
                : '<div class="app-image-placeholder">' + getInitials(app.app_name) + '</div>';
            return '<article class="app-card">' + image + '<div class="app-content"><h2 class="app-name">' + escapeHtml(app.app_name) + '</h2>' +
                (app.app_description ? '<p class="app-description">' + escapeHtml(app.app_description) + '</p>' : '') +
                (tags ? '<div class="app-tags">' + tags + '</div>' : '') +
                (app.app_url ? '<a href="' + escapeHtml(app.app_url) + '" class="app-link" target="_blank">View Application &rarr;</a>' : '') +
                (date ? '<p class="app-date">' + date + '</p>' : '') + '</div></article>';
        }
        function escapeHtml(text) {
            if (!text) return '';
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }
        function getInitials(name) {
            if (!name) return '?';
            return name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
        }
        document.addEventListener('DOMContentLoaded', loadPortfolio);
    </script>
</body>
</html>
HTMLEOF

# Deploy blocked.html (always overwrite)
log_info "Deploying blocked.html..."
cat > "$TOMCAT_ROOT/blocked.html" << 'HTMLEOF'
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Access Restricted</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            background: #1a1a2e;
            color: #fff;
            min-height: 100vh;
            display: flex;
            justify-content: center;
            align-items: center;
            margin: 0;
        }
        .container { text-align: center; padding: 2rem; }
        h1 { color: #e94560; margin-bottom: 1rem; }
    </style>
</head>
<body>
    <div class="container">
        <h1>Access Restricted</h1>
    </div>
</body>
</html>
HTMLEOF

# Set ownership
chown -R tomcat:tomcat "$TOMCAT_ROOT"
chmod -R 755 "$TOMCAT_ROOT"

log_success "Static files setup complete!"
ls -la "$TOMCAT_ROOT/"
