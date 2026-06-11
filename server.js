const https  = require("https");
const fs     = require("fs");
const path   = require("path");
const { WebSocketServer } = require("ws");
const selfsigned = require("selfsigned");

const PORT = 3000;
const DIR  = __dirname;

const MIME = {
  ".html": "text/html",
  ".js":   "application/javascript",
  ".css":  "text/css",
  ".otf":  "font/otf",
};

const CERT_FILE = path.join(DIR, ".cert.json");
let cert;
if (fs.existsSync(CERT_FILE)) {
  cert = JSON.parse(fs.readFileSync(CERT_FILE));
} else {
  const attrs = [{ name: "commonName", value: "typo-jazz-local" }];
  const pems  = selfsigned.generate(attrs, { days: 365 });
  cert = { key: pems.private, cert: pems.cert };
  fs.writeFileSync(CERT_FILE, JSON.stringify(cert));
  console.log("  generated self-signed certificate");
}

const server = https.createServer({ key: cert.key, cert: cert.cert }, (req, res) => {
  let filePath = path.join(DIR, req.url === "/" ? "/camera.html" : req.url);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const peers = {};

wss.on("connection", ws => {
  let role = null;

  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "register") {
      role = msg.role;
      peers[role] = ws;
      console.log(`[signal] ${role} connected`);
      const other = role === "phone" ? peers.desktop : peers.phone;
      if (other && other.readyState === 1) {
        other.send(JSON.stringify({ type: "peer-ready" }));
      }
      return;
    }

    const target = role === "phone" ? peers.desktop : peers.phone;
    if (target && target.readyState === 1) {
      target.send(JSON.stringify(msg));
    }
  });

  ws.on("close", () => {
    if (role) {
      delete peers[role];
      console.log(`[signal] ${role} disconnected`);
      const other = role === "phone" ? peers.desktop : peers.phone;
      if (other && other.readyState === 1) {
        other.send(JSON.stringify({ type: "peer-gone" }));
      }
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  const { networkInterfaces } = require("os");
  const nets = networkInterfaces();
  let lanIP = "YOUR_IP";
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) { lanIP = net.address; break; }
    }
  }
  console.log(`\n  typo→jazz camera server (HTTPS)\n`);
  console.log(`  desktop → https://localhost:${PORT}/camera.html`);
  console.log(`  phone   → https://${lanIP}:${PORT}/phone.html`);
  console.log(`\n  ⚠  Chrome will warn about the certificate.`);
  console.log(`     On desktop: click Advanced → Proceed to localhost`);
  console.log(`     On phone:   click Advanced → Proceed to ${lanIP}\n`);
});