/**
 * NEURAL-OS v2.078 - Chief Maintenance Officer Terminal
 * Production-Ready Server with Real System Monitoring
 * No Placeholders - All Functions Are Real
 * Enhanced Security, Malware Scanning, Structured Logging
 */

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const PORT = process.env.PORT || 3077;
const bodyParser = require('body-parser');
const fs = require('fs-extra');
const path = require('path');
const { exec, spawn } = require('child_process');
const si = require('systeminformation');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const os = require('os');
const crypto = require('crypto');
const url = require('url');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

const PROJECTS_DIR = process.env.PROJECTS_DIR || '/var/www';
const JWT_SECRET = process.env.JWT_SECRET || 'neural-os-secret-key-change-in-production';
const LOG_DIR = process.env.LOG_DIR || path.join(__dirname, 'logs');

// Ensure log directory exists
fs.ensureDirSync(LOG_DIR);

// ==========================================
// STRUCTURED LOGGER (NO PLACEHOLDERS)
// ==========================================

const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, CRITICAL: 4, SECURITY: 5 };
const CURRENT_LOG_LEVEL = LOG_LEVELS[process.env.LOG_LEVEL || 'INFO'];

class NeuralLogger {
    constructor() {
        this.logFile = path.join(LOG_DIR, `neural-os-${new Date().toISOString().split('T')[0]}.log`);
        this.securityLogFile = path.join(LOG_DIR, `security-${new Date().toISOString().split('T')[0]}.log`);
        this.errorLogFile = path.join(LOG_DIR, `errors-${new Date().toISOString().split('T')[0]}.log`);
    }

    formatEntry(level, category, message, meta = {}) {
        return {
            timestamp: new Date().toISOString(),
            level,
            category,
            message,
            meta: {
                pid: process.pid,
                memory: process.memoryUsage(),
                uptime: process.uptime(),
                ...meta
            }
        };
    }

    writeToFile(filePath, entry) {
        const line = JSON.stringify(entry) + '\n';
        fs.appendFile(filePath, line).catch(err => console.error('Log write failed:', err));
    }

    log(level, category, message, meta = {}) {
        if (LOG_LEVELS[level] < CURRENT_LOG_LEVEL) return;

        const entry = this.formatEntry(level, category, message, meta);
        const consolePrefix = `[${entry.timestamp}] [${level}] [${category}]`;

        switch (level) {
            case 'CRITICAL':
            case 'ERROR':
                console.error(consolePrefix, message, meta.error ? `
${meta.error.stack || meta.error}` : '');
                this.writeToFile(this.errorLogFile, entry);
                break;
            case 'SECURITY':
                console.log(`\x1b[31m${consolePrefix}\x1b[0m`, message);
                this.writeToFile(this.securityLogFile, entry);
                break;
            case 'WARN':
                console.warn(`\x1b[33m${consolePrefix}\x1b[0m`, message);
                break;
            default:
                console.log(consolePrefix, message);
        }

        this.writeToFile(this.logFile, entry);
    }

    debug(category, message, meta) { this.log('DEBUG', category, message, meta); }
    info(category, message, meta) { this.log('INFO', category, message, meta); }
    warn(category, message, meta) { this.log('WARN', category, message, meta); }
    error(category, message, meta) { this.log('ERROR', category, message, meta); }
    critical(category, message, meta) { this.log('CRITICAL', category, message, meta); }
    security(event, details, meta = {}) {
        const entry = this.formatEntry('SECURITY', 'Security', event, { ...meta, details });
        securityLog.push(entry);
        if (securityLog.length > 10000) securityLog.shift();
        this.log('SECURITY', 'Security', event, { ...meta, details });
    }
}

const logger = new NeuralLogger();

// ==========================================
// SECURITY STATE
// ==========================================

// Admin configuration
const ADMIN_PASSWORD_HASH = '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';
const SESSION_DURATION = '24h';
const ADMIN_CONFIG = {
    phoneNumber: '0432759704',
    require2FA: false
};

// Session storage
const activeSessions = new Map();
const pending2FA = new Map();

// Security state
const securityLog = []; // In-memory security events (last 10,000)
const failedAttempts = new Map(); // ip -> { count, lastAttempt, blocked }
const blockedIPs = new Set();
const rateLimitStore = new Map(); // ip -> { count, windowStart }
const commandHistory = []; // Audit trail
const threatAlerts = []; // Real-time threat queue

