// Website Logging Module for Neural-OS
const fs = require('fs');
const path = require('path');

const websiteLogs = [];
const MAX_LOGS = 10000;
const LOG_FILE = '/var/log/neural-os/website.log';

// Ensure log directory exists
function ensureLogDir() {
    const dir = path.dirname(LOG_FILE);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

// CORS middleware for website
function websiteCors(req, res, next) {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
}

function setupWebsiteLogging(app, validateSession, PASSWORD) {
    
    // Receive logs from website
    app.post('/api/website/logs', websiteCors, (req, res) => {
        try {
            const logs = req.body;
            if (!Array.isArray(logs)) {
                return res.status(400).json({ error: 'Expected array' });
            }

            const enriched = logs.map(log => ({
                ...log,
                serverTime: new Date().toISOString(),
                id: Math.random().toString(36).substr(2, 9),
                ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress
            }));

            websiteLogs.push(...enriched);
            
            if (websiteLogs.length > MAX_LOGS) {
                websiteLogs.splice(0, websiteLogs.length - MAX_LOGS);
            }

            // Persist to file
            try {
                ensureLogDir();
                const lines = enriched.map(l => JSON.stringify(l)).join('\n') + '\n';
                fs.appendFileSync(LOG_FILE, lines);
            } catch (e) {}

            res.json({ success: true, received: logs.length });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Get website logs (protected)
    app.get('/api/website/logs', (req, res) => {
        const auth = req.headers.authorization;
        const sessionId = req.cookies?.sessionId;
        const isAuth = (auth === 'Bearer ' + PASSWORD) || validateSession(sessionId);
        
        if (!isAuth) return res.status(401).json({ error: 'Unauthorized' });

        try {
            let filtered = [...websiteLogs];
            if (req.query.level) filtered = filtered.filter(l => l.level === req.query.level);
            if (req.query.type) filtered = filtered.filter(l => l.type === req.query.type);
            
            filtered.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            const limited = filtered.slice(0, parseInt(req.query.limit) || 100);
            
            res.json({ total: websiteLogs.length, logs: limited });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Get stats
    app.get('/api/website/stats', (req, res) => {
        const auth = req.headers.authorization;
        const sessionId = req.cookies?.sessionId;
        const isAuth = (auth === 'Bearer ' + PASSWORD) || validateSession(sessionId);
        
        if (!isAuth) return res.status(401).json({ error: 'Unauthorized' });

        const stats = {
            total: websiteLogs.length,
            byLevel: {},
            byType: {},
            last24h: websiteLogs.filter(l => 
                new Date(l.timestamp) > new Date(Date.now() - 24 * 60 * 60 * 1000)
            ).length
        };

        websiteLogs.forEach(log => {
            stats.byLevel[log.level] = (stats.byLevel[log.level] || 0) + 1;
            stats.byType[log.type] = (stats.byType[log.type] || 0) + 1;
        });

        res.json(stats);
    });

    // Clear logs
    app.delete('/api/website/logs', (req, res) => {
        const auth = req.headers.authorization;
        const sessionId = req.cookies?.sessionId;
        const isAuth = (auth === 'Bearer ' + PASSWORD) || validateSession(sessionId);
        
        if (!isAuth) return res.status(401).json({ error: 'Unauthorized' });

        websiteLogs.length = 0;
        try { fs.writeFileSync(LOG_FILE, ''); } catch (e) {}
        res.json({ success: true });
    });

    console.log('📊 Website logging endpoints ready');
}

module.exports = { setupWebsiteLogging };
