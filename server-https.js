const https = require(https);
const fs = require(fs);
const path = require(path);

const privateKey = fs.readFileSync(path.join(__dirname, server.key), utf8);
const certificate = fs.readFileSync(path.join(__dirname, server.crt), utf8);
const credentials = { key: privateKey, cert: certificate };

const serverModule = require(./server);
const app = serverModule.app;

const httpsServer = https.createServer(credentials, app);

const HTTPS_PORT = 3443;

httpsServer.listen(HTTPS_PORT, () => {
    console.log(\n🔒 HTTPS Server running on port  + HTTPS_PORT);
    console.log(🌐 https://76.13.242.128: + HTTPS_PORT + /dashboard);
    console.log(🎤 Voice recognition enabled!\n);
});
ENDOFFILE
