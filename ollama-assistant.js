// ============================================
// OLLAMA AI ASSISTANT MODULE
// Integrated AI for Neural-OS v3.0
// Manages VPS projects and provides intelligent assistance
// ============================================

const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

class OllamaAssistant {
    constructor(config = {}) {
        this.config = {
            host: config.host || 'http://localhost:11434',
            model: config.model || 'llama3.2',
            systemPrompt: config.systemPrompt || this.getDefaultSystemPrompt(),
            maxContextLength: config.maxContextLength || 10,
            enableCommandExecution: config.enableCommandExecution !== false,
            allowedCommands: config.allowedCommands || [
                'ls', 'cat', 'tail', 'head', 'grep', 'ps', 'top', 'htop',
                'df', 'du', 'free', 'uptime', 'whoami', 'pwd', 'echo',
                'systemctl status', 'nginx -t', 'netstat', 'ss'
            ],
            ...config
        };
        
        this.conversationHistory = [];
        this.vpsContext = {};
        this.projects = [];
    }

    getDefaultSystemPrompt() {
        return `You are NEURAL-OS AI, an intelligent VPS management assistant. You help manage the VPS at 76.13.242.128 which hosts:

PROJECTS:
- Holosphere (3D avatar system) at /var/www/holosphere
- Seraphonix Website at /var/www/seraphonix  
- AI Generator at /var/www/ai-generator
- Neural-OS Dashboard (this system)

SERVICES:
- nginx (web server)
- docker (containers)
- ssh (remote access)
- neural-os (this dashboard)

CAPABILITIES:
1. Monitor system health and provide recommendations
2. Analyze logs and identify issues
3. Suggest optimizations for the VPS
4. Help troubleshoot problems
5. Explain system metrics
6. Generate bash scripts for automation
7. Manage projects (view status, restart, update)

RULES:
- Always be concise and technical
- When suggesting commands, explain what they do
- If you don't know something, say so
- Never execute dangerous commands without confirmation
- Use markdown for code blocks
- Monitor CPU, memory, disk usage trends

You have access to real-time system metrics and can execute safe read-only commands.`;
    }

    // ============================================
    // CORE OLLAMA API
    // ============================================

