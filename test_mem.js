const si = require('systeminformation');

async function test() {
  const mem = await si.mem();
  console.log('systeminformation mem():', JSON.stringify(mem, null, 2));
  
  const os = require('os');
  console.log('\nos.totalmem():', os.totalmem());
  console.log('os.freemem():', os.freemem());
  console.log('os.totalmem() - os.freemem():', os.totalmem() - os.freemem());
}

test();