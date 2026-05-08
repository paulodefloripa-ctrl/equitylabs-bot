import OpenAI from 'openai';
import axios from 'axios';
import express from 'express';
import cors from 'cors';
import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import TelegramBot from 'node-telegram-bot-api';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ============ CONFIGURACIÓN ============
const APP_PATH = "C:\\Users\\pablo\\Desktop\\xxx\\eq-zenith-dashboard-1a7a99e5-main\\eq-zenith-dashboard-1a7a99e5-main";
const TELEGRAM_TOKEN = '8703030673:AAG00CXaeb1RqPhyqOSt1jo_qNcGNO-Nsgs';
const DEEPSEEK_API_KEY = 'sk-b71e9f18f2534aa3bfb3bcb1dcef436a';
const DEEPSEEK_URL = 'https://api.deepseek.com/v1/chat/completions';

// Límite de mensajes de Telegram (4096 caracteres)
const MAX_TELEGRAM_LENGTH = 4096;

// ============ INICIALIZACIÓN DEL BOT ============
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// ============ CONFIGURACIÓN DE OPENAI (WHISPER) ============
const openai = new OpenAI({
  apiKey: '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',
  baseURL: 'https://openrouter.ai/api/v1'
});

// ============ FUNCIÓN PARA TRANSCRIBIR AUDIOS ============
async function transcribeAudio(fileId) {
  try {
    const file = await bot.getFile(fileId);
    const fileUrl = `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${file.file_path}`;
    const response = await fetch(fileUrl);
    const audioBuffer = await response.arrayBuffer();
    
    const transcription = await openai.audio.transcriptions.create({
      file: Buffer.from(audioBuffer),
      model: 'whisper-1',
      language: 'es'
    });
    
    return transcription.text;
  } catch (error) {
    console.error('Error transcribiendo:', error);
    return null;
  }
}

console.log(`📂 EquityLabs Full iniciado`);
console.log(`📂 App: ${APP_PATH}`);
console.log(`🤖 Bot conectado`);

// ============ FUNCIÓN PARA ENVIAR MENSAJES LARGOS ============
async function sendLongMessage(chatId, text, options = {}) {
  if (!text) return;
  
  if (text.length > MAX_TELEGRAM_LENGTH) {
    const parts = [];
    for (let i = 0; i < text.length; i += MAX_TELEGRAM_LENGTH) {
      parts.push(text.substring(i, i + MAX_TELEGRAM_LENGTH));
    }
    for (const part of parts) {
      await bot.sendMessage(chatId, part, options);
    }
  } else {
    await bot.sendMessage(chatId, text, options);
  }
}

// ============ ENDPOINTS API ============
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', app_path: APP_PATH, timestamp: new Date().toISOString() });
});

app.get('/api/list', (req, res) => {
  const subpath = req.query.path || '';
  const targetPath = subpath ? path.join(APP_PATH, subpath) : APP_PATH;
  
  fs.readdir(targetPath, (err, files) => {
    if (err) {
      return res.json({ success: false, error: err.message });
    }
    
    const result = [];
    for (const file of files) {
      const fullPath = path.join(targetPath, file);
      try {
        const stats = fs.statSync(fullPath);
        result.push({ name: file, size: stats.size, isDirectory: stats.isDirectory() });
      } catch(e) {
        result.push({ name: file, size: 0, isDirectory: false });
      }
    }
    res.json({ success: true, files: result });
  });
});

app.get('/api/read', (req, res) => {
  const filePath = req.query.file;
  if (!filePath) {
    return res.json({ success: false, error: 'Falta parámetro file' });
  }
  
  const fullPath = path.join(APP_PATH, filePath);
  if (!fullPath.startsWith(APP_PATH)) {
    return res.json({ success: false, error: 'Ruta no permitida' });
  }
  
  fs.readFile(fullPath, 'utf-8', (err, content) => {
    if (err) {
      res.json({ success: false, error: err.message });
    } else {
      res.json({ success: true, content });
    }
  });
});

