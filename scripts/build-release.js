const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

const includeItems = [
  'index.html',
  'style.css',
  'game.js',
  'assets',
  'scripts',
  'sound_assets'
];

const excludeFiles = new Set([
  'build-release.js',
  'dev-server.js',
  'coreMechanics.test.js'
]);

function copyRecursive(src, dest) {
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    const entries = fs.readdirSync(src);
    for (const entry of entries) {
      if (excludeFiles.has(entry)) {
        continue;
      }
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}

for (const item of includeItems) {
  const sourcePath = path.join(projectRoot, item);
  if (!fs.existsSync(sourcePath)) {
    continue;
  }
  const destinationPath = path.join(distDir, item);
  copyRecursive(sourcePath, destinationPath);
}

const socketIoPackageRoot = path.dirname(require.resolve('socket.io/package.json'));
const socketIoClientPath = path.join(socketIoPackageRoot, 'client-dist', 'socket.io.min.js');
const socketIoClientOutputPath = path.join(distDir, 'socket.io', 'socket.io.js');
fs.mkdirSync(path.dirname(socketIoClientOutputPath), { recursive: true });
fs.copyFileSync(socketIoClientPath, socketIoClientOutputPath);

console.log(`Build complete. Deploy folder: ${distDir}`);
