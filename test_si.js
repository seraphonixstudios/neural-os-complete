
const si = require('systeminformation');
Promise.all([si.networkStats(), si.networkConnections({extended: false})])
  .then(r => { console.log('netStats:', r[0].length, 'netConn:', r[1].length); process.exit(0); })
  .catch(e => { console.log('ERR:', e.message); process.exit(1); });