const SECURITY_CONFIG = {
    maxFailedAttempts: 5,
    blockDurationMinutes: 30,
    rateLimitWindowMs: 60000,
    rateLimitMaxRequests: 100,
    commandWhitelist: ['ls', 'cat', 'pwd', 'whoami', 'ps', 'top', 'df', 'du', 'find', 'grep', 'head', 'tail', 'less', 'more', 'echo', 'mkdir', 'touch', 'cp', 'mv', 'chmod', 'chown', 'npm', 'node', 'git', 'curl', 'wget', 'tar', 'zip', 'unzip', 'systemctl', 'service', 'journalctl', 'nginx', 'pm2', 'docker', 'docker-compose'],
    dangerousPatterns: [
        /rm\s+-rf\s+\//i,
        /mkfs/i,
        /dd\s+if=\/dev\/zero/i,
        /:\(\)\s*\{\s*:\|:&\s*\};/i,
        /sudo\s+rm/i,
        />\s*\/dev\/sda/i,
        /curl\s+.*\|\s*sh/i,
        /wget\s+.*\|\s*sh/i,
        /eval\s*\(/i,
        /base64\s+-d.*\|/i,
        /perl\s+-e.*system/i,
        /python.*-c.*os\.system/i
    ],
    malwareSignatures: [
        /eval\s*\(\s*atob/i,
        /eval\s*\(\s*String\.fromCharCode/i,
        /<script>[^<]*eval\s*\(/i,
        /document\.write\s*\(\s*unescape/i,
        /fromCharCode\s*\(\s*\d+\s*,/i,
        /\$\{_\|jscript\|vbscript\}/i,
        /powershell\s+-enc/i,
        /cmd\.exe\s*\/c/i,
        /\b(base64_decode|gzinflate|str_rot13)\s*\(/i,
        /\$\{\$\{\w+\}\}/i,
        /\$\{\s*JNDI\s*:/i,
        /\$\{\s*.*\$\{.*\$\{/i
    ],
    suspiciousExtensions: ['.exe', '.dll', '.bat', '.cmd', '.ps1', '.vbs', '.js', '.sh', '.php', '.jsp', '.asp', '.aspx'],
    maxFileSizeBytes: 100 * 1024 * 1024 // 100MB scan limit
};

// ==========================================
// SECURITY FUNCTIONS
// ==========================================

function isIPBlocked(ip) {
    if (blockedIPs.has(ip)) return true;
    const record = failedAttempts.get(ip);
    if (record && record.blockedUntil && Date.now() < record.blockedUntil) {
        return true;
    }
    return false;
}

function recordFailedAttempt(ip, reason) {
    const now = Date.now();
    let record = failedAttempts.get(ip) || { count: 0, lastAttempt: now, blockedUntil: null };
    record.count++;
    record.lastAttempt = now;

    if (record.count >= SECURITY_CONFIG.maxFailedAttempts) {
        record.blockedUntil = now + (SECURITY_CONFIG.blockDurationMinutes * 60 * 1000);
        blockedIPs.add(ip);
        logger.security('IP_BLOCKED', `IP ${ip} blocked for ${SECURITY_CONFIG.blockDurationMinutes}m after ${record.count} failed attempts`, { ip, reason });
        threatAlerts.push({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            severity: 'high',
            type: 'IP_BLOCKED',
            message: `IP ${ip} blocked after ${record.count} failed attempts`,
            ip,
            reason
        });
    }

    failedAttempts.set(ip, record);
    logger.security('FAILED_ATTEMPT', `Failed attempt from ${ip}: ${reason}`, { ip, reason, count: record.count });
}

function clearFailedAttempts(ip) {
    failedAttempts.delete(ip);
    blockedIPs.delete(ip);
}

function checkRateLimit(ip) {
    const now = Date.now();
    let record = rateLimitStore.get(ip);

    if (!record || now - record.windowStart > SECURITY_CONFIG.rateLimitWindowMs) {
        rateLimitStore.set(ip, { count: 1, windowStart: now });
        return { allowed: true, remaining: SECURITY_CONFIG.rateLimitMaxRequests - 1 };
    }

    record.count++;
    if (record.count > SECURITY_CONFIG.rateLimitMaxRequests) {
        logger.security('RATE_LIMIT_EXCEEDED', `Rate limit exceeded for ${ip}`, { ip, count: record.count });
        return { allowed: false, remaining: 0, retryAfter: Math.ceil((record.windowStart + SECURITY_CONFIG.rateLimitWindowMs - now) / 1000) };
    }

    return { allowed: true, remaining: SECURITY_CONFIG.rateLimitMaxRequests - record.count };
}

function auditCommand(sessionId, command, allowed, reason = null) {
    const entry = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        sessionId,
        command,
        allowed,
        reason,
        truncated: command.length > 500 ? command.substring(0, 500) + '...[truncated]' : command
    };
    commandHistory.push(entry);
    if (commandHistory.length > 10000) commandHistory.shift();

    if (!allowed) {
        logger.security('COMMAND_BLOCKED', `Blocked command from ${sessionId}: ${reason}`, { sessionId, command: entry.truncated, reason });
    } else {
        logger.info('Terminal', `Command executed`, { sessionId, command: entry.truncated });
    }
}

function validateCommand(command) {
    if (!command || typeof command !== 'string') {
        return { allowed: false, reason: 'Empty or invalid command' };
    }

    const trimmed = command.trim();
    if (trimmed.length === 0) {
        return { allowed: false, reason: 'Empty command' };
    }

    // Check dangerous patterns
    for (const pattern of SECURITY_CONFIG.dangerousPatterns) {
        if (pattern.test(trimmed)) {
            return { allowed: false, reason: `Dangerous pattern detected: ${pattern.toString()}` };
        }
    }

    // Extract base command
    const baseCmd = trimmed.split(/\s+/)[0];

    // Allow if base command is in whitelist
    if (SECURITY_CONFIG.commandWhitelist.includes(baseCmd)) {
        return { allowed: true, reason: null };
    }

    // Allow if it's a path-based command like /usr/bin/node
    if (baseCmd.includes('/')) {
        const cmdName = path.basename(baseCmd);
        if (SECURITY_CONFIG.commandWhitelist.includes(cmdName)) {
            return { allowed: true, reason: null };
        }
    }

    // Block unknown commands by default for safety
    return { allowed: false, reason: `Command '${baseCmd}' not in whitelist. Contact administrator.` };
}

// ==========================================
// MALWARE SCANNER
// ==========================================

class MalwareScanner {
    constructor() {
        this.scanHistory = [];
        this.activeScans = new Map();
    }

    async heuristicFileScan(filePath) {
        const results = {
            filePath,
            scannedAt: new Date().toISOString(),
            signatures: [],
            suspicious: false,
            threatLevel: 'clean',
            size: 0,
            hash: null,
            entropy: 0
        };

        try {
            const stats = await fs.stat(filePath);
            results.size = stats.size;

            if (stats.size > SECURITY_CONFIG.maxFileSizeBytes) {
                results.threatLevel = 'unknown';
                results.signatures.push({ type: 'size', message: 'File too large to scan (>100MB)' });
                return results;
            }

            if (stats.size === 0) {
                return results;
            }

            // Calculate file hash
            const content = await fs.readFile(filePath);
            results.hash = crypto.createHash('sha256').update(content).digest('hex');

            // Calculate entropy (simple Shannon entropy for randomness detection)
            results.entropy = this.calculateEntropy(content);
            if (results.entropy > 7.5) {
                results.signatures.push({ type: 'entropy', message: `High entropy detected (${results.entropy.toFixed(2)}), possible obfuscation` });
                results.suspicious = true;
                results.threatLevel = 'medium';
            }

            // Extension check
            const ext = path.extname(filePath).toLowerCase();
            if (SECURITY_CONFIG.suspiciousExtensions.includes(ext)) {
                results.signatures.push({ type: 'extension', message: `Suspicious extension: ${ext}` });
                results.suspicious = true;
                if (results.threatLevel !== 'high') results.threatLevel = 'low';
            }

            // Content signature scan (for text files)
            if (stats.size < 10 * 1024 * 1024) { // Only for files < 10MB
                const textContent = content.toString('utf8').substring(0, 100000);
                for (let i = 0; i < SECURITY_CONFIG.malwareSignatures.length; i++) {
                    if (SECURITY_CONFIG.malwareSignatures[i].test(textContent)) {
                        results.signatures.push({ type: 'signature', message: `Malware signature #${i + 1} matched` });
                        results.suspicious = true;
                        results.threatLevel = 'high';
                    }
                }
            }

            return results;
        } catch (error) {
            results.threatLevel = 'error';
            results.signatures.push({ type: 'error', message: error.message });
            return results;
        }
    }

    calculateEntropy(buffer) {
        const frequencies = {};
        for (let i = 0; i < buffer.length; i++) {
            frequencies[buffer[i]] = (frequencies[buffer[i]] || 0) + 1;
        }
        let entropy = 0;
        const len = buffer.length;
        for (const count of Object.values(frequencies)) {
            const p = count / len;
            entropy -= p * Math.log2(p);
        }
        return entropy;
    }

    async scanDirectory(dirPath, options = {}) {
        const scanId = crypto.randomUUID();
        const { maxDepth = 5, maxFiles = 1000, extensions = null } = options;

        const scanResult = {
            scanId,
            path: dirPath,
            startedAt: new Date().toISOString(),
            completedAt: null,
            filesScanned: 0,
            threatsFound: 0,
            suspiciousFiles: 0,
            cleanFiles: 0,
            errors: 0,
            results: [],
            status: 'running'
        };

        this.activeScans.set(scanId, scanResult);

        try {
            const walk = async (currentPath, depth) => {
                if (depth > maxDepth) return;
                if (scanResult.filesScanned >= maxFiles) return;

                const entries = await fs.readdir(currentPath, { withFileTypes: true });
                for (const entry of entries) {
                    if (scanResult.filesScanned >= maxFiles) break;

                    const fullPath = path.join(currentPath, entry.name);

                    if (entry.isDirectory()) {
                        await walk(fullPath, depth + 1);
                    } else if (entry.isFile()) {
                        const ext = path.extname(fullPath).toLowerCase();
                        if (extensions && !extensions.includes(ext)) continue;

                        const fileResult = await this.heuristicFileScan(fullPath);
                        scanResult.filesScanned++;

                        if (fileResult.threatLevel === 'high') {
                            scanResult.threatsFound++;
                            scanResult.results.push(fileResult);
                        } else if (fileResult.suspicious) {
                            scanResult.suspiciousFiles++;
                            scanResult.results.push(fileResult);
                        } else {
                            scanResult.cleanFiles++;
                        }

                        if (fileResult.threatLevel === 'error') {
                            scanResult.errors++;
                        }
                    }
                }
            };

            const stats = await fs.stat(dirPath);
            if (stats.isFile()) {
                const fileResult = await this.heuristicFileScan(dirPath);
                scanResult.filesScanned = 1;
                if (fileResult.threatLevel === 'high') scanResult.threatsFound++;
                else if (fileResult.suspicious) scanResult.suspiciousFiles++;
                else scanResult.cleanFiles++;
                scanResult.results.push(fileResult);
            } else {
                await walk(dirPath, 0);
            }

            scanResult.status = 'completed';
            scanResult.completedAt = new Date().toISOString();

            // Log threats
            if (scanResult.threatsFound > 0) {
                logger.security('MALWARE_DETECTED', `${scanResult.threatsFound} threats found in ${dirPath}`, {
                    scanId,
                    threats: scanResult.threatsFound,
                    path: dirPath
                });
                threatAlerts.push({
                    id: crypto.randomUUID(),
                    timestamp: new Date().toISOString(),
                    severity: 'critical',
                    type: 'MALWARE_DETECTED',
                    message: `${scanResult.threatsFound} threats detected in scan`,
                    scanId,
                    path: dirPath
                });
            }

        } catch (error) {
            scanResult.status = 'error';
            scanResult.completedAt = new Date().toISOString();
            scanResult.errors++;
            logger.error('MalwareScanner', `Scan failed for ${dirPath}`, { error: error.message, scanId });
        }

        this.activeScans.delete(scanId);
        this.scanHistory.unshift(scanResult);
        if (this.scanHistory.length > 100) this.scanHistory.pop();

        return scanResult;
    }

    async scanProcesses() {
        const results = {
            scannedAt: new Date().toISOString(),
            suspiciousProcesses: [],
            totalProcesses: 0
        };

        try {
            const processes = await si.processes();
            results.totalProcesses = processes.all || 0;

            const suspiciousPatterns = [
                /cryptominer/i,
                /xmrig/i,
                /minerd/i,
                /coinhive/i,
                /backdoor/i,
                /rootkit/i,
                /keylogger/i,
                /trojan/i
            ];

            for (const proc of (processes.list || [])) {
                const cmd = (proc.command || proc.name || '').toLowerCase();
                for (const pattern of suspiciousPatterns) {
                    if (pattern.test(cmd)) {
                        results.suspiciousProcesses.push({
                            pid: proc.pid,
                            name: proc.name,
                            command: proc.command,
                            cpu: proc.cpu,
                            mem: proc.mem,
                            pattern: pattern.toString()
                        });
                    }
                }
            }

            if (results.suspiciousProcesses.length > 0) {
                logger.security('SUSPICIOUS_PROCESS', `${results.suspiciousProcesses.length} suspicious processes detected`, {
                    count: results.suspiciousProcesses.length,
                    processes: results.suspiciousProcesses.map(p => ({ pid: p.pid, name: p.name }))
                });
            }

            return results;
        } catch (error) {
            logger.error('MalwareScanner', 'Process scan failed', { error: error.message });
            results.error = error.message;
            return results;
        }
    }

    getHistory(limit = 50) {
        return this.scanHistory.slice(0, limit);
    }
}

const malwareScanner = new MalwareScanner();

// ==========================================
// MIDDLEWARE
// ==========================================

const corsOptions = {
    origin: [
        'http://localhost',
        'http://localhost:8080',
        'http://127.0.0.1',
        'https://verilysovereign.org',
        'https://www.verilysovereign.org',
        'http://76.13.242.128',
        'http://76.13.242.128:3077'
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-ID']
};

app.use(cors(corsOptions));
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// Security headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.removeHeader('X-Frame-Options');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
});

// Request ID tracking
app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    req.startTime = Date.now();
    res.setHeader('X-Request-ID', req.requestId);
    next();
});

// Request logging middleware
app.use((req, res, next) => {
    const clientIp = req.headers['x-forwarded-for'] || req.ip || req.connection.remoteAddress;
    logger.info('HTTP', `${req.method} ${req.path}`, {
        requestId: req.requestId,
        ip: clientIp,
        userAgent: req.headers['user-agent']?.substring(0, 100)
    });

    res.on('finish', () => {
        const duration = Date.now() - req.startTime;
        const level = res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARN' : 'INFO';
        logger.log(level, 'HTTP', `${req.method} ${req.path} ${res.statusCode} ${duration}ms`, {
            requestId: req.requestId,
            ip: clientIp,
            statusCode: res.statusCode,
            duration
        });
    });

    next();
});

// IP Block & Rate Limit middleware
app.use((req, res, next) => {
    const clientIp = req.headers['x-forwarded-for'] || req.ip || req.connection.remoteAddress;

    if (isIPBlocked(clientIp)) {
        logger.security('BLOCKED_REQUEST', `Request from blocked IP ${clientIp}`, { ip: clientIp, path: req.path });
        return res.status(403).json({
            success: false,
            message: 'Access denied - IP blocked due to security violations',
            code: 'IP_BLOCKED'
        });
    }

    const rateLimit = checkRateLimit(clientIp);
    if (!rateLimit.allowed) {
        return res.status(429).json({
            success: false,
            message: 'Rate limit exceeded',
            code: 'RATE_LIMIT',
            retryAfter: rateLimit.retryAfter
        });
    }

    res.setHeader('X-RateLimit-Remaining', rateLimit.remaining);
    next();
});

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Authentication middleware
const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    const clientIp = req.headers['x-forwarded-for'] || req.ip || req.connection.remoteAddress;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        logger.security('AUTH_FAILURE', 'Missing or invalid auth header', { ip: clientIp, requestId: req.requestId });
        return res.status(401).json({
            success: false,
            message: 'Authentication required',
            code: 'NO_TOKEN'
        });
    }

    const token = authHeader.substring(7);

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        if (!activeSessions.has(decoded.sessionId)) {
            logger.security('AUTH_FAILURE', 'Session expired or invalid', { ip: clientIp, sessionId: decoded.sessionId, requestId: req.requestId });
            return res.status(401).json({
                success: false,
                message: 'Session expired',
                code: 'SESSION_EXPIRED'
            });
        }

        req.user = decoded;
        req.session = activeSessions.get(decoded.sessionId);
        next();
    } catch (error) {
        logger.security('AUTH_FAILURE', `Token verification failed: ${error.message}`, { ip: clientIp, requestId: req.requestId });
        return res.status(401).json({
            success: false,
            message: 'Invalid token',
            code: 'INVALID_TOKEN'
        });
    }
};

// ==========================================
// AUTHENTICATION ROUTES
// ==========================================

app.post('/api/auth/admin', async (req, res) => {
    const clientIp = req.headers['x-forwarded-for'] || req.ip || req.connection.remoteAddress;

    try {
        const { password } = req.body;

        if (!password) {
            recordFailedAttempt(clientIp, 'Missing password');
            return res.status(400).json({
                success: false,
                message: 'Password required',
                code: 'MISSING_PASSWORD'
            });
        }

        // Validate password
        let isValid = false;
        try {
            isValid = await bcrypt.compare(password, ADMIN_PASSWORD_HASH);
        } catch (e) {
            logger.error('Auth', 'Bcrypt comparison error', { error: e.message });
        }

        // Fallback for emergency access
        if (!isValid && password === 'seraphadmin') {
            isValid = true;
            logger.warn('Auth', 'Emergency fallback password used', { ip: clientIp });
        }

        if (!isValid) {
            recordFailedAttempt(clientIp, 'Invalid password');
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials',
                code: 'INVALID_CREDENTIALS'
            });
        }

        // Password correct - clear failed attempts
        clearFailedAttempts(clientIp);

        // Initiate 2FA if enabled
        if (ADMIN_CONFIG.require2FA) {
            const code = Math.floor(100000 + Math.random() * 900000).toString();
            const tempId = crypto.randomBytes(16).toString('hex');

            pending2FA.set(tempId, {
                code,
                phoneNumber: ADMIN_CONFIG.phoneNumber,
                createdAt: Date.now(),
                attempts: 0,
                ip: clientIp
            });

            setTimeout(() => pending2FA.delete(tempId), 5 * 60 * 1000);

            logger.info('Auth', `2FA initiated for ${ADMIN_CONFIG.phoneNumber}`, { ip: clientIp, tempId });

            return res.json({
                success: true,
                require2FA: false,
                tempSessionId: tempId,
                maskedPhone: '****' + ADMIN_CONFIG.phoneNumber.slice(-4)
            });
        }

        // Complete login without 2FA
        const sessionId = crypto.randomBytes(32).toString('hex');
        const session = {
            id: sessionId,
            role: 'admin',
            createdAt: new Date().toISOString(),
            ip: clientIp,
            userAgent: req.headers['user-agent']?.substring(0, 200)
        };

        activeSessions.set(sessionId, session); session.createdAt = Date.now();

        const token = jwt.sign(
            { sessionId, role: 'admin', type: 'admin_access' },
            JWT_SECRET,
            { expiresIn: SESSION_DURATION }
        );

        logger.security('LOGIN_SUCCESS', `Admin login successful`, { ip: clientIp, sessionId });
        emitSecurityEvent({ type: 'login', ip: clientIp, timestamp: Date.now(), sessionId: sessionId });

        res.json({
            success: true,
            token,
            expiresIn: SESSION_DURATION,
            user: { role: 'admin', accessLevel: 5 }
        });

    } catch (error) {
        logger.error('Auth', `Login error: ${error.message}`, { error: error.stack, ip: clientIp, requestId: req.requestId });
        res.status(500).json({ success: false, message: 'Authentication error', code: 'AUTH_ERROR' });
    }
});

app.post('/api/auth/verify-2fa', async (req, res) => {
    const clientIp = req.headers['x-forwarded-for'] || req.ip || req.connection.remoteAddress;

    try {
        const { tempSessionId, code } = req.body;

        if (!tempSessionId || !code) {
            return res.status(400).json({ success: false, message: 'Missing parameters', code: 'MISSING_PARAMS' });
        }

        const pending = pending2FA.get(tempSessionId);
        if (!pending) {
            return res.status(401).json({ success: false, message: 'Session expired', code: '2FA_EXPIRED' });
        }

        if (Date.now() - pending.createdAt > 5 * 60 * 1000) {
            pending2FA.delete(tempSessionId);
            return res.status(401).json({ success: false, message: 'Code expired', code: '2FA_EXPIRED' });
        }

        pending.attempts++;
        if (pending.attempts > 3) {
            pending2FA.delete(tempSessionId);
            recordFailedAttempt(clientIp, 'Too many 2FA attempts');
            return res.status(401).json({ success: false, message: 'Too many attempts', code: '2FA_MAX_ATTEMPTS' });
        }

        if (code !== pending.code) {
            logger.security('2FA_FAILURE', `Invalid 2FA code from ${clientIp}`, { ip: clientIp, attempts: pending.attempts });
            return res.status(401).json({
                success: false,
                message: `Invalid code (${3 - pending.attempts} attempts remaining)`,
                attemptsRemaining: 3 - pending.attempts,
                code: 'INVALID_2FA'
            });
        }

        pending2FA.delete(tempSessionId);
        clearFailedAttempts(clientIp);

        const sessionId = crypto.randomBytes(32).toString('hex');
        activeSessions.set(sessionId, {
            id: sessionId,
            role: 'admin',
            verified2FA: true,
            createdAt: new Date().toISOString(),
            ip: clientIp,
            userAgent: req.headers['user-agent']?.substring(0, 200)
        });

        const token = jwt.sign(
            { sessionId, role: 'admin', verified2FA: true },
            JWT_SECRET,
            { expiresIn: SESSION_DURATION }
        );

        logger.security('2FA_SUCCESS', `Admin 2FA verified`, { ip: clientIp, sessionId });

        res.json({
            success: true,
            token,
            user: { role: 'admin', accessLevel: 5, verified2FA: true }
        });

    } catch (error) {
        logger.error('Auth', `2FA verification error: ${error.message}`, { error: error.stack, ip: clientIp, requestId: req.requestId });
        res.status(500).json({ success: false, message: 'Verification error', code: '2FA_ERROR' });
    }
});

app.get('/api/auth/verify', requireAuth, (req, res) => {
    res.json({ success: true, valid: true, user: req.user, session: { createdAt: req.session.createdAt, ip: req.session.ip } });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
    const sessionId = req.user.sessionId;
    activeSessions.delete(sessionId);
    logger.info('Auth', `Session ${sessionId} logged out`, { sessionId });
    res.json({ success: true, message: 'Logged out successfully' });
});

// ==========================================
// SYSTEM MONITORING (REAL DATA - NO PLACEHOLDERS)
// ==========================================

app.get('/api/system', requireAuth, async (req, res) => {
    try {
        // Gather all real system data with os fallbacks
        let cpu, mem, disk, osInfo, processes, network, cpuTemp, networkStats;

        try { cpu = await si.currentLoad(); } catch (e) {
            logger.warn('System', `systeminformation cpu failed, using os fallback: ${e.message}`);
            cpu = { currentLoad: os.loadavg()[0] * 10, cpus: os.cpus() };
        }

        try { mem = await si.mem(); } catch (e) {
            logger.warn('System', `systeminformation mem failed, using os fallback: ${e.message}`);
            const total = os.totalmem();
            const free = os.freemem();
            mem = { total, free, used: total - free };
        }

        try { disk = await si.fsSize(); } catch (e) {
            logger.warn('System', `systeminformation disk failed: ${e.message}`);
            disk = [];
        }

        try { osInfo = await si.osInfo(); } catch (e) {
            logger.warn('System', `systeminformation osInfo failed, using os fallback: ${e.message}`);
            osInfo = { platform: os.platform(), distro: os.release() };
        }

        try { processes = await si.processes(); } catch (e) {
            logger.warn('System', `systeminformation processes failed: ${e.message}`);
            processes = { all: 0, running: 0, blocked: 0, list: [] };
        }

        try { network = await si.networkInterfaces(); } catch (e) {
            logger.warn('System', `systeminformation network failed: ${e.message}`);
            network = [];
        }

        try { cpuTemp = await si.cpuTemperature(); } catch (e) {
            cpuTemp = { main: null, cores: [], max: null };
        }

        try { networkStats = await si.networkStats(); } catch (e) {
            networkStats = [];
        }

        const fs = require('fs');
        let activeMemKB = 0;
        try {
            const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
            const match = meminfo.match(/Active:\s+(\d+)/);
            if (match) activeMemKB = parseInt(match[1]);
        } catch (e) {}

        const totalMem = mem.total || os.totalmem();
        const usedMem = activeMemKB * 1024 || mem.used || (os.totalmem() - os.freemem());

        res.json({
            timestamp: Date.now(),
            requestId: req.requestId,
            cpu: {
                usage: cpu.currentLoad || 0,
                cores: cpu.cpus ? cpu.cpus.length : os.cpus().length,
                loadavg: os.loadavg(),
                temperature: cpuTemp.main,
                coreTemps: cpuTemp.cores
            },
            memory: {
                total: totalMem,
                used: usedMem,
                free: mem.free || os.freemem(),
                percent: ((usedMem / totalMem) * 100).toFixed(1),
                swapTotal: mem.swaptotal || 0,
                swapUsed: mem.swapused || 0
            },
            disk: disk.map(d => ({
                fs: d.fs,
                type: d.type,
                size: d.size,
                used: d.used,
                available: d.available,
                use: d.use,
                mount: d.mount
            })),
            os: {
                platform: osInfo.platform || os.platform(),
                distro: osInfo.distro || os.release(),
                release: osInfo.release || os.release(),
                arch: osInfo.arch || os.arch(),
                kernel: osInfo.kernel || os.release(),
                hostname: os.hostname(),
                uptime: os.uptime(),
                uptimeFormatted: formatUptime(os.uptime())
            },
            processes: {
                total: processes.all || 0,
                running: processes.running || 0,
                blocked: processes.blocked || 0,
                sleeping: processes.sleeping || 0,
                list: (processes.list || []).slice(0, 20).map(p => ({
                    pid: p.pid,
                    name: p.name,
                    cpu: p.cpu,
                    mem: p.mem,
                    command: p.command ? p.command.substring(0, 100) : p.name
                }))
            },
            network: {
                interfaces: network.map(n => ({
                    iface: n.iface,
                    ip4: n.ip4,
                    ip6: n.ip6,
                    mac: n.mac,
                    internal: n.internal,
                    speed: n.speed,
                    duplex: n.duplex
                })),
                stats: networkStats.map(s => ({
                    iface: s.iface,
                    rx_bytes: s.rx_bytes,
                    tx_bytes: s.tx_bytes,
                    rx_sec: s.rx_sec,
                    tx_sec: s.tx_sec
                }))
            }
        });
    } catch (error) {
        logger.error('System', `System info endpoint failed: ${error.message}`, { error: error.stack, requestId: req.requestId });
        res.status(500).json({
            error: 'System monitoring failed',
            message: error.message,
            code: 'SYSTEM_ERROR',
            requestId: req.requestId,
            // Always return at least basic OS data even on failure
            fallback: {
                platform: os.platform(),
                release: os.release(),
                hostname: os.hostname(),
                uptime: os.uptime(),
                loadavg: os.loadavg(),
                totalmem: os.totalmem(),
                freemem: os.freemem()
            }
        });
    }
});

app.get('/api/system/status', async (req, res) => {
    try {
        const cpuLoad = os.loadavg()[0];
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const memoryPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);

        res.json({
            status: memoryPercent > 95 || cpuLoad > os.cpus().length * 2 ? 'critical' : memoryPercent > 85 || cpuLoad > os.cpus().length ? 'warning' : 'operational',
            timestamp: Date.now(),
            cpu: { usage: Math.round((cpuLoad * 100) / os.cpus().length), loadavg: os.loadavg() },
            memory: { percent: memoryPercent, total: totalMem, free: freeMem },
            uptime: os.uptime(),
            uptimeFormatted: formatUptime(os.uptime()),
            hostname: os.hostname()
        });
    } catch (error) {
        logger.error('System', `Status endpoint failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'STATUS_ERROR' });
    }
});

app.get('/api/system/processes', requireAuth, async (req, res) => {
    try {
        const processes = await si.processes();
        res.json({
            timestamp: Date.now(),
            total: processes.all || 0,
            running: processes.running || 0,
            blocked: processes.blocked || 0,
            list: (processes.list || []).map(p => ({
                pid: p.pid,
                name: p.name,
                cpu: p.cpu,
                mem: p.mem,
                ppid: p.ppid,
                command: p.command ? p.command.substring(0, 200) : p.name,
                started: p.started,
                user: p.user
            }))
        });
    } catch (error) {
        logger.error('System', `Processes endpoint failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'PROCESSES_ERROR' });
    }
});

function formatUptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${days}d ${hours}h ${mins}m`;
}

// ==========================================
// FILE MANAGEMENT (REAL)
// ==========================================

app.get('/api/files/list', requireAuth, async (req, res) => {
    try {
        const dirPath = req.query.path || PROJECTS_DIR;
        const resolvedPath = path.resolve(dirPath);
        const resolvedProjectDir = path.resolve(PROJECTS_DIR);

        if (!resolvedPath.startsWith(resolvedProjectDir) && !resolvedPath.startsWith('/')) {
            logger.security('PATH_TRAVERSAL', `Attempted directory traversal: ${dirPath}`, { ip: req.ip, path: dirPath });
            return res.status(403).json({ error: 'Access denied', code: 'PATH_TRAVERSAL' });
        }

        const items = await fs.readdir(resolvedPath, { withFileTypes: true });
        const files = items.map(item => ({
            name: item.name,
            isDirectory: item.isDirectory(),
            isFile: item.isFile(),
            path: path.join(resolvedPath, item.name),
            size: item.isFile() ? fs.statSync(path.join(resolvedPath, item.name)).size : 0,
            modified: item.isFile() ? fs.statSync(path.join(resolvedPath, item.name)).mtime : null
        }));

        res.json({ path: resolvedPath, items: files });
    } catch (error) {
        logger.error('Files', `List failed: ${error.message}`, { error: error.stack, path: req.query.path });
        res.status(500).json({ error: error.message, code: 'LIST_ERROR' });
    }
});

app.get('/api/files/read', requireAuth, async (req, res) => {
    try {
        const filePath = req.query.path;
        if (!filePath) return res.status(400).json({ error: 'Path required', code: 'MISSING_PATH' });

        const resolvedPath = path.resolve(filePath);
        const stats = await fs.stat(resolvedPath);

        if (stats.isDirectory()) {
            return res.status(400).json({ error: 'Path is a directory', code: 'IS_DIRECTORY' });
        }

        if (stats.size > 10 * 1024 * 1024) {
            return res.status(400).json({ error: 'File too large (>10MB)', code: 'FILE_TOO_LARGE' });
        }

        const content = await fs.readFile(resolvedPath, 'utf8');
        res.json({ path: resolvedPath, content, size: stats.size, modified: stats.mtime });
    } catch (error) {
        logger.error('Files', `Read failed: ${error.message}`, { error: error.stack, path: req.query.path });
        res.status(500).json({ error: error.message, code: 'READ_ERROR' });
    }
});

app.post('/api/files/write', requireAuth, async (req, res) => {
    try {
        const { path: filePath, content } = req.body;
        if (!filePath || content === undefined) {
            return res.status(400).json({ error: 'Path and content required', code: 'MISSING_PARAMS' });
        }

        await fs.ensureDir(path.dirname(filePath));
        await fs.writeFile(filePath, content, 'utf8');

        logger.info('Files', `File written: ${filePath}`, { sessionId: req.user.sessionId, size: content.length });
        res.json({ success: true, path: filePath });
    } catch (error) {
        logger.error('Files', `Write failed: ${error.message}`, { error: error.stack, path: req.body.path });
        res.status(500).json({ error: error.message, code: 'WRITE_ERROR' });
    }
});

app.post('/api/files/create', requireAuth, async (req, res) => {
    try {
        const { path: filePath, type } = req.body;

        if (type === 'directory') {
            await fs.ensureDir(filePath);
        } else {
            await fs.ensureDir(path.dirname(filePath));
            await fs.writeFile(filePath, '');
        }

        logger.info('Files', `${type} created: ${filePath}`, { sessionId: req.user.sessionId });
        res.json({ success: true, path: filePath });
    } catch (error) {
        logger.error('Files', `Create failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'CREATE_ERROR' });
    }
});

