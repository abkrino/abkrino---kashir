const { app, BrowserWindow, ipcMain, shell, protocol, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const isWindows = process.platform === 'win32';
const APP_SCHEME = 'kashir';
protocol.registerSchemesAsPrivileged([{
  scheme: APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);
let mainWindow;
let cachedMachineId = null;
let activeSpeechChild = null;
let speechGenerationActive = false;
let activeSpeechStopReason = null;
const SPEECH_TIMEOUT_MS = 90000;
const MAX_SPEECH_OUTPUT_CHARS = 12000;

function getStableMachineId() {
  if (cachedMachineId) return cachedMachineId;
  try {
    const result = spawnSync('reg.exe', [
      'query',
      'HKLM\\SOFTWARE\\Microsoft\\Cryptography',
      '/v',
      'MachineGuid'
    ], { encoding: 'utf8', windowsHide: true });
    const match = String(result.stdout || '').match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    if (result.status === 0 && match && match[1]) {
      const rawMachineGuid = match[1].trim().toLowerCase();
      cachedMachineId = 'win-' + crypto.createHash('sha256').update(rawMachineGuid).digest('hex').slice(0, 32);
      return cachedMachineId;
    }
  } catch {}

  // Fallback remains stable for this Windows user if MachineGuid cannot be read.
  const fallbackPath = path.join(app.getPath('userData'), 'device-id.txt');
  try {
    cachedMachineId = fsSync.readFileSync(fallbackPath, 'utf8').trim();
  } catch {
    cachedMachineId = 'fallback-' + crypto.randomUUID();
    fsSync.mkdirSync(path.dirname(fallbackPath), { recursive: true });
    fsSync.writeFileSync(fallbackPath, cachedMachineId, 'utf8');
  }
  return cachedMachineId;
}

ipcMain.on('system:get-machine-id', event => {
  event.returnValue = getStableMachineId();
});

app.setAppUserModelId('com.abkrino.kashir');
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();

function getAnnouncementDir() { return path.join(app.getPath('userData'), 'announcements'); }
function getPlaylistPath() { return path.join(getAnnouncementDir(), 'playlist.json'); }
async function ensureAnnouncementStore() { await fs.mkdir(getAnnouncementDir(), { recursive: true }); }
async function readPlaylist() {
  await ensureAnnouncementStore();
  try {
    const parsed = JSON.parse(await fs.readFile(getPlaylistPath(), 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}
async function writePlaylist(items) {
  const target = getPlaylistPath();
  const temp = target + '.' + process.pid + '.tmp';
  await fs.writeFile(temp, JSON.stringify(items, null, 2), 'utf8');
  await fs.rename(temp, target);
}
function getKemeToneBundleDir() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'kemetone');
  const configured = process.env.ABKRINO_KEMETONE_DIR;
  return configured ? path.resolve(configured) : path.join(__dirname, 'kemetone-runtime');
}
function runArabicSpeech(text, outputPath) {
  return new Promise((resolve, reject) => {
    if (!isWindows) return reject(new Error('توليد الصوت المحلي متاح في نسخة Windows فقط.'));
    const bundle = getKemeToneBundleDir();
    const python = path.join(bundle, 'python', 'python.exe');
    const worker = path.join(bundle, 'worker.py');
    const modelDir = path.join(bundle, 'model');
    const espeakLib = path.join(bundle, 'espeak', 'libespeak-ng.dll');
    const espeakData = path.join(bundle, 'espeak', 'espeak-ng-data');
    const required = [python, worker, path.join(modelDir, 'config.json'),
      path.join(modelDir, 'kemetone.pth'), path.join(modelDir, 'voices', 'kemetone.pt'),
      espeakLib, espeakData];
    const missing = required.filter(item => !fsSync.existsSync(item));
    if (missing.length) {
      return reject(new Error('حزمة KemeTone غير مكتملة. الملفات الناقصة: ' +
        missing.map(item => path.basename(item)).join('، ') +
        '. يلزم تجهيز حزمة المحرك المرفقة مع التثبيت.'));
    }

    const child = spawn(python, [
      '-I', worker,
      '--model-dir', modelDir,
      '--espeak-lib', espeakLib,
      '--espeak-data', espeakData,
      '--threads', '2'
    ], {
      windowsHide: true,
      cwd: bundle,
      env: {
        ...process.env,
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_OFFLINE: '1',
        CUDA_VISIBLE_DEVICES: '',
        OMP_NUM_THREADS: '2',
        MKL_NUM_THREADS: '2',
        OPENBLAS_NUM_THREADS: '1',
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8'
      },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    activeSpeechChild = child;
    activeSpeechStopReason = null;
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        activeSpeechStopReason = 'timeout';
        child.kill();
      }
    }, SPEECH_TIMEOUT_MS);
    const appendBounded = (current, chunk) => (current + chunk.toString('utf8')).slice(-MAX_SPEECH_OUTPUT_CHARS);
    child.stdout.on('data', chunk => { stdout = appendBounded(stdout, chunk); });
    child.stderr.on('data', chunk => { stderr = appendBounded(stderr, chunk); });
    child.on('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (activeSpeechChild === child) activeSpeechChild = null;
      reject(new Error('تعذر تشغيل محرك KemeTone: ' + error.message));
    });
    child.on('close', async code => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (activeSpeechChild === child) activeSpeechChild = null;
      const stopReason = activeSpeechStopReason;
      activeSpeechStopReason = null;
      if (stopReason === 'cancelled') return reject(new Error('تم إلغاء توليد الإعلان بناءً على طلبك.'));
      if (stopReason === 'timeout') return reject(new Error('تم إيقاف توليد الصوت لتجاوز الحد الزمني (90 ثانية).'));
      let result = null;
      try {
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        result = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
      } catch {}
      if (code === 0 && result?.ok === true) {
        try {
          const stat = await fs.stat(outputPath);
          if (stat.size < 44) return reject(new Error('ملف الصوت الناتج غير صالح.'));
          return resolve(result);
        } catch (error) { return reject(error); }
      }
      const details = result?.error || stderr.trim() || 'لم يرجع محرك KemeTone نتيجة صالحة.';
      reject(new Error('فشل توليد الإعلان باستخدام KemeTone: ' + details));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ text, output_path: outputPath }) + '\n');
  });
}
ipcMain.handle('announcer:list', async () => readPlaylist());
ipcMain.handle('announcer:create', async (_event, payload) => {
  if (!isWindows) throw new Error('توليد الصوت المحلي متاح في نسخة Windows فقط.');
  if (speechGenerationActive) throw new Error('يوجد إعلان قيد التوليد بالفعل. انتظر انتهاءه أو ألغِ العملية الحالية.');
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  const title = typeof payload?.title === 'string' ? payload.title.trim().slice(0, 80) : '';
  if (!text) throw new Error('اكتب نص العرض أولاً.');
  if (text.length > 700) throw new Error('الحد الأقصى لنص الإعلان 700 حرف.');
  const id = crypto.randomUUID();
  const fileName = id + '.wav';
  const audioPath = path.join(await getAnnouncementDir(), fileName);
  speechGenerationActive = true;
  try {
    await runArabicSpeech(text, audioPath);
    const items = await readPlaylist();
    const item = { id, title: title || text.slice(0, 48), text, fileName, createdAt: new Date().toISOString() };
    items.unshift(item);
    await writePlaylist(items);
    return item;
  } catch (error) {
    await fs.rm(audioPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    speechGenerationActive = false;
    activeSpeechChild = null;
  }
});
ipcMain.handle('announcer:cancel', async () => {
  if (!activeSpeechChild) return false;
  activeSpeechStopReason = 'cancelled';
  activeSpeechChild.kill();
  return true;
});
ipcMain.handle('announcer:audio-url', async (_event, id) => {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw new Error('معرّف ملف صوت غير صالح.');
  const items = await readPlaylist();
  if (!items.some(entry => entry.id === id)) throw new Error('الإعلان غير موجود في قائمة التشغيل.');
  return `${APP_SCHEME}://announcements/${id}.wav`;
});
ipcMain.handle('announcer:reorder', async (_event, orderedIds) => {
  if (!Array.isArray(orderedIds) || orderedIds.length > 1000 || orderedIds.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))) {
    throw new Error('ترتيب قائمة التشغيل غير صالح.');
  }
  const items = await readPlaylist();
  const byId = new Map(items.map(item => [item.id, item]));
  if (orderedIds.length !== items.length || new Set(orderedIds).size !== items.length || orderedIds.some(id => !byId.has(id))) {
    throw new Error('تعذر حفظ الترتيب؛ أعد تحميل قائمة التشغيل.');
  }
  const reordered = orderedIds.map(id => byId.get(id));
  await writePlaylist(reordered);
  return reordered;
});
ipcMain.handle('announcer:delete', async (_event, id) => {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw new Error('معرّف إعلان غير صالح.');
  const items = await readPlaylist();
  const item = items.find(entry => entry.id === id);
  if (!item) return false;
  await fs.rm(path.join(getAnnouncementDir(), id + '.wav'), { force: true });
  await writePlaylist(items.filter(entry => entry.id !== id));
  return true;
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1024, minHeight: 700,
    icon: path.resolve(__dirname, '..', app.isPackaged ? 'dist' : 'public', 'assets', 'aistudio', 'icon.png'),
    show: false, autoHideMenuBar: true, backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      devTools: !app.isPackaged
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = app.isPackaged ? url.startsWith('kashir://app/') : (url.startsWith('http://127.0.0.1:3000/') || url.startsWith('http://localhost:3000/'));
    if (!allowed) event.preventDefault();
  });
  if (app.isPackaged) mainWindow.loadURL('kashir://app/index.html');
  else mainWindow.loadURL('http://127.0.0.1:3000');
  mainWindow.on('closed', () => { mainWindow = null; });
}
app.whenReady().then(() => {
  if (!isWindows) { app.quit(); return; }
  {
    const distRoot = path.resolve(__dirname, '..', 'dist');
    protocol.handle(APP_SCHEME, async request => {
      const requestUrl = new URL(request.url);
      if (requestUrl.host === 'announcements') {
        const match = requestUrl.pathname.match(/^\/([a-f0-9-]{36})\.wav$/i);
        if (!match) return new Response('Not found', { status: 404 });
        const id = match[1];
        const items = await readPlaylist();
        if (!items.some(item => item.id === id)) return new Response('Not found', { status: 404 });
        try {
          const audio = await fs.readFile(path.join(getAnnouncementDir(), id + '.wav'));
          return new Response(audio, { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
        } catch { return new Response('Not found', { status: 404 }); }
      }
      if (!app.isPackaged || requestUrl.host !== 'app') return new Response('Not found', { status: 404 });
      let decodedPath;
      try { decodedPath = decodeURIComponent(requestUrl.pathname); }
      catch { return new Response('Bad request', { status: 400 }); }
      const targetPath = path.resolve(distRoot, '.' + decodedPath);
      if (targetPath !== distRoot && !targetPath.startsWith(distRoot + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(targetPath).href);
    });
  }
  createWindow();
});
app.on('before-quit', () => {
  if (activeSpeechChild) activeSpeechChild.kill();
});
app.on('second-instance', () => {
  if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
});
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0 && isWindows) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