app.post('/api/write', (req, res) => {
  const { filePath, content } = req.body;
  if (!filePath) {
    return res.json({ success: false, error: 'Falta parámetro filePath' });
  }
  
  const fullPath = path.join(APP_PATH, filePath);
  if (!fullPath.startsWith(APP_PATH)) {
    return res.json({ success: false, error: 'Ruta no permitida' });
  }
  
  const dir = path.dirname(fullPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  
  fs.writeFile(fullPath, content || '', 'utf-8', (err) => {
    if (err) {
      res.json({ success: false, error: err.message });
    } else {
      res.json({ success: true, message: `Guardado: ${filePath}` });
    }
  });
});

app.post('/api/command', (req, res) => {
  const { command } = req.body;
  if (!command) {
    return res.json({ success: false, error: 'Falta parámetro command' });
  }
  
  exec(command, { cwd: APP_PATH, timeout: 30000 }, (error, stdout, stderr) => {
    if (error) {
      res.json({ success: false, error: error.message });
    } else {
      res.json({ success: true, output: (stdout || stderr || 'Comando ejecutado correctamente') });
    }
  });
});

// ============ COMANDOS DE TELEGRAM ============

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const welcomeMsg = `🤖 *EquityLabs - SION Bot* activo!

📁 *COMANDOS:*
/list - Ver archivos
/read <archivo> - Leer archivo
/write <archivo> <contenido> - Crear/editar
/run <comando> - Ejecutar comando
/ask <pregunta> - Preguntar a IA

💬 También podés hablarme directamente!

📱 *App SION* - Centro Operativo de Comandos y Agencia de IA`;
  
  await sendLongMessage(chatId, welcomeMsg, { parse_mode: 'Markdown' });
});

bot.onText(/\/list(?:\s+(.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const subpath = match[1] || '';
  
  try {
    const url = subpath ? `http://localhost:${PORT}/api/list?path=${encodeURIComponent(subpath)}` : `http://localhost:${PORT}/api/list`;
    const res = await fetch(url);
    const data = await res.json();
    
    if (data.success) {
      let result = `📁 *Archivos en ${subpath || 'raiz'}:*\n\n`;
      for (const f of data.files.slice(0, 50)) {
        const icon = f.isDirectory ? '📁' : '📄';
        const size = f.isDirectory ? '<DIR>' : `${f.size} bytes`;
        result += `${icon} ${f.name} - ${size}\n`;
      }
      if (data.files.length > 50) {
        result += `\n⚠️ *Mostrando 50 de ${data.files.length} archivos*`;
      }
      await sendLongMessage(chatId, result, { parse_mode: 'Markdown' });
    } else {
      await sendLongMessage(chatId, `❌ ${data.error}`);
    }
  } catch (err) {
    await sendLongMessage(chatId, `❌ Error de conexión: ${err.message}`);
  }
});

bot.onText(/\/read (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const filePath = match[1];
  
  try {
    const res = await fetch(`http://localhost:${PORT}/api/read?file=${encodeURIComponent(filePath)}`);
    const data = await res.json();
    
    if (data.success) {
      const content = data.content;
      const maxLen = 3500;
      const truncated = content.length > maxLen ? content.slice(0, maxLen) + '\n\n... (contenido truncado)' : content;
      await sendLongMessage(chatId, `📄 *${filePath}*:\n\`\`\`\n${truncated}\n\`\`\``, { parse_mode: 'Markdown' });
    } else {
      await sendLongMessage(chatId, `❌ ${data.error}`);
    }
  } catch (err) {
    await sendLongMessage(chatId, `❌ Error: ${err.message}`);
  }
});

bot.onText(/\/write (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const text = match[1];
  const firstSpace = text.indexOf(' ');
  
  if (firstSpace === -1) {
    await sendLongMessage(chatId, '❌ Formato: `/write archivo.txt contenido`', { parse_mode: 'Markdown' });
    return;
  }
  
  const filePath = text.substring(0, firstSpace);
  const content = text.substring(firstSpace + 1);
  
  try {
    const res = await fetch(`http://localhost:${PORT}/api/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, content })
    });
    const data = await res.json();
    
    if (data.success) {
      await sendLongMessage(chatId, `✅ ${data.message}`);
    } else {
      await sendLongMessage(chatId, `❌ ${data.error}`);
    }
  } catch (err) {
    await sendLongMessage(chatId, `❌ Error: ${err.message}`);
  }
});

bot.onText(/\/run (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const cmd = match[1];
  
  await sendLongMessage(chatId, `⚙️ Ejecutando: \`${cmd}\`...`, { parse_mode: 'Markdown' });
  
  try {
    const res = await fetch(`http://localhost:${PORT}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: cmd })
    });
    const data = await res.json();
    
    if (data.success) {
      const output = data.output.slice(0, 3500);
      await sendLongMessage(chatId, `✅ *Resultado:*\n\`\`\`\n${output}\n\`\`\``, { parse_mode: 'Markdown' });
    } else {
      await sendLongMessage(chatId, `❌ ${data.error}`);
    }
  } catch (err) {
    await sendLongMessage(chatId, `❌ Error: ${err.message}`);
  }
});

bot.onText(/\/ask (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const pregunta = match[1];
  
  await sendLongMessage(chatId, '🧠 *Pensando...*', { parse_mode: 'Markdown' });
  
  try {
    const response = await axios.post(DEEPSEEK_URL, {
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: 'Sos EquityLabs, un asistente experto en desarrollo de software. Respondé en español de forma clara y útil. La app SION es un centro operativo de comandos y agencia de inteligencia artificial.' },
        { role: 'user', content: pregunta }
      ],
      temperature: 0.7,
      max_tokens: 1000
    }, {
      headers: {
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    });
    
    const respuesta = response.data.choices[0].message.content;
    await sendLongMessage(chatId, `🤖 *EquityLabs IA:*\n\n${respuesta}`, { parse_mode: 'Markdown' });
  } catch (error) {
    console.error('Error IA:', error.message);
    await sendLongMessage(chatId, `❌ Error de IA: ${error.message}`);
  }
});

