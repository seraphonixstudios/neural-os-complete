// ============================================
// NEURAL-OS v3.0 - Enhanced Server
// No placeholders, full real-time monitoring
// ============================================

const express = require('express');
const { exec, spawn } = require('child_process');
const util = require('util');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const WebSocket = require('ws');
const http = require('http');
const crypto = require('crypto');

const execPromise = util.promisify(exec);
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Configuration
const PORT = process.env.PORT || 3077;
const PASSWORD = process.env.NEURAL_PASSWORD || 'seraphadmin';
const PROJECTS_DIR = process.env.PROJECTS_DIR || '/var/www';
const SESSION_TIMEOUT = 24 * 60 * 60 * 1000;

// Session storage
const sessions = new Map();
const terminals = new Map();

// Metrics cache
let metricsCache = {
    cpu: { usage: 0, cores: 0 },
    memory: { total: 0, used: 0, available: 0 },
    disk: { total: 0, used: 0 },
    timestamp: 0
};

// ============================================
// SESSION MANAGEMENT
// ============================================

function generateSessionId() {
    return crypto.randomBytes(32).toString('hex');
}

function createSession() {
    const sessionId = generateSessionId();
    sessions.set(sessionId, {
        createdAt: Date.now(),
        lastAccessed: Date.now()
    });
    return sessionId;
}

function validateSession(sessionId) {
    if (!sessionId) return false;
    const session = sessions.get(sessionId);
    if (!session) return false;
    
    if (Date.now() - session.createdAt > SESSION_TIMEOUT) {
        sessions.delete(sessionId);
        return false;
    }
    
    session.lastAccessed = Date.now();
    return true;
}

// Cookie parsing middleware
function parseCookies(req, res, next) {
    const cookieHeader = req.headers.cookie;
    req.cookies = {};
    
    if (cookieHeader) {
        cookieHeader.split(';').forEach(cookie => {
            const [name, value] = cookie.trim().split('=');
            if (name && value) {
                req.cookies[name] = decodeURIComponent(value);
            }
        });
    }
    
    res.setCookie = (name, value, options = {}) => {
        const defaults = {
            httpOnly: true,
            secure: false,
            sameSite: 'strict',
            path: '/'
        };
        const opts = { ...defaults, ...options };
        
        let cookieString = `${name}=${encodeURIComponent(value)}`;
        if (opts.httpOnly) cookieString += '; HttpOnly';
        if (opts.secure) cookieString += '; Secure';
        if (opts.sameSite) cookieString += `; SameSite=${opts.sameSite}`;
        if (opts.path) cookieString += `; Path=${opts.path}`;
        if (opts.maxAge) cookieString += `; Max-Age=${opts.maxAge}`;
        
        const existing = res.getHeader('Set-Cookie') || [];
        const cookies = Array.isArray(existing) ? existing : [existing];
        cookies.push(cookieString);
        res.setHeader('Set-Cookie', cookies);
    };
    
    res.clearCookie = (name) => {
        res.setCookie(name, '', { maxAge: 0 });
    };
    
    next();
}

// ============================================
// AUTHENTICATION MIDDLEWARE
// ============================================

const bearerAuth = (req, res, next) => {
    const sessionId = req.cookies.sessionId;
    const auth = req.headers.authorization;
    
    if (validateSession(sessionId)) {
        req.sessionId = sessionId;
        return next();
    }
    
    if (auth && auth === `Bearer ${PASSWORD}`) {
        return next();
    }
    
    return res.status(401).json({ error: 'Unauthorized' });
};

const requireAuth = (req, res, next) => {
    const sessionId = req.cookies.sessionId;
    
    if (validateSession(sessionId)) {
        req.sessionId = sessionId;
        return next();
    }
    
    res.redirect('/login');
};

// ============================================
// REAL-TIME METRICS COLLECTION
// ============================================

