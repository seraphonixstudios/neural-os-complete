/**
 * Neural-OS Auth Receiver
 * Receives authentication tokens from parent Seraphonix Sphere
 */

(function() {
    'use strict';
    
    // Configuration
    const CONFIG = {
        parentOrigin: '*', // Set to specific origin in production
        tokenKey: 'neural_os_auth_token',
        refreshInterval: 60000 // Check for token every minute
    };
    
    // Auth state
    let currentToken = null;
    let authCheckInterval = null;
    
    /**
     * Initialize auth receiver
     */
    function init() {
        // Check for token in URL (for initial load)
        checkUrlToken();
        
        // Listen for messages from parent
        window.addEventListener('message', handleParentMessage);
        
        // Request token from parent
        requestTokenFromParent();
        
        // Set up periodic token refresh
        authCheckInterval = setInterval(requestTokenFromParent, CONFIG.refreshInterval);
        
        console.log('[Neural-OS Auth] Receiver initialized');
    }
    
    /**
     * Check for token in URL query params
     */
    function checkUrlToken() {
        const urlParams = new URLSearchParams(window.location.search);
        const token = urlParams.get('token');
        
        if (token) {
            setAuthToken(token);
            // Clean URL
            const newUrl = window.location.pathname + window.location.hash;
            window.history.replaceState({}, document.title, newUrl);
        }
    }
    
    /**
     * Handle messages from parent window
     */
    function handleParentMessage(event) {
        // Security check - verify origin if possible
        // In production, set CONFIG.parentOrigin to the specific origin
        
        const data = event.data;
        if (!data || !data.type) return;
        
        switch (data.type) {
            case 'AUTH_TOKEN':
                if (data.token) {
                    setAuthToken(data.token);
                    // Notify parent of success
                    notifyParent('AUTH_SUCCESS', { service: 'neural-os' });
                }
                break;
                
            case 'LOGOUT_REQUEST':
                clearAuth();
                break;
        }
    }
    
    /**
     * Request token from parent window
     */
    function requestTokenFromParent() {
        if (window.parent !== window) {
            window.parent.postMessage({
                type: 'REQUEST_AUTH',
                service: 'neural-os'
            }, '*');
        }
    }
    
    /**
     * Set authentication token
     */
    function setAuthToken(token) {
        currentToken = token;
        
        // Store in sessionStorage for persistence within session
        sessionStorage.setItem(CONFIG.tokenKey, token);
        
        // Update global fetch to include auth header
        setupAuthenticatedFetch();
        
        // Update WebSocket connection if exists
        updateWebSocketAuth();
        
        console.log('[Neural-OS Auth] Token received and stored');
        
        // Trigger auth ready event
        window.dispatchEvent(new CustomEvent('neuralos:authready', { detail: { token } }));
    }
    
    /**
     * Get current auth token
     */
    function getAuthToken() {
        return currentToken || sessionStorage.getItem(CONFIG.tokenKey);
    }
    
    /**
     * Clear authentication
     */
    function clearAuth() {
        currentToken = null;
        sessionStorage.removeItem(CONFIG.tokenKey);
        
        // Notify parent
        notifyParent('LOGOUT', { service: 'neural-os' });
        
        console.log('[Neural-OS Auth] Authentication cleared');
        
        // Reload to clear state
        window.location.reload();
    }
    
    /**
     * Setup fetch interceptor to add auth headers
     */
    function setupAuthenticatedFetch() {
        const originalFetch = window.fetch;
        
        window.fetch = function(url, options = {}) {
            const token = getAuthToken();
            
            if (token && typeof url === 'string' && url.includes('/api/')) {
                options.headers = options.headers || {};
                
                // Add auth header if not present
                if (!options.headers['Authorization']) {
                    options.headers['Authorization'] = `Bearer ${token}`;
                }
                
                // Ensure credentials are included
                options.credentials = 'include';
            }
            
            return originalFetch(url, options).then(response => {
                // Handle auth errors
                if (response.status === 401) {
                    console.warn('[Neural-OS Auth] Token rejected, requesting new token');
                    notifyParent('AUTH_FAILED', { service: 'neural-os', error: 'Token rejected' });
                    requestTokenFromParent();
                }
                return response;
            });
        };
    }
    
    /**
     * Update WebSocket connections with auth
     */
    function updateWebSocketAuth() {
        // Find existing WebSocket and reconnect with token
        if (window.neuralOSWebSocket && currentToken) {
            const ws = window.neuralOSWebSocket;
            if (ws.readyState === WebSocket.OPEN) {
                ws.close();
            }
            
            // Reconnect with token
            reconnectWebSocket();
        }
    }
    
    /**
     * Reconnect WebSocket with auth token
     */
    function reconnectWebSocket() {
        const token = getAuthToken();
        if (!token) return;
        
        // Build WebSocket URL with token
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}?token=${encodeURIComponent(token)}`;
        
        try {
            const ws = new WebSocket(wsUrl);
            
            ws.onopen = () => {
                console.log('[Neural-OS Auth] WebSocket reconnected with auth');
            };
            
            ws.onerror = (error) => {
                console.error('[Neural-OS Auth] WebSocket error:', error);
            };
            
            window.neuralOSWebSocket = ws;
        } catch (e) {
            console.error('[Neural-OS Auth] WebSocket reconnection failed:', e);
        }
    }
    
    /**
     * Send message to parent window
     */
    function notifyParent(type, data = {}) {
        if (window.parent !== window) {
            window.parent.postMessage({
                type: type,
                ...data
            }, '*');
        }
    }
    
    // Expose API globally
    window.NeuralOSAuth = {
        getToken: getAuthToken,
        setToken: setAuthToken,
        clear: clearAuth,
        requestToken: requestTokenFromParent
    };
    
    // Initialize on load
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    
})();