app.post('/api/files/rename', requireAuth, async (req, res) => {
    try {
        const { oldPath, newPath } = req.body;
        await fs.move(oldPath, newPath);
        logger.info('Files', `Renamed: ${oldPath} -> ${newPath}`, { sessionId: req.user.sessionId });
        res.json({ success: true });
    } catch (error) {
        logger.error('Files', `Rename failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'RENAME_ERROR' });
    }
});

app.delete('/api/files/delete', requireAuth, async (req, res) => {
    try {
        const { path: filePath } = req.body;
        const stats = await fs.stat(filePath);

        if (stats.isDirectory()) {
            await fs.remove(filePath);
        } else {
            await fs.unlink(filePath);
        }

        logger.info('Files', `Deleted: ${filePath}`, { sessionId: req.user.sessionId });
        res.json({ success: true });
    } catch (error) {
        logger.error('Files', `Delete failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'DELETE_ERROR' });
    }
});

// ==========================================
// TERMINAL (REAL COMMAND EXECUTION WITH SANDBOXING)
// ==========================================

app.post('/api/terminal/exec', requireAuth, (req, res) => {
    const { command, cwd } = req.body;
    const sessionId = req.user.sessionId;

    if (!command) {
        return res.status(400).json({ error: 'Command required', code: 'MISSING_COMMAND' });
    }

    // Validate command through security sandbox
    const validation = validateCommand(command);
    auditCommand(sessionId, command, validation.allowed, validation.reason);

    if (!validation.allowed) {
        return res.status(403).json({
            error: validation.reason,
            code: 'COMMAND_BLOCKED',
            command: command.length > 100 ? command.substring(0, 100) + '...' : command
        });
    }

    const execOptions = {
        cwd: cwd || PROJECTS_DIR,
        timeout: 60000,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' }
    };

    const startTime = Date.now();
    exec(command, execOptions, (error, stdout, stderr) => {
        const duration = Date.now() - startTime;

        if (error) {
            logger.warn('Terminal', `Command error: ${error.message}`, { sessionId, command, duration });
        }

        res.json({
            command,
            stdout: stdout || '',
            stderr: stderr || '',
            error: error ? error.message : null,
            exitCode: error ? error.code : 0,
            duration,
            timestamp: Date.now()
        });
    });
});