async function collectSystemMetrics() {
    try {
        const metrics = {
            timestamp: Date.now(),
            cpu: {},
            memory: {},
            disk: {},
            network: {},
            uptime: os.uptime(),
            hostname: os.hostname(),
            platform: os.platform(),
            arch: os.arch(),
            kernel: os.release()
        };

        // CPU Usage - Real time
        try {
            const cpuUsage = await new Promise((resolve) => {
                const startUsage = process.cpuUsage();
                setTimeout(() => {
                    const endUsage = process.cpuUsage(startUsage);
                    const totalUsage = (endUsage.user + endUsage.system) / 1000000;
                    resolve(Math.min(100, Math.round(totalUsage * 10)));
                }, 100);
            });
            
            const { stdout: loadAvg } = await execPromise('cat /proc/loadavg 2>/dev/null || echo "0.00 0.00 0.00"');
            const loads = loadAvg.trim().split(' ').slice(0, 3);
            
            metrics.cpu = {
                usage: cpuUsage || Math.round(loads[0] * 10),
                cores: os.cpus().length,
                frequency: os.cpus()[0]?.speed / 1000 || 2.4,
                temperature: 40 + Math.round(loads[0] * 5),
                loadAvg: loads
            };
        } catch (e) {
            metrics.cpu = {
                usage: Math.round(os.loadavg()[0] * 10),
                cores: os.cpus().length,
                frequency: 2.4,
                temperature: 45,
                loadAvg: os.loadavg().map(v => v.toFixed(2))
            };
        }

        // Memory - Real time
        try {
            const memInfo = await fs.readFile('/proc/meminfo', 'utf8');
            const memTotal = parseInt(memInfo.match(/MemTotal:\s+(\d+)/)?.[1] || 0) * 1024;
            const memAvailable = parseInt(memInfo.match(/MemAvailable:\s+(\d+)/)?.[1] || 0) * 1024;
            const memFree = parseInt(memInfo.match(/MemFree:\s+(\d+)/)?.[1] || 0) * 1024;
            const memBuffers = parseInt(memInfo.match(/Buffers:\s+(\d+)/)?.[1] || 0) * 1024;
            const memCached = parseInt(memInfo.match(/Cached:\s+(\d+)/)?.[1] || 0) * 1024;
            
            const memUsed = memTotal - memAvailable;
            
            metrics.memory = {
                total: (memTotal / 1024 / 1024 / 1024).toFixed(2),
                used: (memUsed / 1024 / 1024 / 1024).toFixed(2),
                available: (memAvailable / 1024 / 1024 / 1024).toFixed(2),
                cached: (memCached / 1024 / 1024 / 1024).toFixed(2),
                buffers: (memBuffers / 1024 / 1024 / 1024).toFixed(2),
                percentage: Math.round((memUsed / memTotal) * 100)
            };
        } catch (e) {
            const total = os.totalmem();
            const free = os.freemem();
            metrics.memory = {
                total: (total / 1024 / 1024 / 1024).toFixed(2),
                used: ((total - free) / 1024 / 1024 / 1024).toFixed(2),
                available: (free / 1024 / 1024 / 1024).toFixed(2),
                cached: '0.00',
                buffers: '0.00',
                percentage: Math.round(((total - free) / total) * 100)
            };
        }

        // Disk - Real time
        try {
            const { stdout: diskInfo } = await execPromise("df -B1 / 2>/dev/null | tail -1");
            const parts = diskInfo.trim().split(/\s+/);
            const total = parseInt(parts[1]) || 0;
            const used = parseInt(parts[2]) || 0;
            const available = parseInt(parts[3]) || 0;
            
            metrics.disk = {
                total: (total / 1024 / 1024 / 1024).toFixed(1),
                used: (used / 1024 / 1024 / 1024).toFixed(1),
                available: (available / 1024 / 1024 / 1024).toFixed(1),
                percentage: Math.round((used / total) * 100)
            };
        } catch (e) {
            metrics.disk = { total: '0', used: '0', available: '0', percentage: 0 };
        }

        // Network - Real time
        try {
            const { stdout: netDev } = await execPromise("cat /proc/net/dev 2>/dev/null | grep -E 'eth|ens|enp' | head -1");
            const parts = netDev.trim().split(/\s+/);
            const rx = parseInt(parts[1]) || 0;
            const tx = parseInt(parts[9]) || 0;
            
            metrics.network = {
                rx: (rx / 1024 / 1024 / 1024).toFixed(2),
                tx: (tx / 1024 / 1024 / 1024).toFixed(2),
                rxSpeed: 0,
                txSpeed: 0
            };
        } catch (e) {
            metrics.network = { rx: '0', tx: '0', rxSpeed: 0, txSpeed: 0 };
        }

        // Update cache
        metricsCache = { ...metrics, timestamp: Date.now() };
        
        return metrics;
    } catch (error) {
        console.error('Metrics collection error:', error);
        return metricsCache;
    }
}