    async chat(userMessage, context = {}) {
        try {
            // Update VPS context before each chat
            await this.updateVPSContext();
            
            // Build conversation
            const messages = this.buildMessages(userMessage);
            
            // Call Ollama
            const response = await fetch(`${this.config.host}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: this.config.model,
                    messages: messages,
                    stream: false,
                    options: {
                        temperature: 0.7,
                        num_predict: 1000
                    }
                })
            });

            if (!response.ok) {
                const error = await response.text();
                throw new Error(`Ollama error: ${error}`);
            }

            const data = await response.json();
            const aiResponse = data.message.content;

            // Store in history
            this.conversationHistory.push(
                { role: 'user', content: userMessage },
                { role: 'assistant', content: aiResponse }
            );

            // Trim history to prevent context overflow
            if (this.conversationHistory.length > this.config.maxContextLength * 2) {
                this.conversationHistory = this.conversationHistory.slice(-this.config.maxContextLength * 2);
            }

            // Check if response contains command suggestions
            const commands = this.extractCommands(aiResponse);
            
            return {
                success: true,
                response: aiResponse,
                commands: commands,
                context: this.vpsContext
            };

        } catch (error) {
            console.error('Ollama chat error:', error);
            return {
                success: false,
                error: error.message,
                response: 'I apologize, but I cannot connect to the AI model. Please ensure Ollama is running (`ollama serve`).'
            };
        }
    }

    buildMessages(userMessage) {
        const messages = [
            {
                role: 'system',
                content: `${this.config.systemPrompt}\n\nCURRENT VPS CONTEXT:\n${this.formatVPSContext()}`
            }
        ];

        // Add conversation history
        messages.push(...this.conversationHistory);

        // Add current message
        messages.push({
            role: 'user',
            content: userMessage
        });

        return messages;
    }

    // ============================================
    // VPS CONTEXT & MONITORING
    // ============================================

    async updateVPSContext() {
        try {
            // Get system metrics
            const { stdout: memInfo } = await execPromise('free -h');
            const { stdout: diskInfo } = await execPromise('df -h /');
            const { stdout: loadAvg } = await execPromise('cat /proc/loadavg');
            const { stdout: uptime } = await execPromise('uptime -p');
            
            // Get service statuses
            const services = {};
            for (const svc of ['nginx', 'docker', 'neural-os']) {
                try {
                    const { stdout } = await execPromise(`systemctl is-active ${svc}`);
                    services[svc] = stdout.trim();
                } catch (e) {
                    services[svc] = 'inactive';
                }
            }

            // Get project statuses
            const projects = [
                { name: 'Holosphere', path: '/var/www/holosphere', exists: false },
                { name: 'Seraphonix', path: '/var/www/seraphonix', exists: false },
                { name: 'AI-Generator', path: '/var/www/ai-generator', exists: false }
            ];

            for (const proj of projects) {
                try {
                    await execPromise(`test -d ${proj.path}`);
                    proj.exists = true;
                } catch (e) {
                    proj.exists = false;
                }
            }

            this.vpsContext = {
                timestamp: new Date().toISOString(),
                memory: memInfo.split('\n')[1],
                disk: diskInfo.split('\n')[1],
                loadAvg: loadAvg,
                uptime: uptime,
                services: services,
                projects: projects
            };

        } catch (error) {
            console.error('Failed to update VPS context:', error);
            this.vpsContext = { error: 'Unable to fetch context' };
        }
    }

    formatVPSContext() {
        if (!this.vpsContext.timestamp) return 'Context not available';
        
        return `
Time: ${this.vpsContext.timestamp}
Uptime: ${this.vpsContext.uptime}
Load: ${this.vpsContext.loadAvg}
Memory: ${this.vpsContext.memory}
Disk: ${this.vpsContext.disk}
Services: ${JSON.stringify(this.vpsContext.services, null, 2)}
Projects: ${this.vpsContext.projects?.map(p => `${p.name}: ${p.exists ? '✓' : '✗'}`).join(', ')}
`;
    }

    // ============================================
    // COMMAND EXECUTION
    // ============================================

    extractCommands(response) {
        const commands = [];
        const codeBlockRegex = /```bash\n([\s\S]*?)```/g;
        const inlineCodeRegex = /`([^`]+)`/g;

        let match;
        while ((match = codeBlockRegex.exec(response)) !== null) {
            commands.push({
                type: 'block',
                command: match[1].trim(),
                safe: this.isCommandSafe(match[1].trim())
            });
        }

        return commands;
    }

    isCommandSafe(command) {
        const lowerCmd = command.toLowerCase();
        
        // Check against allowed commands
        for (const allowed of this.config.allowedCommands) {
            if (lowerCmd.startsWith(allowed.toLowerCase())) {
                return true;
            }
        }

        // Block dangerous commands
        const dangerous = [
            'rm', 'dd', 'mkfs', 'format', 'shutdown', 'reboot',
            'halt', 'poweroff', 'init', 'killall', 'pkill -9',
            '> /dev', 'mkfs.', 'fdisk', 'parted'
        ];

        for (const danger of dangerous) {
            if (lowerCmd.includes(danger)) {
                return false;
            }
        }

        return false; // Default to unsafe
    }

    async executeCommand(command) {
        if (!this.isCommandSafe(command)) {
            return {
                success: false,
                error: 'Command not allowed for security reasons',
                output: null
            };
        }

        try {
            const { stdout, stderr } = await execPromise(command, { timeout: 30000 });
            return {
                success: true,
                output: stdout || stderr,
                error: null
            };
        } catch (error) {
            return {
                success: false,
                output: error.stdout || '',
                error: error.message
            };
        }
    }

    // ============================================
    // PROJECT MANAGEMENT
    // ============================================

    async getProjectStatus(projectName) {
        const projectPaths = {
            'holosphere': '/var/www/holosphere',
            'seraphonix': '/var/www/seraphonix',
            'ai-generator': '/var/www/ai-generator',
            'neural-os': '/opt/neural-os'
        };

        const path = projectPaths[projectName.toLowerCase()];
        if (!path) {
            return { error: 'Unknown project' };
        }

        try {
            // Check if directory exists
            await execPromise(`test -d ${path}`);

            // Get project info
            const { stdout: size } = await execPromise(`du -sh ${path} 2>/dev/null | cut -f1`);
            const { stdout: files } = await execPromise(`find ${path} -type f 2>/dev/null | wc -l`);
            const { stdout: lastModified } = await execPromise(`stat -c %y ${path} 2>/dev/null | head -1`);

            // Check if it's a git repo
            let gitStatus = 'not a git repo';
            try {
                const { stdout: git } = await execPromise(`cd ${path} && git status --short 2>/dev/null | wc -l`);
                gitStatus = git.trim() === '0' ? 'clean' : `${git.trim()} modified files`;
            } catch (e) {}

            return {
                name: projectName,
                path: path,
                exists: true,
                size: size.trim(),
                files: files.trim(),
                lastModified: lastModified.trim(),
                gitStatus: gitStatus
            };

        } catch (error) {
            return {
                name: projectName,
                path: path,
                exists: false,
                error: error.message
            };
        }
    }

    async listProjects() {
        const projects = ['holosphere', 'seraphonix', 'ai-generator', 'neural-os'];
        const results = [];

        for (const project of projects) {
            results.push(await this.getProjectStatus(project));
        }

        return results;
    }

    async restartProject(projectName) {
        const restartCommands = {
            'holosphere': 'systemctl restart nginx',
            'seraphonix': 'systemctl restart nginx',
            'ai-generator': 'systemctl restart ai-generator || pm2 restart ai-generator',
            'neural-os': 'systemctl restart neural-os'
        };

        const command = restartCommands[projectName.toLowerCase()];
        if (!command) {
            return { success: false, error: 'Unknown project' };
        }

        return await this.executeCommand(command);
    }

    // ============================================
    // API ENDPOINTS SETUP
    // ============================================

    setupRoutes(app, bearerAuth) {
        // Chat endpoint
        app.post('/api/ai/chat', bearerAuth, async (req, res) => {
            try {
                const { message, execute } = req.body;
                
                if (!message) {
                    return res.status(400).json({ error: 'Message required' });
                }

                const result = await this.chat(message);

                // If execute flag is set and there are safe commands, execute them
                if (execute && result.commands && result.commands.length > 0) {
                    const safeCommands = result.commands.filter(cmd => cmd.safe);
                    if (safeCommands.length > 0) {
                        const executionResults = [];
                        for (const cmd of safeCommands) {
                            const execResult = await this.executeCommand(cmd.command);
                            executionResults.push({
                                command: cmd.command,
                                ...execResult
                            });
                        }
                        result.executionResults = executionResults;
                    }
                }

                res.json(result);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Get context
        app.get('/api/ai/context', bearerAuth, async (req, res) => {
            await this.updateVPSContext();
            res.json(this.vpsContext);
        });

        // List projects
        app.get('/api/ai/projects', bearerAuth, async (req, res) => {
            const projects = await this.listProjects();
            res.json({ projects });
        });

        // Get specific project
        app.get('/api/ai/projects/:name', bearerAuth, async (req, res) => {
            const status = await this.getProjectStatus(req.params.name);
            res.json(status);
        });

        // Execute command
        app.post('/api/ai/execute', bearerAuth, async (req, res) => {
            const { command } = req.body;
            if (!command) {
                return res.status(400).json({ error: 'Command required' });
            }

            const result = await this.executeCommand(command);
            res.json(result);
        });

        // Restart project
        app.post('/api/ai/projects/:name/restart', bearerAuth, async (req, res) => {
            const result = await this.restartProject(req.params.name);
            res.json(result);
        });

        // Clear conversation history
        app.post('/api/ai/clear', bearerAuth, (req, res) => {
            this.conversationHistory = [];
            res.json({ success: true, message: 'Conversation history cleared' });
        });

        console.log('🤖 Ollama AI Assistant routes registered');
    }

    // ============================================
    // UTILITY
    // ============================================

    clearHistory() {
        this.conversationHistory = [];
    }

    getStats() {
        return {
            context: this.vpsContext,
            historyLength: this.conversationHistory.length,
            config: {
                model: this.config.model,
                host: this.config.host
            }
        };
    }
}

module.exports = { OllamaAssistant };