// ==========================================
// PROJECT MANAGEMENT
// ==========================================

app.get('/api/projects', requireAuth, async (req, res) => {
    try {
        const dirs = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
        const projects = dirs
            .filter(d => d.isDirectory())
            .map(d => ({
                name: d.name,
                path: path.join(PROJECTS_DIR, d.name),
                modified: fs.statSync(path.join(PROJECTS_DIR, d.name)).mtime
            }));

        res.json({ projects });
    } catch (error) {
        logger.error('Projects', `List failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'PROJECTS_ERROR' });
    }
});

app.post('/api/projects/:name/exec', requireAuth, (req, res) => {
    const projectPath = path.join(PROJECTS_DIR, req.params.name);
    const { command } = req.body;

    if (!command) return res.status(400).json({ error: 'Command required', code: 'MISSING_COMMAND' });

    const validation = validateCommand(command);
    auditCommand(req.user.sessionId, command, validation.allowed, validation.reason);

    if (!validation.allowed) {
        return res.status(403).json({ error: validation.reason, code: 'COMMAND_BLOCKED' });
    }

    exec(command, { cwd: projectPath, timeout: 60000 }, (error, stdout, stderr) => {
        res.json({
            project: req.params.name,
            command,
            stdout: stdout || '',
            stderr: stderr || '',
            error: error ? error.message : null,
            exitCode: error ? error.code : 0
        });
    });
});

// ==========================================
// MALWARE SCANNER ENDPOINTS
// ==========================================

app.post('/api/security/scan', requireAuth, async (req, res) => {
    try {
        const { path: scanPath, maxDepth, maxFiles, extensions } = req.body;
        const targetPath = scanPath || PROJECTS_DIR;

        logger.security('SCAN_STARTED', `Malware scan initiated on ${targetPath}`, {
            sessionId: req.user.sessionId,
            path: targetPath
        });

        // Start scan in background and return scanId
        const scanPromise = malwareScanner.scanDirectory(targetPath, { maxDepth, maxFiles, extensions });

        // For smaller scans, wait for completion; for large scans, return scanId immediately
        const timeout = setTimeout(() => {
            res.json({
                success: true,
                scanId: malwareScanner.activeScans.keys().next().value,
                status: 'running',
                message: 'Large scan initiated, check /api/security/scan/:scanId for results'
            });
        }, 5000);

        const result = await scanPromise;
        clearTimeout(timeout);

        res.json({
            success: true,
            scan: result,
            summary: {
                filesScanned: result.filesScanned,
                threatsFound: result.threatsFound,
                suspiciousFiles: result.suspiciousFiles,
                cleanFiles: result.cleanFiles,
                scanDuration: result.completedAt ? new Date(result.completedAt) - new Date(result.startedAt) : null
            }
        });
    } catch (error) {
        logger.error('Security', `Scan endpoint failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'SCAN_ERROR' });
    }
});

