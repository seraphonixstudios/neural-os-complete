// ============================================
// NEURAL-OS AI Maintenance Assistant Module
// Intelligent System Management & Automation
// ============================================

const { exec, spawn } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

class AIMaintenanceAssistant {
    constructor(config = {}) {
        this.config = {
            ollamaHost: config.ollamaHost || 'http://localhost:11434',
            model: config.model || 'llama3.2',
            enableAutonomousMode: config.enableAutonomousMode || false,
            alertThresholds: {
                cpu: 80,
                memory: 85,
                disk: 90,
                loadAvg: 4.0
            },
            ...config
        };
        
        this.metricsHistory = [];
        this.alertLog = [];
        this.actionLog = [];
        this.isMonitoring = false;
        this.monitoringInterval = null;
    }

    // ============================================
    // AI INTEGRATION OPTIONS
    // ============================================

    /**
     * OPTION 1: Ollama Integration (Recommended - Local)
     * Requires: ollama installed on VPS
     * Benefits: Free, private, no API keys, works offline
     */
    async queryOllama(prompt, system = '') {
        try {
            const response = await fetch(`${this.config.ollamaHost}/api/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: this.config.model,
                    prompt: prompt,
                    system: system,
                    stream: false
                })
            });

            if (response.ok) {
                const data = await response.json();
                return data.response;
            }
        } catch (error) {
            console.error('Ollama query failed:', error);
            return null;
        }
    }

    /**
     * OPTION 2: OpenAI Integration (Cloud)
     * Requires: OpenAI API key
     * Benefits: GPT-4, very capable, extensive knowledge
     * Cost: Pay per token
     */
    async queryOpenAI(prompt, apiKey) {
        try {
            const response = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'gpt-4',
                    messages: [
                        { role: 'system', content: 'You are a VPS system administrator assistant.' },
                        { role: 'user', content: prompt }
                    ],
                    max_tokens: 500
                })
            });

            if (response.ok) {
                const data = await response.json();
                return data.choices[0].message.content;
            }
        } catch (error) {
            console.error('OpenAI query failed:', error);
            return null;
        }
    }

    /**
     * OPTION 3: Local LLM via Python (Advanced)
     * Requires: Python, transformers library
     * Benefits: Fully offline, custom models
     * Setup: More complex
     */
    async queryLocalLLM(prompt) {
        try {
            // This would call a Python script with a local model
            const { stdout } = await execPromise(
                `python3 /opt/neural-os/ai/llm_query.py "${prompt.replace(/"/g, '\\"')}"`
            );
            return stdout.trim();
        } catch (error) {
            console.error('Local LLM query failed:', error);
            return null;
        }
    }

    // ============================================
    // INTELLIGENT ANALYSIS
    // ============================================

    /**
     * Analyze system metrics and provide recommendations
     */
    async analyzeSystemHealth(metrics) {
        const prompt = `
Analyze these VPS system metrics and provide actionable recommendations:

CPU Usage: ${metrics.cpu.usage}%
CPU Temperature: ${metrics.cpu.temperature}°C
Load Average: ${metrics.cpu.loadAvg.join(', ')}

Memory: ${metrics.memory.used}GB / ${metrics.memory.total}GB (${metrics.memory.percentage}%)
Cached: ${metrics.memory.cached}GB

Disk: ${metrics.disk.used}GB / ${metrics.disk.total}GB (${metrics.disk.percentage}%)

Network RX: ${metrics.network.rx}GB
Network TX: ${metrics.network.tx}GB

Provide:
1. Health assessment (Good/Warning/Critical)
2. Top 3 optimization recommendations
3. Any immediate actions needed
Keep response under 200 words.
`;

        const systemPrompt = `You are an expert Linux system administrator with 20 years of experience. 
You specialize in VPS optimization, security, and performance tuning.
Provide concise, actionable advice. Be direct and technical.`;

        // Try Ollama first, fallback to basic analysis
        let analysis = await this.queryOllama(prompt, systemPrompt);
        
        if (!analysis) {
            // Fallback to rule-based analysis
            analysis = this.ruleBasedAnalysis(metrics);
        }

        return {
            timestamp: new Date().toISOString(),
            metrics: metrics,
            analysis: analysis,
            severity: this.calculateSeverity(metrics)
        };
    }

    /**
     * Rule-based analysis fallback when AI is unavailable
     */
    ruleBasedAnalysis(metrics) {
        const issues = [];
        const recommendations = [];

        if (metrics.cpu.usage > this.config.alertThresholds.cpu) {
            issues.push(`High CPU usage: ${metrics.cpu.usage}%`);
            recommendations.push('Check for runaway processes with "top" or "htop"');
            recommendations.push('Consider upgrading CPU or optimizing application code');
        }

        if (metrics.memory.percentage > this.config.alertThresholds.memory) {
            issues.push(`High memory usage: ${metrics.memory.percentage}%`);
            recommendations.push('Clear cache: echo 3 > /proc/sys/vm/drop_caches');
            recommendations.push('Check for memory leaks in applications');
        }

        if (metrics.disk.percentage > this.config.alertThresholds.disk) {
            issues.push(`High disk usage: ${metrics.disk.percentage}%`);
            recommendations.push('Clean up logs: find /var/log -type f -delete');
            recommendations.push('Remove old packages: apt autoremove');
        }

        if (parseFloat(metrics.cpu.loadAvg[0]) > this.config.alertThresholds.loadAvg) {
            issues.push(`High load average: ${metrics.cpu.loadAvg[0]}`);
            recommendations.push('Investigate high load processes');
        }

        if (issues.length === 0) {
            return `✅ System Health: GOOD

All metrics within normal ranges. No immediate action required.

💡 Optimization Tips:
- Monitor trends over time
- Keep system updated
- Review logs regularly`;
        }

        return `⚠️ System Health: ${issues.length > 2 ? 'CRITICAL' : 'WARNING'}

Issues Detected:
${issues.map(i => `- ${i}`).join('\n')}

🔧 Recommendations:
${recommendations.map(r => `- ${r}`).join('\n')}`;
    }

    calculateSeverity(metrics) {
        let score = 0;
        if (metrics.cpu.usage > 80) score += 2;
        if (metrics.cpu.usage > 95) score += 3;
        if (metrics.memory.percentage > 85) score += 2;
        if (metrics.memory.percentage > 95) score += 3;
        if (metrics.disk.percentage > 90) score += 3;
        if (parseFloat(metrics.cpu.loadAvg[0]) > 4) score += 2;

        if (score >= 6) return 'CRITICAL';
        if (score >= 3) return 'WARNING';
        return 'GOOD';
    }

    // ============================================
    // AUTONOMOUS MAINTENANCE
    // ============================================

    /**
     * Start autonomous monitoring and maintenance
     */
    startAutonomousMode() {
        if (this.isMonitoring) return;
        
        console.log('🤖 AI Maintenance Assistant: Starting autonomous mode');
        this.isMonitoring = true;
        
        this.monitoringInterval = setInterval(async () => {
            await this.performMaintenanceCheck();
        }, 60000); // Check every minute

        this.actionLog.push({
            timestamp: new Date().toISOString(),
            action: 'AUTONOMOUS_MODE_STARTED',
            details: 'AI assistant now monitoring system'
        });
    }

    /**
     * Stop autonomous monitoring
     */
    stopAutonomousMode() {
        if (!this.isMonitoring) return;
        
        console.log('🤖 AI Maintenance Assistant: Stopping autonomous mode');
        this.isMonitoring = false;
        
        if (this.monitoringInterval) {
            clearInterval(this.monitoringInterval);
            this.monitoringInterval = null;
        }
    }

    /**
     * Perform automated maintenance check
     */
    async performMaintenanceCheck() {
        try {
            // Collect current metrics
            const metrics = await this.collectMetrics();
            this.metricsHistory.push({
                timestamp: Date.now(),
                metrics: metrics
            });

            // Keep only last 24 hours of history
            const oneDayAgo = Date.now() - (24 * 60 * 60 * 1000);
            this.metricsHistory = this.metricsHistory.filter(m => m.timestamp > oneDayAgo);

            // Check for issues
            const severity = this.calculateSeverity(metrics);
            
            if (severity === 'CRITICAL') {
                await this.handleCriticalIssue(metrics);
            } else if (severity === 'WARNING') {
                await this.handleWarningIssue(metrics);
            }

            // Auto-cleanup if needed
            if (metrics.disk.percentage > 85) {
                await this.autoCleanup();
            }

        } catch (error) {
            console.error('Maintenance check failed:', error);
        }
    }

    /**
     * Handle critical system issues
     */
    async handleCriticalIssue(metrics) {
        const alert = {
            timestamp: new Date().toISOString(),
            severity: 'CRITICAL',
            metrics: metrics,
            actions: []
        };

        // Emergency actions
        if (metrics.memory.percentage > 95) {
            await execPromise('sync && echo 3 > /proc/sys/vm/drop_caches');
            alert.actions.push('Emergency cache clear');
        }

        if (metrics.disk.percentage > 95) {
            await execPromise('journalctl --vacuum-time=1d');
            await execPromise('apt-get clean');
            alert.actions.push('Emergency log cleanup');
        }

        this.alertLog.push(alert);
        
        // TODO: Send notification (email, webhook, etc.)
        console.log('🚨 CRITICAL ALERT:', alert);
    }

    /**
     * Handle warning-level issues
     */
    async handleWarningIssue(metrics) {
        const alert = {
            timestamp: new Date().toISOString(),
            severity: 'WARNING',
            metrics: metrics
        };

        this.alertLog.push(alert);
        console.log('⚠️ WARNING:', alert);
    }

    /**
     * Automatic system cleanup
     */
    async autoCleanup() {
        console.log('🧹 Running automatic cleanup...');
        
        try {
            // Clean old logs
            await execPromise('find /var/log -type f -name "*.log.*" -mtime +7 -delete');
            
            // Clean package cache
            await execPromise('apt-get autoclean');
            
            // Clean temp files
            await execPromise('find /tmp -type f -mtime +3 -delete');
            
            this.actionLog.push({
                timestamp: new Date().toISOString(),
                action: 'AUTO_CLEANUP',
                details: 'Automatic system cleanup performed'
            });
            
        } catch (error) {
            console.error('Auto cleanup failed:', error);
        }
    }

    // ============================================
    // BUILDER MODE - AI-Powered Code Generation
    // ============================================

    /**
     * Generate configuration based on requirements
     */
    async generateConfig(requirements) {
        const prompt = `
Generate a ${requirements.type} configuration for:
Purpose: ${requirements.purpose}
Environment: ${requirements.environment || 'production'}
Requirements: ${requirements.details}

Provide:
1. Complete configuration file
2. Setup instructions
3. Security considerations
4. Optimization tips
`;

        const config = await this.queryOllama(prompt, 
            'You are a DevOps engineer. Generate production-ready configurations.'
        );

        return {
            timestamp: new Date().toISOString(),
            type: requirements.type,
            config: config
        };
    }

    /**
     * Generate bash script for automation
     */
    async generateScript(task) {
        const prompt = `
Create a bash script to: ${task}

Requirements:
- Include error handling
- Add logging
- Follow best practices
- Include comments

Provide only the script, no explanations.
`;

        return await this.queryOllama(prompt,
            'You are a senior Linux administrator. Write clean, secure bash scripts.'
        );
    }

    // ============================================
    // API ENDPOINTS FOR NEURAL-OS
    // ============================================

    setupAPIEndpoints(app, bearerAuth) {
        // Get AI analysis
        app.get('/api/ai/analyze', bearerAuth, async (req, res) => {
            try {
                const metrics = await this.collectMetrics();
                const analysis = await this.analyzeSystemHealth(metrics);
                res.json(analysis);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Get AI recommendations
        app.post('/api/ai/recommend', bearerAuth, async (req, res) => {
            try {
                const { context } = req.body;
                const recommendation = await this.queryOllama(
                    `Given this context: ${context}\nProvide specific recommendations.`,
                    'You are a VPS expert. Provide actionable advice.'
                );
                res.json({ recommendation });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Toggle autonomous mode
        app.post('/api/ai/autonomous', bearerAuth, async (req, res) => {
            try {
                const { enabled } = req.body;
                if (enabled) {
                    this.startAutonomousMode();
                } else {
                    this.stopAutonomousMode();
                }
                res.json({ 
                    autonomous: enabled,
                    status: enabled ? 'started' : 'stopped'
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Get action log
        app.get('/api/ai/actions', bearerAuth, async (req, res) => {
            res.json({
                actions: this.actionLog.slice(-50),
                alerts: this.alertLog.slice(-50)
            });
        });

        // Generate script
        app.post('/api/ai/generate-script', bearerAuth, async (req, res) => {
            try {
                const { task } = req.body;
                const script = await this.generateScript(task);
                res.json({ script });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });
    }

    // ============================================
    // UTILITY FUNCTIONS
    // ============================================

    async collectMetrics() {
        // This would call the existing metrics collection
        // For now, return placeholder that gets real data from API
        return {
            cpu: { usage: 0, temperature: 0, loadAvg: ['0', '0', '0'] },
            memory: { used: 0, total: 0, percentage: 0, cached: 0 },
            disk: { used: 0, total: 0, percentage: 0 },
            network: { rx: 0, tx: 0 }
        };
    }

    getStatus() {
        return {
            isMonitoring: this.isMonitoring,
            metricsHistoryCount: this.metricsHistory.length,
            alertCount: this.alertLog.length,
            actionCount: this.actionLog.length,
            config: this.config
        };
    }
}

// ============================================
// SETUP INSTRUCTIONS
// ============================================

/*

AI INTEGRATION SETUP:

Option 1: Ollama (Recommended)
------------------------------
1. Install Ollama:
   curl -fsSL https://ollama.com/install.sh | sh

2. Pull a model:
   ollama pull llama3.2

3. Test:
   ollama run llama3.2

4. Integration is automatic - module will use localhost:11434

Option 2: OpenAI
----------------
1. Get API key from https://platform.openai.com

2. Set environment variable:
   export OPENAI_API_KEY=your_key_here

3. Use queryOpenAI() method

Option 3: Local Python LLM
--------------------------
1. Install dependencies:
   pip install transformers torch

2. Create /opt/neural-os/ai/llm_query.py

3. Implement model loading and inference

USAGE EXAMPLE:
--------------

const assistant = new AIMaintenanceAssistant({
    enableAutonomousMode: true,
    alertThresholds: {
        cpu: 80,
        memory: 85,
        disk: 90
    }
});

// Start monitoring
assistant.startAutonomousMode();

// Manual analysis
const analysis = await assistant.analyzeSystemHealth(metrics);
console.log(analysis);

// Generate script
const script = await assistant.generateScript('backup database daily');

// Setup API
assistant.setupAPIEndpoints(app, bearerAuth);

*/

module.exports = { AIMaintenanceAssistant };
