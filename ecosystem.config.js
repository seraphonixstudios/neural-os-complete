module.exports = {
  apps: [{
    name: 'neural-os',
    script: './server.js',
    instances: 1,
    env: {
      NODE_ENV: 'production',
      PORT: 3077
    },
    log_file: './logs/pm2.neural-os.log',
    out_file: './logs/pm2.out.log',
    error_file: './logs/pm2.error.log',
    autorestart: true,
    max_restarts: 10,
    watch: false
  }]
};