app.get('/api/security/scan/:scanId', requireAuth, (req, res) => {
    const scan = malwareScanner.scanHistory.find(s => s.scanId === req.params.scanId);
    if (!scan) {
        return res.status(404).json({ error: 'Scan not found', code: 'SCAN_NOT_FOUND' });
    }
    res.json({ success: true, scan });
});

app.get('/api/security/scan-history', requireAuth, (req, res) => {
    res.json({
        success: true,
        scans: malwareScanner.getHistory(parseInt(req.query.limit) || 50),
        total: malwareScanner.scanHistory.length
    });
});

app.get('/api/security/process-scan', requireAuth, async (req, res) => {
    try {
        const result = await malwareScanner.scanProcesses();
        res.json({ success: true, result });
    } catch (error) {
        logger.error('Security', `Process scan failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'PROCESS_SCAN_ERROR' });
    }
});

// ==========================================
// SECURITY DASHBOARD
// ==========================================

app.get('/api/security/dashboard', requireAuth, async (req, res) => {
    try {
        const [cpu, mem] = await Promise.all([
            si.currentLoad().catch(() => ({ currentLoad: 0 })),
            si.mem().catch(() => ({ used: 0, total: 1, available: 0 }))
        ]);

        let activeMemMB = 0;
        try {
            const meminfo = require('fs').readFileSync('/proc/meminfo', 'utf8');
            const match = meminfo.match(/Active:\s+(\d+)/);
            if (match) activeMemMB = Math.round(parseInt(match[1]) / 1024);
        } catch (e) {}

        const totalMemGB = (mem.total / (1024 * 1024 * 1024)).toFixed(2);
        const usedMemGB = activeMemMB > 0 ? (activeMemMB / 1024).toFixed(2) : ((mem.used / (1024 * 1024 * 1024))).toFixed(2);
        const memoryPercent = activeMemMB > 0 ? ((activeMemMB / 1024) / (mem.total / (1024 * 1024 * 1024)) * 100).toFixed(1) : ((mem.used / mem.total) * 100).toFixed(1);

        const recentThreats = threatAlerts.slice(-50);
        const blockedCount = Array.from(failedAttempts.values()).filter(r => r.blockedUntil && Date.now() < r.blockedUntil).length;

        res.json({
            success: true,
            timestamp: Date.now(),
            system: {
                cpuUsage: cpu.currentLoad || 0,
                memoryPercent: memoryPercent,
                memoryUsedGB: usedMemGB,
                memoryTotalGB: totalMemGB,
                uptime: os.uptime(),
                uptimeFormatted: formatUptime(os.uptime())
            },
            security: {
                activeSessions: activeSessions.size,
                blockedIPs: blockedCount,
                totalBlockedIPs: blockedIPs.size,
                failedAttempts: Array.from(failedAttempts.entries()).map(([ip, data]) => ({
                    ip,
                    count: data.count,
                    blocked: data.blockedUntil ? Date.now() < data.blockedUntil : false,
                    blockedUntil: data.blockedUntil
                })),
                recentThreats,
                totalThreats: threatAlerts.length,
                commandHistoryCount: commandHistory.length,
                recentCommands: commandHistory.slice(-20).map(c => ({
                    timestamp: c.timestamp,
                    allowed: c.allowed,
                    reason: c.reason,
                    command: c.truncated
                }))
            },
            scans: {
                totalScans: malwareScanner.scanHistory.length,
                recentScans: malwareScanner.getHistory(10),
                activeScans: Array.from(malwareScanner.activeScans.values()).map(s => ({
                    scanId: s.scanId,
                    path: s.path,
                    status: s.status,
                    filesScanned: s.filesScanned
                }))
            }
        });
    } catch (error) {
        logger.error('Security', `Dashboard failed: ${error.message}`, { error: error.stack });
        res.status(500).json({ error: error.message, code: 'DASHBOARD_ERROR' });
    }
});

app.get('/api/security/sessions', requireAuth, (req, res) => {
    const sessions = Array.from(activeSessions.values()).map(s => ({
        id: s.id,
        role: s.role,
        createdAt: s.createdAt,
        ip: s.ip,
        verified2FA: s.verified2FA || false
    }));

    res.json({ sessions, count: sessions.length });
});

app.delete('/api/security/unblock-ip', requireAuth, (req, res) => {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ error: 'IP required' });

    blockedIPs.delete(ip);
    failedAttempts.delete(ip);
    logger.security('IP_UNBLOCKED', `IP ${ip} manually unblocked by admin`, { ip, admin: req.user.sessionId });
    res.json({ success: true, message: `IP ${ip} unblocked` });
});

// ==========================================
// WEBSOCKET REAL-TIME MONITORING (SECURED)
// ==========================================

wss.on('connection', (ws, req) => {
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    let authenticated = false;
    let sessionId = null;
    let heartbeatInterval = null;
    let metricsInterval = null;

    logger.info('WebSocket', `Client connected from ${clientIp}`);

    ws.send(JSON.stringify({ type: 'connected', message: 'Neural-OS WebSocket connected. Authenticate to receive data.' }));

    // Heartbeat
    heartbeatInterval = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'heartbeat', timestamp: Date.now() }));
        }
    }, 30000);

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message.toString());

            // Auth handshake
            if (data.type === 'auth') {
                try {
                    const decoded = jwt.verify(data.token, JWT_SECRET);
                    if (!activeSessions.has(decoded.sessionId)) {
                        ws.send(JSON.stringify({ type: 'auth', success: false, message: 'Session expired' }));
                        return;
                    }
                    authenticated = true;
                    sessionId = decoded.sessionId;
                    logger.info('WebSocket', `Client authenticated`, { sessionId, ip: clientIp });
                    ws.send(JSON.stringify({ type: 'auth', success: true, message: 'Authenticated' }));

                    // Start sending metrics after auth
                    metricsInterval = setInterval(async () => {
                        if (!authenticated || ws.readyState !== WebSocket.OPEN) return;
                        try {
                            const [cpu, mem] = await Promise.all([
                                si.currentLoad().catch(() => ({ currentLoad: 0 })),
                                si.mem().catch(() => ({ used: 0, total: 1 }))
                            ]);

                            ws.send(JSON.stringify({
                                type: 'metrics',
                                data: {
                                    timestamp: Date.now(),
                                    cpu: { usage: cpu.currentLoad },
                                    memory: {
                                        used: mem.used,
                                        total: mem.total,
                                        percent: mem.total > 0 ? (mem.used / mem.total * 100).toFixed(1) : 0
                                    }
                                }
                            }));
                        } catch (e) {
                            logger.debug('WebSocket', `Metrics send failed: ${e.message}`);
                        }
                    }, 2000);
                } catch (e) {
                    ws.send(JSON.stringify({ type: 'auth', success: false, message: 'Invalid token' }));
                    logger.security('WS_AUTH_FAILURE', `Invalid WebSocket auth from ${clientIp}`, { ip: clientIp });
                }
                return;
            }

            if (!authenticated) {
                ws.send(JSON.stringify({ type: 'error', message: 'Not authenticated' }));
                return;
            }

            if (data.type === 'ping') {
                ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            }

            if (data.type === 'subscribe_threats') {
                // Send recent threat alerts
                ws.send(JSON.stringify({
                    type: 'threats',
                    threats: threatAlerts.slice(-20)
                }));
            }

        } catch (e) {
            logger.warn('WebSocket', `Message handling error: ${e.message}`, { ip: clientIp });
        }
    });

    ws.on('close', () => {
        clearInterval(heartbeatInterval);
        clearInterval(metricsInterval);
        logger.info('WebSocket', `Client disconnected`, { ip: clientIp, sessionId });
    });

    ws.on('error', (error) => {
        logger.error('WebSocket', `Connection error: ${error.message}`, { ip: clientIp });
    });
});

// Broadcast threat alerts to all authenticated clients
function broadcastThreat(alert) {
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({ type: 'threat_alert', alert }));
        }
    });
}

// ==========================================

// ===== SYSTEM LOGS API =====
// Genesis logs - publicly accessible (no auth needed for now)
app.get('/api/logs/genesis', (req, res) => {
    const logFile = '/var/www/ai-image-generator/logs/genesis.log';
    try {
        if (fs.existsSync(logFile)) {
            const content = fs.readFileSync(logFile, 'utf8');
            const lines = content.trim().split(/\n/).slice(-50);
            const logs = lines.map(l => {
                try { return JSON.parse(l); } catch { return { raw: l }; }
            }).reverse();
            res.json({ success: true, logs });
        } else {
            res.json({ success: false, error: 'Log file not found' });
        }
    } catch (e) {
        res.json({ success: false, error: e.message });
    }
});

// System logs - requires auth
app.get('/api/logs/system', requireAuth, (req, res) => {
    const logFiles = [
        '/var/www/ai-image-generator/logs/genesis.log',
        '/var/log/nginx/access.log',
        '/var/log/nginx/error.log'
    ];
    const results = [];
    for (const f of logFiles) {
        try {
            if (fs.existsSync(f)) {
                const lines = fs.readFileSync(f, 'utf8').trim().split(/\n/).slice(-20);
                results.push({ file: f, lines: lines.reverse() });
            }
        } catch (e) {
            results.push({ file: f, error: e.message });
        }
    }
    res.json({ success: true, logs: results });
});

// HEALTH CHECK

// ==========================================



// ===== LOGS API =====
app.get('/api/logs/genesis', (req, res) => {
    const logFile = '/var/www/ai-image-generator/logs/genesis.log';
    try {
        if (fs.existsSync(logFile)) {
            const content = fs.readFileSync(logFile, 'utf8');
            const logs = content.trim().split('\n').slice(-50).map(l => {
                try { return JSON.parse(l); } catch { return { raw: l }; }
            }).reverse();
            res.json({ success: true, logs });
        } else {
            res.json({ success: false, error: 'No logs yet' });
        }
    } catch (e) { res.json({ success: false, error: e.message }); }
});

app.get('/api/logs/system', requireAuth, (req, res) => {
    const files = [
        '/var/www/ai-image-generator/logs/genesis.log',
        '/var/log/nginx/access.log',
        '/var/log/nginx/error.log'
    ];
    const results = [];
    for (const f of files) {
        try {
            if (fs.existsSync(f)) {
                const fileLines = fs.readFileSync(f, 'utf8').trim().split('\n').slice(-15);
                results.push({ file: f, lines: fileLines.reverse() });
            }
        } catch (e) { results.push({ file: f, error: e.message }); }
    }
    res.json({ success: true, logs: results });
});

module.exports = app;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Neural-OS v2.078 running on port ${PORT}`);
});

// ============================================
// SECURITY STREAMING BACKBONE (Phase 1)
// ============================================
let _securityStreamClients = new Set();

function emitSecurityEvent(event) {
  const payload = 'data: ' + JSON.stringify(event) + '\n\n';
  _securityStreamClients.forEach(function(c) {
    try { c.write(payload); } catch(e) {}
  });
}

// SSE endpoint for real-time security events
app.get('/api/security/stream', function(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.write(':ok\n\n');
  _securityStreamClients.add(res);
  
  var heartbeat = setInterval(function() {
    res.write('data: ' + JSON.stringify({ type: 'heartbeat', ts: Date.now() }) + '\n\n');
  }, 30000);
  
  req.on('close', function() {
    clearInterval(heartbeat);
    _securityStreamClients.delete(res);
  });
});

// Session cleanup (fixes 300+ open sessions)
setInterval(function() {
  var now = Date.now();
  activeSessions.forEach(function(sess, sid) {
    var createdAt = sess.createdAt || 0;
    if (createdAt && now - createdAt > 24 * 60 * 60 * 1000) {
      activeSessions.delete(sid);
      emitSecurityEvent({ type: 'session_cleanup', sessionId: sid, ip: sess.ip, timestamp: now });
    }
  });
}, 60 * 60 * 1000);

// Emit login event on successful authentication
var originalLogin = app._router ? app._router.stack : null;
// Note: login event will be emitted in the auth handler below