// ============ RESPUESTA A MENSAJES NORMALES ============
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;
  
  if (!text || text.startsWith('/')) return;
  if (msg.from.is_bot) return;
  
  const palabrasClave = ['hola', 'como', 'qué', 'ayuda', 'gracias', 'quien', 'qué es', 'cómo', 'por qué', 'podes', 'podés', 'equity', 'labs', 'sion'];
  const esPregunta = palabrasClave.some(p => text.toLowerCase().includes(p)) || text.includes('?');
  
  if (esPregunta || text.length < 60) {
    await sendLongMessage(chatId, '🧠 *Pensando...*', { parse_mode: 'Markdown' });
    
    try {
      const response = await axios.post(DEEPSEEK_URL, {
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: 'Sos EquityLabs, un asistente experto en desarrollo de software. Respondé en español de forma concisa y amigable. La app SION es un centro operativo de comandos y agencia de inteligencia artificial, construida con React, TypeScript, Vite, Tailwind y Supabase.' },
          { role: 'user', content: text }
        ],
        temperature: 0.7,
        max_tokens: 500
      }, {
        headers: {
          'Authorization': `Bearer ${DEEPSEEK_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 30000
      });
      
      const respuesta = response.data.choices[0].message.content;
      await sendLongMessage(chatId, `🤖 ${respuesta}`, { parse_mode: 'Markdown' });
    } catch (error) {
      console.error('Error IA:', error.message);
    }
  }
});

// ============ MANEJO DE ERRORES DEL BOT ============
bot.on('polling_error', (error) => {
  console.error('Polling error:', error.code);
  if (error.code === 'ETELEGRAM') {
    console.log('⚠️ Error de Telegram. El bot sigue funcionando...');
  }
});
// ============ NOTIFICACIONES AUTOMÁTICAS ============

// Almacenar IDs de chats suscritos (en memoria)
const suscripciones = new Set();

// Endpoint secreto para que UptimeRobot dispare notificaciones
app.get('/api/notify/reminder', async (req, res) => {
  const secret = req.query.secret;
  
  // Verificar secreto (cambialo por algo más seguro si querés)
  if (secret !== 'SION_SECRET_2026') {
    return res.status(401).json({ error: 'No autorizado' });
  }
  
  console.log('🔔 Disparando notificaciones automáticas...');
  
  const mensaje = `🔔 *Recordatorio automático de SION*\n\n📊 Revisá las métricas del proyecto\n📄 Generá el reporte diario\n🎯 Activá modo foco por 20 minutos\n\n💡 *Sugerencia:* Usá /ask para consultar a la IA`;
  
  for (const chatId of suscripciones) {
    try {
      await bot.sendMessage(chatId, mensaje, { parse_mode: 'Markdown' });
      console.log(`✅ Notificación enviada a ${chatId}`);
    } catch (err) {
      console.error(`❌ Error enviando a ${chatId}:`, err.message);
    }
  }
  
  res.json({ success: true, message: `Notificaciones enviadas a ${suscripciones.size} chats` });
});

// Comando para suscribirse
bot.onText(/\/suscribir/, async (msg) => {
  const chatId = msg.chat.id;
  suscripciones.add(chatId);
  await bot.sendMessage(chatId, '✅ Te has suscrito a las notificaciones automáticas de SION.');
});

// Comando para desuscribirse
bot.onText(/\/desuscribir/, async (msg) => {
  const chatId = msg.chat.id;
  suscripciones.delete(chatId);
  await bot.sendMessage(chatId, '❌ Te has desuscrito de las notificaciones automáticas.');
});

// Comando para probar notificación manual
bot.onText(/\/testnotify/, async (msg) => {
  const chatId = msg.chat.id;
  const mensaje = `🔔 *Notificación de prueba*\n\nSi ves esto, las notificaciones funcionan correctamente.`;
  await bot.sendMessage(chatId, mensaje, { parse_mode: 'Markdown' });
});

// ============ INICIAR SERVIDOR ============
app.listen(PORT, () => {
  console.log(`🚀 Servidor API en http://localhost:${PORT}`);
  console.log(`✅ Bot de Telegram listo!`);
  console.log(`📱 Probá enviar /start a @EquityLabsBot`);
});

process.on('SIGINT', () => {
  console.log('👋 Cerrando servidor...');
  process.exit(0);
});