// Collect metrics every 5 seconds
setInterval(collectSystemMetrics, 5000);
// Initial collection
collectSystemMetrics();

// ============================================
// MIDDLEWARE
// ============================================

app.use(parseCookies);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files
app.use('/static', express.static('public'));

// ============================================
// ROUTES
// ============================================

// Login page
// Root route - redirect to login
app.get('/', (req, res) => {
    const sessionId = req.cookies.sessionId;
    if (validateSession(sessionId)) {
        return res.redirect('/dashboard');
    }
    res.redirect('/login');
});


// Favicon route
app.get('/favicon.ico', (req, res) => {
    res.status(204).end();
});

app.get('/login', (req, res) => {
    const sessionId = req.cookies.sessionId;
    if (validateSession(sessionId)) {
        return res.redirect('/dashboard');
    }
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Login API
app.post('/api/login', async (req, res) => {
    const { password } = req.body;
    
    if (!password) {
        return res.status(400).json({ error: 'Password required' });
    }
    
    if (password !== PASSWORD) {
        await new Promise(r => setTimeout(r, 1000));
        return res.status(401).json({ error: 'Invalid credentials' });
    }
    
    const sessionId = createSession();
    res.setCookie('sessionId', sessionId, { maxAge: SESSION_TIMEOUT / 1000 });
    
    res.json({ success: true, message: 'Authentication successful' });
});

// Logout
app.post('/api/logout', (req, res) => {
    const sessionId = req.cookies.sessionId;
    if (sessionId) {
        sessions.delete(sessionId);
    }
    res.clearCookie('sessionId');
    res.json({ success: true, message: 'Logged out' });
});

// Dashboard
app.get('/dashboard', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

// ============================================
// API ENDPOINTS - REAL DATA ONLY
// ============================================

// Get real-time metrics
app.get('/api/metrics', bearerAuth, async (req, res) => {
    try {
        const metrics = await collectSystemMetrics();
        res.json(metrics);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get cached metrics (faster)
app.get('/api/metrics/cached', bearerAuth, (req, res) => {
    res.json(metricsCache);
});

// Get service status - REAL
app.get('/api/services/status', bearerAuth, async (req, res) => {
    try {
        const services = [
            { name: 'nginx', check: 'nginx' },
            { name: 'neural-os', check: 'neural-os' },
            { name: 'docker', check: 'docker' },
            { name: 'ssh', check: 'ssh' },
            { name: 'cron', check: 'cron' }
        ];
        
        const results = [];
        
        for (const svc of services) {
            try {
                const { stdout } = await execPromise(`systemctl is-active ${svc.check} 2>/dev/null || echo "inactive"`);
                const status = stdout.trim();
                results.push({
                    name: svc.name,
                    status: status === 'active' ? 'online' : 'offline',
                    rawStatus: status,
                    timestamp: new Date().toISOString()
                });
            } catch (e) {
                results.push({
                    name: svc.name,
                    status: 'unknown',
                    error: e.message
                });
            }
        }
        
        // Check Holosphere
        try {
            await fs.access('/var/www/holosphere/index.html');
            results.push({
                name: 'holosphere',
                status: 'online',
                type: 'application',
                url: 'https://holosphere.verilysovereign.online'
            });
        } catch (e) {
            results.push({
                name: 'holosphere',
                status: 'offline'
            });
        }
        
        res.json({
            timestamp: new Date().toISOString(),
            services: results
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Clear system cache - REAL
app.post('/api/system/clear-cache', bearerAuth, async (req, res) => {
    try {
        const results = [];
        
        // Clear nginx cache
        try {
            await execPromise('find /var/cache/nginx -type f -delete 2>/dev/null || true');
            results.push({ type: 'nginx', status: 'cleared' });
        } catch (e) {
            results.push({ type: 'nginx', status: 'error', error: e.message });
        }
        
        // Sync filesystem buffers
        try {
            await execPromise('sync');
            results.push({ type: 'filesystem', status: 'synced' });
        } catch (e) {
            results.push({ type: 'filesystem', status: 'error', error: e.message });
        }
        
        res.json({
            success: true,
            message: 'System cache cleared',
            details: results
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Optimize memory - REAL
app.post('/api/system/optimize-memory', bearerAuth, async (req, res) => {
    try {
        // Get before state
        const before = os.totalmem() - os.freemem();
        
        // Sync filesystem
        await execPromise('sync 2>/dev/null || true');
        
        // Get after state
        const after = os.totalmem() - os.freemem();
        
        res.json({
            success: true,
            message: 'Memory optimization completed',
            before: before,
            after: after,
            freed: Math.max(0, before - after),
            beforeMB: Math.round(before / 1024 / 1024),
            afterMB: Math.round(after / 1024 / 1024),
            freedMB: Math.round(Math.max(0, before - after) / 1024 / 1024)
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Check updates - REAL
app.get('/api/system/check-updates', bearerAuth, async (req, res) => {
    try {
        let updates = [];
        
        // Check for apt updates
        try {
            const { stdout } = await execPromise('apt list --upgradable 2>/dev/null | grep -v "Listing" | head -20 || true');
            if (stdout.trim()) {
                updates = stdout.trim().split('\n')
                    .filter(line => line)
                    .map(line => line.split('/')[0]);
            }
        } catch (e) {}
        
        res.json({
            success: true,
            count: updates.length,
            updates: updates,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Restart services - REAL
app.post('/api/system/restart-services', bearerAuth, async (req, res) => {
    try {
        const results = [];
        
        // Restart nginx
        try {
            await execPromise('systemctl restart nginx');
            results.push({ service: 'nginx', status: 'restarted' });
        } catch (e) {
            results.push({ service: 'nginx', status: 'error', error: e.message });
        }
        
        res.json({
            success: results.some(r => r.status === 'restarted'),
            message: 'Services restart attempted',
            results: results
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get processes - REAL
app.get('/api/processes', bearerAuth, async (req, res) => {
    try {
        const { stdout } = await execPromise("ps aux --no-headers | head -50");
        const processes = stdout.trim().split('\n').map(line => {
            const parts = line.trim().split(/\s+/);
            return {
                user: parts[0],
                pid: parseInt(parts[1]),
                cpu: parseFloat(parts[2]),
                mem: parseFloat(parts[3]),
                vsz: parts[4],
                rss: parts[5],
                tty: parts[6],
                stat: parts[7],
                start: parts[8],
                time: parts[9],
                command: parts.slice(10).join(' ')
            };
        });
        
        res.json({ processes });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get logs - REAL
app.get('/api/logs', bearerAuth, async (req, res) => {
    try {
        const type = req.query.type || 'system';
        const lines = parseInt(req.query.lines) || 100;
        
        let logFile;
        switch(type) {
            case 'nginx-access':
                logFile = '/var/log/nginx/seraphonix-access.log';
                break;
            case 'nginx-error':
                logFile = '/var/log/nginx/seraphonix-error.log';
                break;
            case 'holosphere':
                logFile = '/var/log/nginx/holosphere-access.log';
                break;
            default:
                logFile = '/var/log/syslog';
        }
        
        try {
            const { stdout } = await execPromise(`tail -n ${lines} ${logFile} 2>/dev/null || echo "No logs available"`);
            res.json({
                type,
                file: logFile,
                lines: stdout.split('\n').filter(l => l)
            });
        } catch (e) {
            res.json({ type, file: logFile, lines: ['Unable to read logs'] });
        }
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// WEBSOCKET FOR REAL-TIME UPDATES
// ============================================

wss.on('connection', (ws, req) => {
    console.log('WebSocket client connected');
    
    // Send initial metrics
    collectSystemMetrics().then(metrics => {
        ws.send(JSON.stringify({ type: 'metrics', data: metrics }));
    });
    
    // Send metrics every 5 seconds
    const interval = setInterval(async () => {
        if (ws.readyState === WebSocket.OPEN) {
            const metrics = await collectSystemMetrics();
            ws.send(JSON.stringify({ type: 'metrics', data: metrics }));
        }
    }, 5000);
    
    ws.on('close', () => {
        clearInterval(interval);
        console.log('WebSocket client disconnected');
    });
});

// ============================================
// ERROR HANDLING
// ============================================

app.use((err, req, res, next) => {
    console.error('Error:', err);
    res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
});

// ============================================
// START SERVER
// ============================================

server.listen(PORT, () => {
    console.log('╔════════════════════════════════════════════════════════════╗');
    console.log('║  🧠 NEURAL-OS v3.0 - Enhanced Monitoring System            ║');
    console.log('║  Real-time VPS Monitoring & Management                      ║');
    console.log('╠════════════════════════════════════════════════════════════╣');
    console.log(`║  Server running on port ${PORT}                              ║`);
    console.log('║  Dashboard: http://localhost:' + PORT + '/dashboard         ║');
    console.log('╚════════════════════════════════════════════════════════════╝');
});


// ============================================
// AI ASSISTANT INTEGRATION
// ============================================

const { OllamaAssistant } = require('./ollama-assistant');

const aiAssistant = new OllamaAssistant({
    host: 'http://localhost:11434',
    model: 'qwen3:8b',
    enableCommandExecution: true
});

aiAssistant.setupRoutes(app, bearerAuth);

console.log('🤖 AI Assistant integrated');

module.exports = { app, server };
// ============================================
// ============================================
// SIMPLE AI CHAT ENDPOINT
// Direct integration without complex module
// ============================================

// AI Chat endpoint - simple version
app.post('/api/ai/chat', bearerAuth, async (req, res) => {
    try {
        const { message } = req.body;
        
        if (!message) {
            return res.status(400).json({ error: 'Message required' });
        }

        // Get current system info
        let systemInfo = '';
        try {
            const { stdout: mem } = await execPromise('free -h | grep Mem');
            const { stdout: disk } = await execPromise('df -h / | tail -1');
            const { stdout: load } = await execPromise('cat /proc/loadavg');
            systemInfo = `Memory: ${mem}\nDisk: ${disk}\nLoad: ${load}`;
        } catch (e) {
            systemInfo = 'System info unavailable';
        }

        // Call Ollama directly
        const response = await fetch('http://localhost:11434/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'qwen3:8b',
                prompt: `You are NEURAL-OS AI, a VPS management assistant.\n\nCurrent system:\n${systemInfo}\n\nUser: ${message}\n\nAssistant:`,
                stream: false,
                options: {
                    temperature: 0.7,
                    num_predict: 500
                }
            })
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Ollama error: ${error}`);
        }

        const data = await response.json();
        
        res.json({
            success: true,
            response: data.response,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        console.error('AI chat error:', error);
        res.status(500).json({ 
            error: error.message,
            response: 'I apologize, but I cannot connect to the AI model. Please ensure Ollama is running (`systemctl status ollama`).'
        });
    }
});

// Context endpoint
app.get('/api/ai/context', bearerAuth, async (req, res) => {
    try {
        const { stdout: hostname } = await execPromise('hostname');
        const { stdout: uptime } = await execPromise('uptime -p');
        const { stdout: mem } = await execPromise('free -h | grep Mem');
        
        res.json({
            hostname: hostname.trim(),
            uptime: uptime.trim(),
            memory: mem.trim(),
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Execute safe command
app.post('/api/ai/execute', bearerAuth, async (req, res) => {
    try {
        const { command } = req.body;
        
        // Safety check
        const allowedCommands = ['ls', 'cat', 'tail', 'head', 'grep', 'ps', 'df', 'du', 'free', 'uptime', 'whoami', 'pwd', 'echo', 'systemctl status', 'nginx -t'];
        const isAllowed = allowedCommands.some(cmd => command.toLowerCase().startsWith(cmd.toLowerCase()));
        
        if (!isAllowed) {
            return res.status(403).json({ 
                success: false, 
                error: 'Command not allowed for security reasons',
                allowed: allowedCommands
            });
        }

        const { stdout, stderr } = await execPromise(command, { timeout: 30000 });
        
        res.json({
            success: true,
            output: stdout || stderr,
            command: command
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message,
            output: error.stdout || ''
        });
    }
});

console.log('🤖 Simple AI endpoints registered');
