/*
 * Backend do gocase Cadastro de Fornecedores — worker GoDeploy sobre o banco nativo
 * (env.DB, SQLite). App GoDeploy separado do Service Desk, com banco próprio: aqui só
 * entram solicitações de Cadastro.
 *
 * O app é PÚBLICO no GoDeploy (qualquer pessoa abre o formulário de cadastro), então
 * a separação de acesso é feita AQUI, no servidor:
 *   - Rotas /api/public/* → abertas: enviar solicitação (só o CNPJ é obrigatório),
 *     anexar arquivos e consultar o status pelo protocolo + CNPJ. Nunca devolvem
 *     dados de outras solicitações, contas ou links do acervo.
 *   - Todo o resto (dados, dashboard, relatórios, usuários, arquivos) exige sessão
 *     de equipe (ADMIN/GESTOR/COLABORADOR): login + senha → cookie HttpOnly
 *     `gcf_session` (também aceito como `Authorization: Bearer`).
 *
 * Avisos no canal do Slack (#cadastro-fornecedor-b2b): mensagem principal na abertura e
 * respostas na conversa a cada etapa, marcando o solicitante — ver avisarAbertura() e
 * avisarSolicitante(); token de bot no segredo SLACK_API do GoDeploy.
 *
 * Senhas: hash PBKDF2-SHA256. A senha padrão antiga (que está no repositório público)
 * é recusada no login e, se alguma conta ainda a usa, é trocada pela senha do segredo
 * SEED_ADMIN_PASSWORD (setAppSecret). Sem esse segredo, essas contas ficam sem login.
 *
 * O gateway do GoDeploy serve os assets estáticos ANTES de chamar o worker, então
 * aqui tratamos apenas as rotas /api/*.
 *
 * API pública
 *   GET    /api/health
 *   GET    /api/public/acervo                   → [{ id, nome, documento, empresa, descricao, envioAutomatico }] (sem links)
 *   POST   /api/public/files  {name,type,size,data(base64)} → { id, name, type, size, url }
 *          (até 10 MB; qualquer documento, exceto programas, scripts e páginas web — pela extensão)
 *   POST   /api/public/cadastro {cnpj, emailSolicitante, dados…} → { id, abertura, prazo, entregues:[doc] }
 *   GET    /api/public/status?email=&cnpj=&id=  → { resultados: [{ id, status, abertura, prazo, ultimaAtualiz, entregues?, acesso? }] }
 *          Basta um dos três (e-mail do solicitante, CNPJ ou protocolo): cada solicitação vem com os
 *          documentos liberados e o `acesso` ao chamado. Limite: 40 consultas / 15 min por IP (429).
 *   GET    /api/public/chamado/:acesso           → { id, status, datas, chat, entregues } — o `acesso` vem na
 *          consulta (qualquer um dos três dados); nunca traz linha do tempo interna nem dados cadastrais
 *   POST   /api/public/chamado/:acesso/mensagens {texto, arquivos[]} → mensagem do solicitante no chat
 *          (reabre chamado Concluído/Negado e avisa a equipe)
 *   PATCH/DELETE /api/public/chamado/:acesso/mensagens/:msgId → solicitante edita/exclui mensagem dele
 *          (excluir = marca `excluida` e mostra "Mensagem apagada"; não remove a linha)
 *   GET    /api/public/chamado/:acesso/arquivo/:fileId → anexo de uma mensagem daquele chat
 *   GET    /api/public/entrega/:token/:docId    → arquivo de um documento do acervo com
 *          "envio automático" ou enviado pela equipe nessa solicitação (token só vai para quem enviou).
 *          Documentos sem envio automático só saem por aqui depois que a equipe clica em
 *          "Enviar ao solicitante" no chamado (docsEnviados[].liberado).
 *   POST   /api/login        {email,password}   → { user, token } + cookie | 401 | 403 | 429
 *   POST   /api/logout
 *   GET    /api/me                              → { user } | 401
 *
 * API da equipe (sessão obrigatória)
 *   POST   /api/me/password  {current,next}     → troca a própria senha
 *   GET    /api/bootstrap                       → tudo que o portal interno precisa
 *   GET    /api/users | POST /api/users | PATCH/DELETE /api/users/:email  (mutação: ADMIN/GESTOR)
 *   PUT    /api/requests/:id {request}
 *   POST   /api/notifications | POST /api/notifications/read {ids:[]}
 *   PUT    /api/templates
 *   PUT    /api/config {slaDias}               → prazo (dias, 1–90) das novas solicitações (ADMIN/GESTOR)
 *   GET    /api/acervo | PUT/DELETE /api/acervo/:id  (mutação: ADMIN/GESTOR)
 *   POST   /api/files | GET /api/files/:id[?download=1]
 *   POST   /api/slack/teste                    → valida o token do Slack (auth.test; ADMIN/GESTOR)
 *   GET    /api/reseller-lookup?cnpj=           → base de clientes gocase (Datamart)
 */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const CHUNK = 700000; // base64 por linha (limite de linha do SQLite é 2 MB)
const SESSION_COOKIE = "gcf_session";
const SESSION_TTL_MS = 12 * 3600 * 1000;
const STAFF = ["ADMIN", "GESTOR", "COLABORADOR"];
const MANAGERS = ["ADMIN", "GESTOR"];
// Senhas que já foram publicadas (código aberto) — nunca aceitas.
const BLOCKED_PASSWORDS = ["123456QAZ"];
const SEED_ADMINS = [
  { email: "beatriz.nogueira@gocase.com", name: "Beatriz Nogueira", role: "ADMIN" },
  { email: "rodrigo.costa@gocase.com", name: "Rodrigo Costa", role: "ADMIN" },
  { email: "larissa.simoes@gocase.com", name: "Larissa Simões", role: "ADMIN" },
];
/* Anexos do formulário público: qualquer documento, decidido pela EXTENSÃO do arquivo.
 * Só programas executáveis, scripts e páginas web são recusados. O tipo gravado é o canônico
 * da extensão (o que o navegador informa não vale: no Windows um .csv chega como
 * "application/vnd.ms-excel" ou sem tipo); extensão desconhecida vira octet-stream. */
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const TIPO_POR_EXTENSAO = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", heif: "image/heif", tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp",
  mp4: "video/mp4", mov: "video/quicktime",
  pdf: "application/pdf", txt: "text/plain", csv: "text/csv", rtf: "application/rtf",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: XLSX_TYPE,
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
  xml: "application/xml", ofx: "application/x-ofx", eml: "message/rfc822", msg: "application/vnd.ms-outlook",
};
const EXTENSOES_BLOQUEADAS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "dll", "sys", "drv", "ocx", "lnk", "reg", "inf",
  "ps1", "psm1", "vbs", "vbe", "js", "mjs", "jse", "wsf", "wsh", "hta", "jar", "sh", "bash", "apk", "app", "dmg", "deb", "rpm",
  "html", "htm", "xhtml", "shtml", "svg", "svgz", "php", "asp", "aspx", "jsp",
]);
// Tipo canônico do arquivo enviado pelo público, ou "" se a extensão é bloqueada.
function tipoArquivoPublico(name) {
  const ext = (String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
  if (EXTENSOES_BLOQUEADAS.has(ext)) return "";
  return TIPO_POR_EXTENSAO[ext] || "application/octet-stream";
}
// Tipos que o navegador pode abrir direto (visualizador do portal); o resto sempre vai como
// download — um arquivo enviado nunca roda como página no domínio da plataforma.
const TIPOS_INLINE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/quicktime", "application/pdf"]);
// Tipos que o navegador executaria (página, SVG, XML, script): nunca saem com o tipo original.
const TIPO_ATIVO = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|(text|application)\/(xml|javascript|ecmascript|x-javascript))$/;
const PUBLIC_FILE_MAX = 10 * 1024 * 1024; // 10 MB por arquivo
const LOGIN_MAX_FAILS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { ...JSON_HEADERS, ...headers } });

/* ---------------------------------- schema --------------------------------- */
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) {
    schemaReady = (async () => {
      const ddl = [
        "CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, password TEXT, name TEXT, role TEXT, status TEXT, cnpj TEXT, telefone TEXT, contato TEXT, created_at TEXT DEFAULT (datetime('now')))",
        "CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, owner_email TEXT, status TEXT, tipo TEXT, updated_ts INTEGER, payload TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, audience TEXT, for_user_email TEXT, read INTEGER DEFAULT 0, ts INTEGER, payload TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS acervo (id TEXT PRIMARY KEY, payload TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT, type TEXT, size INTEGER, created_at TEXT DEFAULT (datetime('now')))",
        "CREATE TABLE IF NOT EXISTS file_chunks (file_id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (file_id, seq))",
        "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, email TEXT NOT NULL, expires_ts INTEGER NOT NULL)",
        "CREATE TABLE IF NOT EXISTS login_attempts (email TEXT PRIMARY KEY, fails INTEGER NOT NULL, first_ts INTEGER NOT NULL)",
      ];
      // Parte essencial (tabelas e contas): uma nova tentativa se o banco falhar de passagem.
      for (let tentativa = 1; ; tentativa++) {
        try {
          for (const sql of ddl) await env.DB.exec(sql, []);
          await secureAccounts(env);
          break;
        } catch (e) {
          console.log(`[erro] preparo do banco, tentativa ${tentativa}:`, String((e && e.message) || e).slice(0, 300));
          if (tentativa >= 2) throw e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      // Migrações de dados (idempotentes, já aplicadas em produção): se falharem, o servidor
      // segue funcionando e a próxima instância tenta de novo — nunca derrubam o login.
      for (const [nome, migrar] of [["normalizarAcervo", normalizarAcervo], ["encurtarProtocolos", encurtarProtocolos], ["migrarStatusAntigos", migrarStatusAntigos]]) {
        try { await migrar(env); } catch (e) { console.log(`[erro] migração ${nome}:`, String((e && e.message) || e).slice(0, 300)); }
      }
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

/* Garante que nenhuma conta use senha publicada e semeia os admins num banco vazio.
 * A nova senha vem do segredo SEED_ADMIN_PASSWORD; sem ele, a conta fica sem senha
 * (login bloqueado) até um gestor definir outra. */
async function secureAccounts(env) {
  const seedPw = env.SEED_ADMIN_PASSWORD && !BLOCKED_PASSWORDS.includes(env.SEED_ADMIN_PASSWORD)
    ? env.SEED_ADMIN_PASSWORD : "";
  const r = await env.DB.query("SELECT email, password, role FROM users", []);
  const rows = r.rows || [];
  for (const u of rows) {
    let blocked = false;
    for (const bad of BLOCKED_PASSWORDS) if (await verifyPassword(bad, u.password)) blocked = true;
    if (blocked) {
      await env.DB.exec("UPDATE users SET password = ? WHERE email = ?", [seedPw ? await hashPassword(seedPw) : "", u.email]);
      await env.DB.exec("DELETE FROM sessions WHERE email = ?", [u.email]);
    }
  }
  if (!rows.some((u) => STAFF.includes(u.role)) && seedPw) {
    for (const a of SEED_ADMINS) await upsertUser(env, { ...a, password: seedPw, status: "Ativo" });
  }
}

/* --------------------------------- helpers --------------------------------- */
const lower = (s) => String(s || "").trim().toLowerCase();
const stripPw = ({ password, ...rest }) => rest;
const parse = (s, def = null) => {
  try {
    return JSON.parse(s);
  } catch {
    return def;
  }
};
const str = (v, max = 300) => String(v == null ? "" : v).trim().slice(0, max);
const onlyDigits = (s) => String(s || "").replace(/\D/g, "");
function cnpjValido(d) {
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => {
    let soma = 0, peso = n - 7;
    for (let i = 0; i < n; i++) { soma += Number(d[i]) * peso--; if (peso < 2) peso = 9; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}
const fmtCnpj = (d) => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || ""));
// Datas no fuso de Brasília (o worker roda em UTC).
const fmtBR = (ts) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ts));
const fmtBRFull = (ts) => new Date(ts).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

function randomToken(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}
const sessionCookie = (token, maxAgeS) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeS}`;

/* ----------------------------------- senha ---------------------------------- *
 * Hash de senha via PBKDF2-SHA256 (Web Crypto — crypto.subtle). Formato armazenado:
 * pbkdf2$<iterações>$<salt em base64>$<hash em base64>. Contas legadas em texto puro
 * são migradas para hash no primeiro login bem-sucedido. */
const PBKDF2_ITERATIONS = 100000;

function bufToB64(buf) {
  let bin = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function deriveBits(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256,
  );
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await deriveBits(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bufToB64(salt)}$${bufToB64(bits)}`;
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function isHashed(stored) {
  return typeof stored === "string" && stored.startsWith("pbkdf2$");
}
async function verifyPassword(password, stored) {
  if (!stored || !password) return false;
  if (isHashed(stored)) {
    const [, iterStr, saltB64, hashB64] = stored.split("$");
    const iterations = parseInt(iterStr, 10) || PBKDF2_ITERATIONS;
    const bits = await deriveBits(password, b64ToBuf(saltB64), iterations);
    return timingSafeEqual(new Uint8Array(bits), b64ToBuf(hashB64));
  }
  // Conta legada, senha ainda em texto puro no banco.
  return stored === password;
}
async function hashIfNeeded(password) {
  if (!password || isHashed(password)) return password || "";
  return hashPassword(password);
}
// Regra mínima para senhas novas definidas pela equipe.
function senhaFraca(pw) {
  return !pw || String(pw).length < 8 || BLOCKED_PASSWORDS.includes(pw);
}

/* --------------------------------- contas ---------------------------------- */
async function getUser(env, email) {
  const r = await env.DB.query("SELECT * FROM users WHERE email = ?", [lower(email)]);
  return r.rows && r.rows[0] ? r.rows[0] : null;
}

async function upsertUser(env, u) {
  const email = lower(u.email);
  if (!email) throw new Error("email required");
  const password = await hashIfNeeded(u.password);
  await env.DB.exec(
    `INSERT INTO users (email, password, name, role, status, cnpj, telefone, contato)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       password = excluded.password, name = excluded.name, role = excluded.role,
       status = excluded.status, cnpj = excluded.cnpj, telefone = excluded.telefone,
       contato = excluded.contato`,
    [
      email,
      password,
      u.name || "",
      u.role || "COLABORADOR",
      u.status || "Ativo",
      u.cnpj || "",
      u.telefone || "",
      u.contato || "",
    ],
  );
  return stripPw(await getUser(env, email));
}

async function listUsers(env) {
  const r = await env.DB.query("SELECT * FROM users ORDER BY created_at ASC", []);
  return (r.rows || []).map(stripPw);
}

/* -------------------------------- sessões ---------------------------------- */
async function createSession(env, email) {
  const token = randomToken();
  const now = Date.now();
  await env.DB.exec("DELETE FROM sessions WHERE expires_ts < ?", [now]);
  await env.DB.exec("INSERT INTO sessions (token, email, expires_ts) VALUES (?, ?, ?)", [token, lower(email), now + SESSION_TTL_MS]);
  return token;
}
function sessionToken(request) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return readCookie(request, SESSION_COOKIE);
}
// Usuário da equipe dono da sessão (ativo e com papel interno) — ou null.
async function staffUser(request, env) {
  const token = sessionToken(request);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const r = await env.DB.query("SELECT email, expires_ts FROM sessions WHERE token = ?", [token]);
  const s = r.rows && r.rows[0];
  if (!s || s.expires_ts < Date.now()) return null;
  const u = await getUser(env, s.email);
  if (!u || !STAFF.includes(u.role) || (u.status && u.status !== "Ativo")) return null;
  return { ...stripPw(u), token };
}

/* Limite de consultas públicas ("Acompanhar solicitação") por endereço de internet:
 * qualquer um dos três dados (e-mail, CNPJ ou protocolo) abre o chamado inteiro, e o
 * protocolo é sequencial — o limite impede varrer os protocolos em massa. Reusa a
 * tabela de tentativas de login com a chave "consulta:<ip>". Sem IP conhecido, não limita. */
const CONSULTA_MAX = 40;
const CONSULTA_JANELA_MS = 15 * 60 * 1000;
async function consultaLimitada(env, request) {
  const ip = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (!ip) return false;
  const chave = `consulta:${ip}`;
  const now = Date.now();
  const r = await env.DB.query("SELECT fails, first_ts FROM login_attempts WHERE email = ?", [chave]);
  const a = r.rows && r.rows[0];
  if (!a || now - a.first_ts >= CONSULTA_JANELA_MS) {
    await env.DB.exec("INSERT INTO login_attempts (email, fails, first_ts) VALUES (?, 1, ?) ON CONFLICT(email) DO UPDATE SET fails = 1, first_ts = excluded.first_ts", [chave, now]);
    return false;
  }
  if (a.fails >= CONSULTA_MAX) return true;
  await env.DB.exec("UPDATE login_attempts SET fails = fails + 1 WHERE email = ?", [chave]);
  return false;
}

async function loginThrottled(env, email) {
  const r = await env.DB.query("SELECT fails, first_ts FROM login_attempts WHERE email = ?", [email]);
  const a = r.rows && r.rows[0];
  return !!a && Date.now() - a.first_ts < LOGIN_WINDOW_MS && a.fails >= LOGIN_MAX_FAILS;
}
async function loginFailed(env, email) {
  const now = Date.now();
  const r = await env.DB.query("SELECT fails, first_ts FROM login_attempts WHERE email = ?", [email]);
  const a = r.rows && r.rows[0];
  if (!a || now - a.first_ts >= LOGIN_WINDOW_MS) {
    await env.DB.exec("INSERT INTO login_attempts (email, fails, first_ts) VALUES (?, 1, ?) ON CONFLICT(email) DO UPDATE SET fails = 1, first_ts = excluded.first_ts", [email, now]);
  } else {
    await env.DB.exec("UPDATE login_attempts SET fails = fails + 1 WHERE email = ?", [email]);
  }
}

/* -------------------------------- listagens -------------------------------- */
async function listRequests(env) {
  const r = await env.DB.query(
    "SELECT payload FROM requests ORDER BY updated_ts DESC",
    [],
  );
  return (r.rows || []).map((row) => parse(row.payload)).filter(Boolean);
}

async function listNotifications(env) {
  const r = await env.DB.query(
    "SELECT read, payload FROM notifications ORDER BY ts DESC",
    [],
  );
  return (r.rows || [])
    .map((row) => {
      const p = parse(row.payload);
      if (p) p.read = !!row.read;
      return p;
    })
    .filter(Boolean);
}

async function listAcervo(env) {
  const r = await env.DB.query("SELECT payload FROM acervo", []);
  return (r.rows || []).map((row) => parse(row.payload)).filter(Boolean);
}

async function getTemplates(env) {
  const r = await env.DB.query("SELECT v FROM kv WHERE k = 'templates'", []);
  return r.rows && r.rows[0] ? parse(r.rows[0].v) : null;
}

/* Configurações gerais (Configurações → Regras de negócio), em kv 'config'.
 * slaDias: prazo de análise das NOVAS solicitações (as abertas mantêm o prazo que receberam). */
const AVISOS_PADRAO = { abertura: true, status: true, documentos: true, chat: true };
// avisosV 2: o aviso de mensagem nova no chat passou a vir ligado — configuração salva antes
// disso (sem avisosV) tem o chat ligado uma única vez; quem desliga depois, em Configurações, é respeitado.
const AVISOS_VERSAO = 2;
const CANAL_PADRAO = "cadastro-fornecedor-b2b";
const CONFIG_PADRAO = { slaDias: 7, avisosSlack: AVISOS_PADRAO, canalSlack: CANAL_PADRAO };
// Nome do canal (com ou sem #) ou id (C…/G…).
const canalValido = (c) => typeof c === "string" && (/^#?[a-z0-9._-]{1,80}$/.test(c.trim()) || /^[CG][A-Z0-9]{6,}$/.test(c.trim()));
const slaDiasValido = (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 90;
const avisosValidos = (a, versao = AVISOS_VERSAO) => ({
  ...Object.fromEntries(Object.keys(AVISOS_PADRAO).map((k) => [k, a && typeof a[k] === "boolean" ? a[k] : AVISOS_PADRAO[k]])),
  ...(versao < AVISOS_VERSAO ? { chat: true } : {}),
});
async function getConfig(env) {
  const r = await env.DB.query("SELECT v FROM kv WHERE k = 'config'", []);
  const salvo = (r.rows && r.rows[0] && parse(r.rows[0].v)) || {};
  return {
    ...CONFIG_PADRAO,
    ...(slaDiasValido(salvo.slaDias) ? { slaDias: Number(salvo.slaDias) } : {}),
    avisosSlack: avisosValidos(salvo.avisosSlack, Number(salvo.avisosV) || 1),
    canalSlack: canalValido(salvo.canalSlack) ? salvo.canalSlack.trim() : CANAL_PADRAO,
  };
}

async function saveNotification(env, n) {
  await env.DB.exec(
    `INSERT INTO notifications (id, audience, for_user_email, read, ts, payload)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET read = excluded.read, payload = excluded.payload`,
    [n.id, n.audience || "", lower(n.forUserEmail || ""), n.read ? 1 : 0, n.ts || Date.now(), JSON.stringify(n)],
  );
}

/* ---------------------------------- files ---------------------------------- */
function randId() {
  return "f" + Date.now().toString(36) + randomToken(6);
}
async function fileInsert(env, { name, type, size, data }) {
  const id = randId();
  await env.DB.exec("INSERT INTO files (id, name, type, size) VALUES (?, ?, ?, ?)", [
    id,
    str(name, 200) || "arquivo",
    str(type, 100),
    Number(size) || 0,
  ]);
  let seq = 0;
  for (let i = 0; i < data.length; i += CHUNK) {
    await env.DB.exec(
      "INSERT INTO file_chunks (file_id, seq, data) VALUES (?, ?, ?)",
      [id, seq, data.slice(i, i + CHUNK)],
    );
    seq++;
  }
  return id;
}
async function fileResponse(env, id, download) {
  const meta = await env.DB.query("SELECT name, type FROM files WHERE id = ?", [id]);
  if (!meta.rows || !meta.rows[0]) return json({ error: "file_not_found" }, 404);
  const chunks = await env.DB.query(
    "SELECT data FROM file_chunks WHERE file_id = ? ORDER BY seq ASC",
    [id],
  );
  if (!chunks.rows || chunks.rows.length === 0)
    return json({ error: "file_empty" }, 404);
  const b64 = chunks.rows.map((r) => r.data).join("");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const name = (meta.rows[0].name || "arquivo").replace(/[^\w.\-]+/g, "_").slice(0, 120);
  const tipo = String(meta.rows[0].type || "").toLowerCase().split(";")[0].trim();
  const inline = !download && TIPOS_INLINE.has(tipo);
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": inline ? tipo : (tipo && !TIPO_ATIVO.test(tipo) ? tipo : "application/octet-stream"),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "x-content-type-options": "nosniff",
      "content-length": String(bytes.length),
      "cache-control": "private, max-age=3600",
    },
  });
}
function fileRefResponse(id, body) {
  return json({ id, name: body.name || "arquivo", type: body.type || "", size: Number(body.size) || 0, url: `/api/files/${id}` });
}

/* --------------------------- solicitação pública ---------------------------- */
/* Protocolo: CAD-AAAA-NNN (3 dígitos no mínimo; cresce sozinho depois de 999). O formato
 * antigo, com 6 dígitos (CAD-2026-000008), vira o curto (CAD-2026-008): no banco, uma vez
 * (encurtarProtocolos), e em toda entrada — consulta pública e gravação da equipe. */
const protocoloCurto = (id) => String(id || "").replace(/^(CAD-\d{4}-)0*(\d{3,})$/i, "$1$2");
/* Os status "Aprovada" e "Negada" saíram do processo: o chamado que ainda estiver neles vira
 * Concluída, uma vez, com um movimento explicando a troca (o histórico de aprovação/negativa
 * continua nos movimentos antigos e o SLA segue contado pela data da decisão). */
const STATUS_ANTIGOS = { APROVADA: "Aprovada", NEGADA: "Negada" };
async function migrarStatusAntigos(env) {
  const r = await env.DB.query("SELECT id, payload FROM requests WHERE status IN ('APROVADA', 'NEGADA')", []);
  for (const row of r.rows || []) {
    const req = parse(row.payload);
    if (!req || !STATUS_ANTIGOS[req.status]) continue;
    const now = Date.now();
    const decisao = [...(req.movimentos || [])].reverse().find((m) => m && m.status === req.status);
    const novo = {
      ...req,
      status: "CONCLUIDA",
      finalizadoTs: req.finalizadoTs || (decisao && decisao.ts) || req.ultimaAtualizTs || now,
      movimentos: [...(req.movimentos || []), {
        status: "CONCLUIDA", actor: "sistema", who: "Plataforma", ts: now,
        text: `Status "${STATUS_ANTIGOS[req.status]}" deixou de existir — chamado movido para Concluída.`,
      }],
    };
    await env.DB.exec("UPDATE requests SET status = ?, payload = ? WHERE id = ?", ["CONCLUIDA", JSON.stringify(novo), row.id]);
  }
}

async function encurtarProtocolos(env) {
  const r = await env.DB.query("SELECT id, payload FROM requests WHERE id GLOB 'CAD-[0-9][0-9][0-9][0-9]-0[0-9][0-9][0-9][0-9]*'", []);
  for (const row of r.rows || []) {
    const novoId = protocoloCurto(row.id);
    if (novoId === row.id) continue;
    const ja = await env.DB.query("SELECT 1 AS x FROM requests WHERE id = ?", [novoId]);
    if (ja.rows && ja.rows.length) continue;
    const req = parse(row.payload) || {};
    await env.DB.exec("UPDATE requests SET id = ?, payload = ? WHERE id = ?", [novoId, JSON.stringify({ ...req, id: novoId }), row.id]);
    // Notificações citam o protocolo no texto e em requestId.
    const n = await env.DB.query("SELECT id, payload FROM notifications WHERE payload LIKE ?", [`%${row.id}%`]);
    for (const nr of n.rows || []) {
      await env.DB.exec("UPDATE notifications SET payload = ? WHERE id = ?", [String(nr.payload).split(row.id).join(novoId), nr.id]);
    }
  }
}
async function nextCadastroId(env, year) {
  const r = await env.DB.query("SELECT id FROM requests WHERE id LIKE ?", [`CAD-${year}-%`]);
  const nums = (r.rows || []).map((x) => parseInt(String(x.id).split("-")[2], 10)).filter((n) => !isNaN(n));
  return (nums.length ? Math.max(...nums) : 0) + 1;
}

/* Documento do acervo → { link, arquivo }. O link (Drive) é opcional: basta o
 * arquivo enviado. Aceita o formato antigo (tipo "link"/"arquivo" + url). */
function acervoPartes(doc) {
  const arquivo = doc.arquivo && doc.arquivo.url ? doc.arquivo
    : doc.tipo === "arquivo" && doc.url ? { url: doc.url, name: doc.arquivoNome || "", type: doc.arquivoType || "" } : null;
  const link = doc.link !== undefined ? String(doc.link || "") : doc.tipo !== "arquivo" ? String(doc.url || "") : "";
  return { arquivo, link: /^https?:\/\//i.test(link) ? link : "" };
}
const acervoTemConteudo = (doc) => { const p = acervoPartes(doc); return !!(p.arquivo || p.link); };

/* Regra de empresa gocase (igual ao cliente, ver empresaDoFornecedor no App.jsx):
 * isento de IE ou venda de Gift (na mensagem) → Go Comércio; com IE → BB Indústria.
 * Vale para documentos que existem nas duas empresas (mesmo nome sem a empresa). */
const docNorm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const EMPRESA_TOK = { bb: "bb", industria: "bb", go: "go", comercio: "go" };
const docEmpresa = (nome) => { for (const t of docNorm(nome).split(" ")) if (EMPRESA_TOK[t]) return EMPRESA_TOK[t]; return null; };
const DOC_STOP = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "as", "os", "em", "para", "com", "na", "no", "ou", "por", "um", "uma", "copia", "via"]); // igual ao cliente
const docBase = (nome) => docNorm(nome).split(" ").filter((t) => t && !DOC_STOP.has(t) && !EMPRESA_TOK[t] && !/^\d+$/.test(t)).join(" ");
function empresaDoFornecedor(ie, mensagem) {
  if (/\bgifts?\b/.test(docNorm(mensagem))) return "go";
  const v = String(ie || "").trim().toUpperCase();
  return v === "ISENTO" ? "go" : v ? "bb" : null;
}
// Empresa e "documento" (nome sem a empresa) de um item do acervo. Itens novos trazem
// os campos `empresa` ("bb" | "go" | "") e `documento`; os antigos são lidos do nome.
const EMPRESA_NOME = { bb: "BB Indústria", go: "Go Comércio" };
const empresaDe = (doc) => (doc.empresa === "bb" || doc.empresa === "go" ? doc.empresa : doc.empresa === "" ? null : docEmpresa(doc.nome));
const baseDe = (doc) => docBase(doc.documento || doc.nome);
// Tira do nome as palavras da empresa ("BB", "Indústria", "Go", "Comércio") e separadores soltos.
function nomeSemEmpresa(nome) {
  let s = String(nome || "").replace(/\b(bb|ind[uú]stria|go|com[eé]rcio)\b/giu, " ").replace(/\s+/g, " ").trim();
  let antes;
  do { antes = s; s = s.replace(/^[\s—–\-\/|:·,()]+|[\s—–\-\/|:·,()]+$/g, "").replace(/[\s—–\-\/|]+\d+$/g, "").trim(); } while (s !== antes);
  return s || String(nome || "").trim();
}
const nomeComEmpresa = (documento, empresa) => (empresa ? `${documento} — ${EMPRESA_NOME[empresa]}` : documento);

/* Padroniza uma vez os documentos antigos do acervo (sem o campo `documento`) no
 * formato "Documento — Empresa", para os pares BB/Go se formarem pelo nome. */
async function normalizarAcervo(env) {
  for (const doc of await listAcervo(env)) {
    if (doc.documento !== undefined) continue;
    const empresa = docEmpresa(doc.nome) || "";
    const documento = empresa ? nomeSemEmpresa(doc.nome) : String(doc.nome || "").trim();
    const novo = { ...doc, documento, empresa, nome: nomeComEmpresa(documento, empresa), nomeOriginal: doc.nome };
    await env.DB.exec("UPDATE acervo SET payload = ? WHERE id = ?", [JSON.stringify(novo), doc.id]);
  }
}

// Documento de uma empresa que tem equivalente na outra: só vale se for da empresa da regra
// (sem empresa definida, nenhum dos dois é liberado automaticamente).
function docForaDaRegra(doc, acervo, empresa) {
  const e = empresaDe(doc);
  if (!e) return false;
  const temPar = acervo.some((o) => o.id !== doc.id && empresaDe(o) && empresaDe(o) !== e && baseDe(o) === baseDe(doc));
  return temPar && e !== empresa;
}
const fileIdFromUrl = (u) => (String(u || "").match(/^\/api\/files\/(f[0-9a-z]+)$/) || [])[1] || "";
const linkHttp = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "");

/* Documentos da solicitação que o fornecedor pode baixar:
 *  - envio automático: o documento do acervo ainda existe e continua com envio automático;
 *  - envio pela equipe (`liberado`): o arquivo anexado no chamado (`arquivoEnviado`)
 *    ou, se não houver, o arquivo/link atual do acervo.
 * O arquivo é servido por /api/public/entrega/:token/:docId; o link do Drive vai direto.
 * `_fileUrl` é interno (nunca vai na resposta). */
// Documento do acervo de um pedido: pelo id e, se o documento foi recriado no Acervo (id novo),
// pela dupla documento + empresa. Igual a docDoAcervo() no cliente.
function docDoAcervo(acervo, e) {
  return acervo.find((d) => String(d.id) === String(e.docId))
    || acervo.find((d) => baseDe(d) === baseDe(e) && (empresaDe(d) || "") === (empresaDe(e) || "")) || null;
}
async function itensEntrega(env, req) {
  if (!req.entregaToken) return [];
  const acervo = await listAcervo(env);
  return (req.docsEnviados || []).map((e) => {
    const doc = docDoAcervo(acervo, e);
    let arquivo = null, link = "";
    if (e.liberado) {
      if (e.arquivoEnviado && fileIdFromUrl(e.arquivoEnviado.url)) arquivo = e.arquivoEnviado;
      else if (doc) { const p = acervoPartes(doc); arquivo = p.arquivo; link = p.link; }
      if (linkHttp(e.linkEnviado)) link = e.linkEnviado;
    } else if (e.automatico && doc && doc.envioAutomatico) {
      const p = acervoPartes(doc); arquivo = p.arquivo; link = p.link;
    }
    if (!arquivo && !link) return null;
    const nome = e.nome || (doc && doc.nome) || "Documento";
    return {
      id: e.docId, nome, link,
      arquivo: arquivo ? { url: `/api/public/entrega/${req.entregaToken}/${encodeURIComponent(e.docId)}`, name: arquivo.name || nome, type: arquivo.type || "" } : null,
      _fileUrl: arquivo ? arquivo.url : "",
    };
  }).filter(Boolean);
}
const entregaPublica = async (env, req) => (await itensEntrega(env, req)).map(({ _fileUrl, ...item }) => item);

async function createCadastro(env, body, origem = "") {
  const digits = onlyDigits(body.cnpj);
  if (!cnpjValido(digits)) return json({ error: "invalid_cnpj" }, 400);
  const d = body.dados || {};
  const dados = {};
  for (const k of ["razaoSocial", "nomeFantasia", "inscricaoEstadual", "situacao", "nomeContato", "telefone", "email", "cep", "logradouro", "bairro", "municipio", "estado", "complemento", "fonte"]) dados[k] = str(d[k]);
  dados.estado = dados.estado.toUpperCase().slice(0, 2);
  const mensagem = str(body.mensagem, 4000);
  // E-mail de quem está pedindo (pode não ser o e-mail do CNPJ na Receita): contato e chave de acompanhamento.
  const emailSolicitante = lower(str(body.emailSolicitante, 200));
  if (!emailValido(emailSolicitante)) return json({ error: "invalid_email" }, 400);
  const anexos = (Array.isArray(body.anexos) ? body.anexos : []).slice(0, 20)
    .filter((a) => a && /^\/api\/files\/f[0-9a-z]+$/.test(String(a.url || "")))
    .map((a) => ({ id: str(a.id, 60), name: str(a.name, 200), type: str(a.type, 100), size: Number(a.size) || 0, url: a.url }));
  const wanted = new Set((Array.isArray(body.docsSolicitados) ? body.docsSolicitados : []).map(String));
  const acervo = await listAcervo(env);
  const docs = acervo.filter((doc) => wanted.has(String(doc.id)));
  const empresa = empresaDoFornecedor(dados.inscricaoEstadual, mensagem); // "bb" | "go" | null
  // Lista colada pelo fornecedor: o texto original e os itens que não bateram com o acervo.
  const listaDocumentos = str(body.listaDocumentos, 4000);
  const docsNaoEncontrados = (Array.isArray(body.docsNaoEncontrados) ? body.docsNaoEncontrados : []).slice(0, 40).map((x) => str(x, 200)).filter(Boolean);
  const docsEnviados = docs.map((doc) => {
    const p = acervoPartes(doc);
    const fora = docForaDaRegra(doc, acervo, empresa);
    return {
      docId: doc.id, nome: doc.nome,
      url: p.arquivo ? p.arquivo.url : p.link, link: p.link,
      tipo: p.arquivo ? "arquivo" : "link", arquivoType: p.arquivo ? p.arquivo.type || "" : "",
      automatico: !fora && !!doc.envioAutomatico && acervoTemConteudo(doc),
      ...(fora ? { foraDaRegra: true } : {}),
    };
  });

  const now = Date.now();
  const year = fmtBR(now).slice(-4);
  const { slaDias } = await getConfig(env);
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const id = `CAD-${year}-${String((await nextCadastroId(env, year)) + tentativa).padStart(3, "0")}`;
    const req = {
      id, tipo: "Cadastro", status: "NOVA", resp: "—", sla: "DENTRO", origem: "publico",
      abertura: fmtBR(now), aberturaTs: now, prazo: fmtBR(now + slaDias * 86400000), slaDias,
      ultimaAtualiz: fmtBRFull(now), ultimaAtualizTs: now,
      parceiro: dados.nomeFantasia || dados.razaoSocial || `CNPJ ${fmtCnpj(digits)}`,
      cnpj: fmtCnpj(digits), uf: dados.estado || "—", email: emailSolicitante || dados.email, ie: dados.inscricaoEstadual,
      emailSolicitante,
      ownerEmail: emailSolicitante,
      dados,
      produto: "—", modelo: "—", nf: "—", venda: "—",
      problema: mensagem || "Solicitação de cadastro / homologação de parceiro.",
      mensagemCadastro: mensagem,
      anexos,
      docsSolicitados: docs.map((doc) => doc.nome),
      // automatico=true → liberado ao fornecedor na hora; os demais a equipe envia após a análise.
      docsEnviados,
      listaDocumentos, docsNaoEncontrados,
      empresaGocase: empresa || "",
      entregaToken: docsEnviados.some((e) => e.automatico) ? randomToken(24) : "",
    };
    try {
      await env.DB.exec(
        "INSERT INTO requests (id, owner_email, status, tipo, updated_ts, payload) VALUES (?, ?, ?, ?, ?, ?)",
        [id, req.ownerEmail, req.status, req.tipo, now, JSON.stringify(req)],
      );
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e))) continue; // outro envio levou o mesmo número
      throw e;
    }
    await saveNotification(env, {
      id: `n-${now}-${randomToken(3)}`, ts: now, read: false, audience: "interno", requestId: id, color: "#00B8D9",
      message: `Nova solicitação de cadastro recebida (${id}) de ${req.parceiro}.`,
    });
    // Mensagem principal do chamado no canal do Slack (nunca impede a abertura).
    try {
      const avisos = await avisarAbertura(env, req, origem);
      if (avisos.length) await gravarRequest(env, { ...req, avisos: [...(req.avisos || []), ...avisos] });
    } catch (e) { console.log("[slack] abertura", id, String(e && e.message)); }
    return json({ id, abertura: req.abertura, prazo: req.prazo, entregues: await entregaPublica(env, req) }, 201);
  }
  return json({ error: "busy" }, 503);
}

/* Acompanhamento público: basta UM entre e-mail do solicitante, CNPJ e protocolo
 * (informando mais de um, todos precisam bater).
 *  Qualquer um dos três dá acesso completo ao chamado (documentos liberados + `acesso`
 *  para o chat) — decisão do negócio. O protocolo é sequencial, por isso a rota tem
 *  limite de consultas por IP (consultaLimitada).
 * Nunca devolve dados cadastrais, mensagens ou anexos do fornecedor. */
async function publicStatus(env, id, cnpj, email) {
  const protocolo = protocoloCurto(str(id, 40).toUpperCase());
  const digits = onlyDigits(cnpj);
  const mail = lower(str(email, 200));
  if (!protocolo && !digits && !mail) return json({ error: "missing" }, 400);
  if (digits && !cnpjValido(digits)) return json({ error: "invalid_cnpj" }, 400);
  if (mail && !emailValido(mail)) return json({ error: "invalid_email" }, 400);
  let r;
  if (protocolo) r = await env.DB.query("SELECT payload FROM requests WHERE id = ?", [protocolo]);
  else if (mail) r = await env.DB.query(
    "SELECT payload FROM requests WHERE owner_email = ? OR json_extract(payload, '$.emailSolicitante') = ? ORDER BY updated_ts DESC LIMIT 30",
    [mail, mail],
  );
  else r = await env.DB.query(
    "SELECT payload FROM requests WHERE json_extract(payload, '$.cnpj') IN (?, ?) ORDER BY updated_ts DESC LIMIT 30",
    [fmtCnpj(digits), digits],
  );
  const reqs = (r.rows || []).map((row) => parse(row.payload)).filter(Boolean)
    .filter((req) => !digits || onlyDigits(req.cnpj) === digits)
    .filter((req) => !mail || lower(req.emailSolicitante || req.ownerEmail) === mail);
  if (!reqs.length) return json({ error: "not_found" }, 404);
  const resultados = [];
  for (const req of reqs) {
    resultados.push({
      id: req.id, status: req.status, abertura: req.abertura, prazo: req.prazo, ultimaAtualiz: req.ultimaAtualiz || req.abertura,
      // Qualquer um dos três dados dá acesso ao chamado: documentos liberados e chat.
      entregues: await entregaPublica(env, req), acesso: await garantirAcesso(env, req),
    });
  }
  return json({ resultados });
}

// Arquivo de um documento liberado (automático ou pela equipe), para quem tem o token da solicitação.
async function entregaArquivo(env, token, docId) {
  if (!/^[0-9a-f]{48}$/.test(token)) return json({ error: "not_found" }, 404);
  const r = await env.DB.query("SELECT payload FROM requests WHERE json_extract(payload, '$.entregaToken') = ?", [token]);
  const req = r.rows && r.rows[0] ? parse(r.rows[0].payload) : null;
  if (!req) return json({ error: "not_found" }, 404);
  const item = (await itensEntrega(env, req)).find((e) => String(e.id) === docId && e.arquivo);
  const fileId = item ? fileIdFromUrl(item._fileUrl) : "";
  if (!fileId) return json({ error: "not_found" }, 404);
  const res = await fileResponse(env, fileId, false);
  res.headers.set("cache-control", "no-store"); // cancelar o envio precisa valer na hora
  return res;
}

/* ------------------------ chamado aberto ao fornecedor ------------------------ *
 * Quem consulta por e-mail do solicitante ou CNPJ recebe o `acessoToken` do chamado
 * (aleatório, criado na primeira consulta) e com ele abre o chamado: status, datas,
 * documentos liberados e o chat com a equipe. Nunca vê a linha do tempo interna,
 * dados cadastrais nem anexos do formulário. */
const CHAT_MAX_MSGS = 500;
const CHAT_MAX_ANEXOS = 5;

async function getRequest(env, id) {
  const r = await env.DB.query("SELECT payload FROM requests WHERE id = ?", [id]);
  return r.rows && r.rows[0] ? parse(r.rows[0].payload) : null;
}
async function gravarRequest(env, req) {
  await env.DB.exec(
    "UPDATE requests SET status = ?, updated_ts = ?, payload = ? WHERE id = ?",
    [req.status || "", req.ultimaAtualizTs || Date.now(), JSON.stringify(req), req.id],
  );
}
async function requestPorAcesso(env, token) {
  if (!/^[0-9a-f]{48}$/.test(String(token || ""))) return null;
  const r = await env.DB.query("SELECT payload FROM requests WHERE json_extract(payload, '$.acessoToken') = ?", [token]);
  return r.rows && r.rows[0] ? parse(r.rows[0].payload) : null;
}
// Junta o chamado gravado pela equipe com o que está no banco: mensagens e movimentos
// que só existem no banco (ex.: o fornecedor escreveu enquanto a tela estava aberta)
// são mantidos; tokens de acesso/entrega nunca se perdem.
function mesclarChamado(atual, recebido) {
  if (!atual) return recebido;
  // Para a mesma chave, fica a versão alterada por último (`alteradoTs` = edição/exclusão):
  // assim a tela da equipe não desfaz a edição ou exclusão que o solicitante fez.
  const unir = (a, b, chave) => {
    const vistos = new Map();
    for (const x of [...(a || []), ...(b || [])]) {
      if (!x) continue;
      const k = chave(x), atualX = vistos.get(k);
      if (!atualX || (x.alteradoTs || 0) >= (atualX.alteradoTs || 0)) vistos.set(k, x);
    }
    return [...vistos.values()].sort((x, y) => (x.ts || 0) - (y.ts || 0));
  };
  return {
    ...recebido,
    chat: unir(atual.chat, recebido.chat, (m) => m.id || `${m.ts}|${m.texto}`),
    movimentos: unir(atual.movimentos, recebido.movimentos, (m) => `${m.ts}|${m.status}|${m.text}`),
    acessoToken: recebido.acessoToken || atual.acessoToken || "",
    entregaToken: recebido.entregaToken || atual.entregaToken || "",
    avisos: atual.avisos || [], // histórico de avisos ao solicitante: só o servidor escreve
    ...(atual.slackThread ? { slackThread: atual.slackThread } : {}),
    ...(atual.slackUsuarioId ? { slackUsuarioId: atual.slackUsuarioId } : {}),
  };
}
/* -------------------------- avisos no canal do Slack -------------------------- *
 * Tudo vai para o canal da equipe (config.canalSlack, padrão #cadastro-fornecedor-b2b):
 *   abertura   — nova solicitação: mensagem principal do chamado no canal (req.slackThread);
 *   status     — mudança de etapa (Aguardando devolutiva leva o que enviar);
 *   documentos — documento liberado pela equipe;
 *   chat       — mensagem nova da equipe no chat (desligado por padrão).
 * As três últimas são respostas na conversa (thread) da mensagem principal; chamado sem
 * mensagem principal (ex.: aberto antes do Slack) ganha uma na primeira atualização.
 * Toda mensagem marca o solicitante (<@id>, achado pelo e-mail da abertura; sem conta no
 * Slack, vai o e-mail em texto). Liga/desliga e canal em Configurações (config.avisosSlack,
 * config.canalSlack). Token de bot (xoxb-…): segredo SLACK_API do GoDeploy (nunca no código); sem ele
 * nada é enviado. Escopos do app do Slack (e só estes):
 *   users:read + users:read.email → slackUsuarioPorEmail() (users.lookupByEmail)
 *   chat:write                    → slackPostar()          (chat.postMessage)
 * O app precisa estar no canal (/invite @app). Cada aviso fica em req.avisos (com chave,
 * para não repetir se a tela gravar o chamado de novo). */
const ROTULO_STATUS = {
  NOVA: "Nova", EM_ANALISE: "Em análise", AGUARDANDO: "Aguardando devolutiva",
  JURIDICO: "Submetido ao Jurídico", FISCAL: "Submetido ao Fiscal", FINANCEIRO: "Submetido ao Financeiro",
  CONCLUIDA: "Concluída", RECADASTRO: "Recadastro",
};
const SLACK_URL = (env) => env.SLACK_API_BASE || "https://slack.com/api"; // SLACK_API_BASE só para testes locais
// Token do bot: segredo SLACK_API (ou SLACK_BOT_TOKEN). Só vale token de bot/app do Slack (xox…);
// um link de webhook (https://hooks.slack.com/…) não serve — não marca pessoas nem responde em conversa.
const slackToken = (env) => String(env.SLACK_API || env.SLACK_BOT_TOKEN || "").trim();
function slackTipo(env) {
  const t = slackToken(env);
  if (!t) return "";
  if (/^xox[bpa]-/.test(t)) return "bot";
  if (/^https:\/\/hooks\.slack\.com\//.test(t)) return "webhook";
  return "desconhecido";
}
const slackPronto = (env) => slackTipo(env) === "bot";
async function slackChamar(env, metodo, opcoes) {
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), 6000);
  try {
    const r = await fetch(`${SLACK_URL(env)}/${metodo}`, {
      ...opcoes, signal: controle.signal,
      headers: { Authorization: `Bearer ${slackToken(env)}`, ...(opcoes.headers || {}) },
    });
    const j = await r.json().catch(() => ({}));
    return j && j.ok ? j : { ok: false, error: (j && j.error) || `http_${r.status}` };
  } catch (e) {
    return { ok: false, error: e && e.name === "AbortError" ? "timeout" : "rede" };
  } finally { clearTimeout(tempo); }
}
// Escopos users:read + users:read.email.
async function slackUsuarioPorEmail(env, email) {
  const j = await slackChamar(env, `users.lookupByEmail?email=${encodeURIComponent(email)}`, { method: "GET" });
  return j.ok && j.user ? { id: j.user.id } : { erro: j.error === "users_not_found" ? "não encontrado no Slack" : `Slack: ${j.error}` };
}
const ERRO_SLACK = { not_in_channel: "o app não está no canal (convide com /invite)", channel_not_found: "canal não encontrado", is_archived: "canal arquivado" };
// Escopo chat:write. Com threadTs, responde na conversa da mensagem principal.
async function slackPostar(env, canal, texto, threadTs) {
  const j = await slackChamar(env, "chat.postMessage", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ channel: canal, text: texto, unfurl_links: false, ...(threadTs ? { thread_ts: threadTs } : {}) }),
  });
  return j.ok ? { ts: j.ts, canal: j.channel || canal } : { erro: `Slack: ${ERRO_SLACK[j.error] || j.error}` };
}
const slackEscapar = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const canalDestino = (c) => (/^[CG][A-Z0-9]{6,}$/.test(c) ? c : `#${String(c || CANAL_PADRAO).replace(/^#/, "")}`);

// Como marcar o solicitante: <@id> se ele tem conta no Slack; senão o e-mail em texto.
async function marcacaoSolicitante(env, req) {
  const email = lower(req.emailSolicitante || req.ownerEmail || "");
  if (!emailValido(email)) return { texto: "(solicitante sem e-mail)", email: "" };
  if (req.slackUsuarioId) return { texto: `<@${req.slackUsuarioId}>`, email, id: req.slackUsuarioId };
  const u = await slackUsuarioPorEmail(env, email);
  if (u.id) req.slackUsuarioId = u.id;
  return u.id ? { texto: `<@${u.id}>`, email, id: u.id } : { texto: email, email, aviso: u.erro };
}
function textoAbertura(req, quem, origem) {
  const empresa = { bb: "BB Indústria", go: "Go Comércio" }[req.empresaGocase] || "a definir";
  return [
    `:new: *Nova solicitação de cadastro ${req.id}*`,
    `*Cliente:* ${slackEscapar(req.parceiro || "")} · CNPJ ${slackEscapar(req.cnpj || "—")} · ${slackEscapar(req.uf || "—")}`,
    `*Solicitante:* ${quem}`,
    `*Empresa gocase:* ${empresa} · *Prazo:* ${slackEscapar(req.prazo || "—")}`,
    origem ? `<${origem}/|Abrir a plataforma> · as atualizações deste chamado ficam nesta conversa` : "",
  ].filter(Boolean).join("\n");
}
// Garante a mensagem principal do chamado no canal (grava req.slackThread).
async function garantirMensagemPrincipal(env, req, cfg, quem, origem) {
  if (req.slackThread && req.slackThread.ts) return {};
  const r = await slackPostar(env, canalDestino(cfg.canalSlack), textoAbertura(req, quem.texto, origem));
  if (r.erro) return r;
  req.slackThread = { canal: r.canal, ts: r.ts };
  return {};
}
const registrarAviso = (a, quem, erro) => ({
  chave: a.chave, tipo: a.tipo, canal: "slack", para: quem.email, ts: Date.now(),
  ...(erro ? { erro } : { ok: true }), ...(!erro && quem.aviso ? { obs: `solicitante ${quem.aviso} — marcado pelo e-mail` } : {}),
});

// Nova solicitação (POST /api/public/cadastro): mensagem principal no canal.
async function avisarAbertura(env, req, origem) {
  if (!slackPronto(env)) return [];
  const cfg = await getConfig(env);
  if (!cfg.avisosSlack.abertura) return [];
  const quem = await marcacaoSolicitante(env, req);
  const r = await garantirMensagemPrincipal(env, req, cfg, quem, origem);
  return [registrarAviso({ chave: "abertura", tipo: "abertura" }, quem, r.erro)];
}

// O que mudou entre a versão do banco e a gravada agora, já filtrado pelas preferências.
function avisosPendentes(anterior, req, prefs, origem = "") {
  if (!anterior) return [];
  const lista = [];
  if (prefs.status && anterior.status !== req.status && ROTULO_STATUS[req.status]) {
    const mov = [...(req.movimentos || [])].reverse().find((m) => m && m.status === req.status);
    const detalhe = req.status === "AGUARDANDO" && mov && mov.text ? mov.text : "";
    lista.push({ chave: `status:${req.status}:${(mov && mov.ts) || req.ultimaAtualizTs || ""}`, tipo: "status",
      linha: `etapa atualizada: *${ROTULO_STATUS[anterior.status] || anterior.status}* → *${ROTULO_STATUS[req.status]}*.${detalhe ? `\n> ${slackEscapar(detalhe)}` : ""}` });
  }
  if (prefs.documentos) {
    const antes = new Set((anterior.docsEnviados || []).filter((e) => e.liberado).map((e) => String(e.docId)));
    for (const e of req.docsEnviados || []) {
      if (e.liberado && !antes.has(String(e.docId)))
        lista.push({ chave: `doc:${e.docId}:${e.liberadoTs || ""}`, tipo: "documento",
          linha: `documento liberado: *${slackEscapar(e.nome || "documento")}* — baixe em "Acompanhar solicitação".` });
    }
  }
  if (prefs.chat) {
    // Mensagem da equipe que o solicitante ainda não tinha: um aviso por gravação (com a
    // contagem), sem repetir o texto no canal — ele lê no chat do chamado.
    const antes = new Set((anterior.chat || []).map((m) => m && m.id));
    const novas = (req.chat || []).filter((m) => m && m.id && m.role !== "cliente" && !m.excluida && !antes.has(m.id));
    if (novas.length)
      lista.push({ chave: `chat:${novas[novas.length - 1].id}`, tipo: "chat",
        linha: `${novas.length > 1 ? `você tem ${novas.length} novas mensagens` : "você tem uma nova mensagem"} da equipe gocase para ler no chat do chamado. <${origem}/|Abrir "Acompanhar solicitação"> e use o protocolo ${req.id} ou o seu e-mail.` });
  }
  const enviados = new Set((req.avisos || []).map((a) => a.chave));
  return lista.filter((a) => !enviados.has(a.chave));
}
// Atualização gravada pela equipe (PUT /api/requests/:id): respostas na conversa do chamado.
async function avisarSolicitante(env, anterior, req, origem) {
  if (!slackPronto(env)) return [];
  const cfg = await getConfig(env);
  const pendentes = avisosPendentes(anterior, req, cfg.avisosSlack, origem);
  if (!pendentes.length) return [];
  const quem = await marcacaoSolicitante(env, req);
  const principal = await garantirMensagemPrincipal(env, req, cfg, quem, origem);
  if (principal.erro) return pendentes.map((a) => registrarAviso(a, quem, principal.erro));
  const resultado = [];
  for (const a of pendentes) {
    const envio = await slackPostar(env, req.slackThread.canal, `${quem.texto} ${a.linha}`, req.slackThread.ts);
    resultado.push(registrarAviso(a, quem, envio.erro));
  }
  return resultado;
}

async function garantirAcesso(env, req) {
  if (req.acessoToken) return req.acessoToken;
  req.acessoToken = randomToken(24);
  await gravarRequest(env, { ...req, ultimaAtualizTs: req.ultimaAtualizTs || req.aberturaTs });
  return req.acessoToken;
}
// Visão do fornecedor: anexos do chat apontam para a rota pública do próprio chamado.
// "karliene.oliveira@gocase.com" → "Karliene Oliveira" (igual a nomeDoEmail no cliente).
function nomeDoEmail(email) {
  const local = String(email || "").split("@")[0].split("+")[0];
  return local.split(/[._\-+\d]+/).filter(Boolean)
    .map((p, i) => (i > 0 && ["da", "de", "do", "das", "dos", "e"].includes(p.toLowerCase()) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())).join(" ");
}
// Nome de quem pede o cadastro, mostrado no chat: vem do e-mail do solicitante.
const nomeSolicitante = (req) => nomeDoEmail(req.emailSolicitante) || (req.dados && req.dados.nomeContato) || req.parceiro || "Solicitante";
function chatPublico(req) {
  const token = req.acessoToken;
  return (req.chat || []).map((m) => ({
    id: m.id, ts: m.ts, role: m.role === "cliente" ? "cliente" : "equipe",
    autor: m.role === "cliente" ? nomeSolicitante(req) : (m.autor || "Equipe gocase"),
    excluida: !!m.excluida, editada: !!m.editadaTs && !m.excluida,
    texto: m.excluida ? "" : (m.texto || ""),
    arquivos: (m.excluida ? [] : (m.arquivos || [])).map((f) => {
      const fid = fileIdFromUrl(f.url);
      return fid ? { name: f.name || "arquivo", type: f.type || "", url: `/api/public/chamado/${token}/arquivo/${fid}` } : null;
    }).filter(Boolean),
  }));
}
async function chamadoPublico(env, token) {
  const req = await requestPorAcesso(env, token);
  if (!req) return json({ error: "not_found" }, 404);
  return json({
    id: req.id, status: req.status, abertura: req.abertura, prazo: req.prazo, ultimaAtualiz: req.ultimaAtualiz || req.abertura,
    parceiro: req.parceiro, chat: chatPublico(req), entregues: await entregaPublica(env, req),
  });
}
async function mensagemDoFornecedor(env, token, body) {
  const req = await requestPorAcesso(env, token);
  if (!req) return json({ error: "not_found" }, 404);
  const texto = str(body && body.texto, 4000);
  const arquivos = (Array.isArray(body && body.arquivos) ? body.arquivos : []).slice(0, CHAT_MAX_ANEXOS)
    .filter((a) => a && fileIdFromUrl(a.url))
    .map((a) => ({ name: str(a.name, 200) || "arquivo", type: str(a.type, 100), url: a.url }));
  if (!texto && !arquivos.length) return json({ error: "empty" }, 400);
  if ((req.chat || []).length >= CHAT_MAX_MSGS) return json({ error: "chat_full" }, 429);
  const now = Date.now();
  const autor = nomeSolicitante(req);
  const msg = { id: `msg-${now}-${randomToken(3)}`, ts: now, role: "cliente", autor, texto, arquivos, viaPortal: true };
  const reabrir = ["CONCLUIDA", "NEGADA"].includes(req.status);
  const novo = {
    ...req,
    chat: [...(req.chat || []), msg],
    ultimaAtualiz: fmtBRFull(now), ultimaAtualizTs: now,
    ...(reabrir ? {
      status: "EM_ANALISE",
      movimentos: [...(req.movimentos || []), { status: "EM_ANALISE", actor: "cliente", who: autor, ts: now, text: "Chamado reaberto automaticamente por nova mensagem do solicitante." }],
    } : {}),
  };
  await gravarRequest(env, novo);
  await saveNotification(env, {
    id: `n-${now}-${randomToken(3)}`, ts: now, read: false, audience: "interno", requestId: req.id, color: reabrir ? "#FFC247" : "#00B8D9",
    message: reabrir
      ? `Chamado ${req.id} REABERTO por nova mensagem do solicitante (${autor}): "${texto.slice(0, 60)}${texto.length > 60 ? "…" : ""}"`
      : `Nova mensagem de ${autor} (solicitante) no chamado ${req.id}: "${texto.slice(0, 60)}${texto.length > 60 ? "…" : ""}"`,
  });
  return json({ ok: true, reaberto: reabrir, status: novo.status, mensagem: chatPublico({ ...novo, chat: [msg] })[0] }, 201);
}
// Solicitante edita (PATCH {texto}) ou exclui (DELETE) uma mensagem DELE no chat.
// Excluir não apaga a linha: marca `excluida`, limpa texto e anexos e mostra "Mensagem apagada".
async function alterarMensagemDoSolicitante(env, token, msgId, metodo, body) {
  const req = await requestPorAcesso(env, token);
  if (!req) return json({ error: "not_found" }, 404);
  const msg = (req.chat || []).find((m) => m.id === msgId);
  if (!msg || msg.role !== "cliente" || msg.excluida) return json({ error: "not_found" }, 404);
  const now = Date.now();
  let novaMsg;
  if (metodo === "PATCH") {
    const texto = str(body && body.texto, 4000);
    if (!texto && !(msg.arquivos || []).length) return json({ error: "empty" }, 400);
    novaMsg = { ...msg, texto, editadaTs: now, alteradoTs: now };
  } else {
    novaMsg = { ...msg, texto: "", arquivos: [], excluida: true, excluidaTs: now, alteradoTs: now };
  }
  await gravarRequest(env, { ...req, chat: req.chat.map((m) => (m.id === msgId ? novaMsg : m)) });
  return json({ ok: true });
}

// Arquivo de uma mensagem do chat, só para quem tem o acesso daquele chamado.
async function arquivoDoChat(env, token, fileId) {
  const req = await requestPorAcesso(env, token);
  if (!req) return json({ error: "not_found" }, 404);
  const doChat = (req.chat || []).some((m) => !m.excluida && (m.arquivos || []).some((f) => fileIdFromUrl(f.url) === fileId));
  if (!doChat) return json({ error: "not_found" }, 404);
  const res = await fileResponse(env, fileId, false);
  res.headers.set("cache-control", "no-store");
  return res;
}

/* Consulta o CNPJ na base de clientes gocase (Datamart / Reseller) pelo proxy de dados
 * do GoDeploy. O proxy autentica com o cookie de sessão do GoDeploy de quem está
 * navegando — num app público ele pode não vir, e aí devolvemos found:false com o
 * motivo (a tela mostra "indisponível"). Só a equipe logada chama esta rota. */
async function resellerLookup(request, env, rawCnpj) {
  const digits = onlyDigits(rawCnpj);
  if (digits.length !== 14) return json({ found: false, error: "invalid_cnpj" }, 400);
  if (!env.PROXY_BASE_URL) return json({ found: false, error: "proxy_unavailable" });
  const formatted = fmtCnpj(digits);
  const params = new URLSearchParams({
    or: `(cpf_cnpj.eq.${digits},cpf_cnpj.eq.${formatted})`,
    select: "nome_completo,nome_fantasia,cpf_cnpj,incricao_estadual,contribuinte_icms",
    limit: "1",
  });
  // Repassa só os cookies da plataforma — nunca o nosso cookie de sessão.
  const cookie = (request.headers.get("Cookie") || "").split(";").map((c) => c.trim())
    .filter((c) => c && !c.startsWith(`${SESSION_COOKIE}=`)).join("; ");
  try {
    const upstream = await fetch(
      `${env.PROXY_BASE_URL}/datamart/raw.webgex_clientes_gocase?${params.toString()}`,
      { headers: { Cookie: cookie } },
    );
    if (upstream.status === 401) return json({ found: false, error: "not_authenticated" });
    if (!upstream.ok) return json({ found: false, error: "lookup_failed" });
    const rows = await upstream.json().catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return json({ found: false });
    return json({
      found: true, razaoSocial: row.nome_completo || "", nomeFantasia: row.nome_fantasia || row.nome_completo || "",
      cnpj: row.cpf_cnpj || formatted, inscricaoEstadual: row.incricao_estadual || "", contribuinteIcms: row.contribuinte_icms || "",
    });
  } catch (e) {
    return json({ found: false, error: "lookup_error" });
  }
}

/* --------------------------------- router ---------------------------------- */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (!path.startsWith("/api/")) return json({ error: "not_found" }, 404);
    if (path === "/api/health") return json({ ok: true }); // só diz que o servidor está de pé (não toca no banco)

    try {
      await ensureSchema(env);
    } catch (e) {
      console.log("[erro] banco indisponível ao preparar o esquema:", String((e && e.message) || e).slice(0, 300));
      return json({ error: "db_unavailable" }, 500);
    }

    try {
      /* ------------------------------ rotas abertas ------------------------------ */
      if (path === "/api/health") return json({ ok: true });

      if (path === "/api/public/acervo" && method === "GET") {
        const docs = (await listAcervo(env)).map((d) => ({ id: d.id, nome: d.nome, documento: d.documento || "", empresa: empresaDe(d) || "", descricao: d.descricao || "", envioAutomatico: !!d.envioAutomatico && acervoTemConteudo(d) }));
        return json({ acervo: docs });
      }

      if (path === "/api/public/files" && method === "POST") {
        const body = (await request.json().catch(() => null)) || null;
        if (!body || typeof body.data !== "string") return json({ error: "invalid_body" }, 400);
        const tipo = tipoArquivoPublico(body.name);
        if (!tipo) return json({ error: "file_type" }, 415);
        if (body.data.length > Math.ceil(PUBLIC_FILE_MAX / 3) * 4 + 4) return json({ error: "file_too_large" }, 413);
        const arquivo = { ...body, type: tipo }; // grava o tipo canônico (ex.: .csv sempre text/csv)
        return fileRefResponse(await fileInsert(env, arquivo), arquivo);
      }

      if (path === "/api/public/cadastro" && method === "POST") {
        const body = (await request.json().catch(() => null)) || null;
        if (!body) return json({ error: "invalid_body" }, 400);
        return await createCadastro(env, body, new URL(request.url).origin);
      }

      if (path.startsWith("/api/public/chamado/")) {
        const [token = "", sub = "", fileId = ""] = path.slice("/api/public/chamado/".length).split("/").map((x) => decodeURIComponent(x));
        if (!sub && method === "GET") return await chamadoPublico(env, token);
        if (sub === "mensagens" && !fileId && method === "POST") return await mensagemDoFornecedor(env, token, (await request.json().catch(() => null)) || {});
        if (sub === "mensagens" && fileId && (method === "PATCH" || method === "DELETE"))
          return await alterarMensagemDoSolicitante(env, token, fileId, method, (await request.json().catch(() => null)) || {});
        if (sub === "arquivo" && fileId && method === "GET") return await arquivoDoChat(env, token, fileId);
        return json({ error: "not_found" }, 404);
      }

      if (path.startsWith("/api/public/entrega/") && method === "GET") {
        const [token = "", docId = ""] = path.slice("/api/public/entrega/".length).split("/").map((x) => decodeURIComponent(x));
        return await entregaArquivo(env, token, docId);
      }

      if (path === "/api/public/status" && method === "GET") {
        if (await consultaLimitada(env, request)) return json({ error: "throttled" }, 429);
        return await publicStatus(env, url.searchParams.get("id") || "", url.searchParams.get("cnpj") || "", url.searchParams.get("email") || "");
      }

      if (path === "/api/login" && method === "POST") {
        const { email, password } = (await request.json().catch(() => ({}))) || {};
        const em = lower(email);
        if (!em || !password) return json({ error: "invalid" }, 401);
        if (await loginThrottled(env, em)) return json({ error: "throttled" }, 429);
        const u = await getUser(env, em);
        const ok = u && !BLOCKED_PASSWORDS.includes(password) && (await verifyPassword(password, u.password));
        if (!ok || !STAFF.includes(u.role)) { await loginFailed(env, em); return json({ error: "invalid" }, 401); }
        if (u.status && u.status !== "Ativo") return json({ error: "inactive" }, 403);
        await env.DB.exec("DELETE FROM login_attempts WHERE email = ?", [em]);
        // Conta antiga com senha em texto puro: migra para hash agora que a senha foi confirmada.
        if (!isHashed(u.password)) {
          await env.DB.exec("UPDATE users SET password = ? WHERE email = ?", [await hashPassword(password), u.email]);
        }
        const token = await createSession(env, u.email);
        return json({ user: stripPw(u), token }, 200, { "set-cookie": sessionCookie(token, SESSION_TTL_MS / 1000) });
      }

      if (path === "/api/logout" && method === "POST") {
        const token = sessionToken(request);
        if (token) await env.DB.exec("DELETE FROM sessions WHERE token = ?", [token]);
        return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
      }

      /* --------------------------- rotas da equipe --------------------------- */
      const me = await staffUser(request, env);
      if (!me) return json({ error: "unauthorized" }, 401);
      const { token: _t, ...meUser } = me;
      const isManager = MANAGERS.includes(me.role);

      if (path === "/api/me" && method === "GET") return json({ user: meUser });

      if (path === "/api/me/password" && method === "POST") {
        const { current, next } = (await request.json().catch(() => ({}))) || {};
        const u = await getUser(env, me.email);
        if (!(await verifyPassword(current || "", u.password))) return json({ error: "invalid_current" }, 400);
        if (senhaFraca(next)) return json({ error: "weak_password" }, 400);
        await env.DB.exec("UPDATE users SET password = ? WHERE email = ?", [await hashPassword(next), u.email]);
        await env.DB.exec("DELETE FROM sessions WHERE email = ? AND token <> ?", [u.email, me.token]);
        return json({ ok: true });
      }

      if (path === "/api/bootstrap" && method === "GET") {
        const [users, requests, notifications, templates, acervo, config] = await Promise.all([
          listUsers(env),
          listRequests(env),
          listNotifications(env),
          getTemplates(env),
          listAcervo(env),
          getConfig(env),
        ]);
        return json({ users, requests, notifications, templates, acervo, config: { ...config, slackConfigurado: slackPronto(env), slackTipo: slackTipo(env) } });
      }

      // Testa o token do Slack (auth.test: não posta nada, não precisa de escopo).
      if (path === "/api/slack/teste" && method === "POST") {
        if (!isManager) return json({ error: "forbidden" }, 403);
        const tipo = slackTipo(env);
        if (tipo !== "bot") return json({ ok: false, tipo, erro: tipo === "webhook" ? "o segredo é um link de webhook; precisa do token do bot (xoxb-…)" : tipo ? "o segredo não parece um token do Slack (xoxb-…)" : "segredo do Slack não cadastrado" });
        const j = await slackChamar(env, "auth.test", { method: "POST" });
        return json(j.ok ? { ok: true, tipo, app: j.user || "", equipe: j.team || "" } : { ok: false, tipo, erro: `Slack: ${j.error}` });
      }

      if (path === "/api/config" && method === "PUT") {
        if (!isManager) return json({ error: "forbidden" }, 403);
        const body = (await request.json().catch(() => null)) || null;
        if (!body || !slaDiasValido(body.slaDias)) return json({ error: "invalid_sla" }, 400);
        if (body.canalSlack !== undefined && !canalValido(body.canalSlack)) return json({ error: "invalid_channel" }, 400);
        const atualCfg = await getConfig(env);
        const config = { ...atualCfg, slaDias: Number(body.slaDias), avisosSlack: avisosValidos(body.avisosSlack), avisosV: AVISOS_VERSAO, canalSlack: body.canalSlack !== undefined ? body.canalSlack.trim() : atualCfg.canalSlack };
        await env.DB.exec(
          "INSERT INTO kv (k, v) VALUES ('config', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
          [JSON.stringify(config)],
        );
        return json({ ok: true, config });
      }

      if (path === "/api/users") {
        if (method === "GET") return json({ users: await listUsers(env) });
        if (method === "POST") {
          if (!isManager) return json({ error: "forbidden" }, 403);
          const body = (await request.json().catch(() => ({}))) || {};
          if (!lower(body.email) || !STAFF.includes(body.role)) return json({ error: "invalid_body" }, 400);
          if (await getUser(env, body.email)) return json({ error: "exists" }, 409);
          if (senhaFraca(body.password)) return json({ error: "weak_password" }, 400);
          return json({ user: await upsertUser(env, body) });
        }
      }
      if (path.startsWith("/api/users/") && method === "PATCH") {
        if (!isManager) return json({ error: "forbidden" }, 403);
        const email = decodeURIComponent(path.slice("/api/users/".length));
        const existing = await getUser(env, email);
        if (!existing) return json({ error: "not_found" }, 404);
        const changes = (await request.json().catch(() => ({}))) || {};
        const allowed = {};
        for (const k of ["name", "role", "status", "telefone", "contato"]) if (k in changes) allowed[k] = changes[k];
        if ("role" in allowed && !STAFF.includes(allowed.role) && allowed.role !== "CLIENTE") return json({ error: "invalid_role" }, 400);
        if ("password" in changes) {
          if (senhaFraca(changes.password)) return json({ error: "weak_password" }, 400);
          allowed.password = changes.password;
        }
        const user = await upsertUser(env, { ...existing, ...allowed, email });
        if (allowed.status && allowed.status !== "Ativo") await env.DB.exec("DELETE FROM sessions WHERE email = ?", [lower(email)]);
        return json({ user });
      }
      if (path.startsWith("/api/users/") && method === "DELETE") {
        if (!isManager) return json({ error: "forbidden" }, 403);
        const email = lower(decodeURIComponent(path.slice("/api/users/".length)));
        if (email === lower(me.email)) return json({ error: "self_delete" }, 400);
        await env.DB.exec("DELETE FROM users WHERE email = ?", [email]);
        await env.DB.exec("DELETE FROM sessions WHERE email = ?", [email]);
        return json({ ok: true });
      }

      if (path.startsWith("/api/requests/") && method === "PUT") {
        // Tela aberta antes da troca de protocolo ainda manda o formato longo: grava no curto.
        const id = protocoloCurto(decodeURIComponent(path.slice("/api/requests/".length)));
        const corpo = (await request.json().catch(() => null)) || null;
        if (!corpo || !corpo.id || protocoloCurto(corpo.id) !== id) return json({ error: "invalid_body" }, 400);
        // Tela aberta antes da troca de status ainda pode mandar Aprovada/Negada: vira Concluída.
        const recebido = { ...corpo, id, ...(STATUS_ANTIGOS[corpo.status] ? { status: "CONCLUIDA" } : {}) };
        // A tela da equipe grava o chamado inteiro: junta com o que está no banco para não
        // apagar mensagens que o fornecedor mandou enquanto a tela estava aberta.
        const anterior = await getRequest(env, id);
        const req = mesclarChamado(anterior, recebido);
        const avisos = await avisarSolicitante(env, anterior, req, new URL(request.url).origin);
        if (avisos.length) req.avisos = [...(req.avisos || []), ...avisos].slice(-100);
        await env.DB.exec(
          `INSERT INTO requests (id, owner_email, status, tipo, updated_ts, payload)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             owner_email = excluded.owner_email, status = excluded.status,
             tipo = excluded.tipo, updated_ts = excluded.updated_ts, payload = excluded.payload`,
          [
            id,
            lower(req.ownerEmail || ""),
            req.status || "",
            req.tipo || "",
            req.ultimaAtualizTs || req.aberturaTs || Date.now(),
            JSON.stringify(req),
          ],
        );
        return json({ ok: true });
      }

      if (path === "/api/notifications" && method === "POST") {
        const n = (await request.json().catch(() => null)) || null;
        if (!n || !n.id) return json({ error: "invalid_body" }, 400);
        await saveNotification(env, n);
        return json({ ok: true });
      }
      if (path === "/api/notifications/read" && method === "POST") {
        const { ids } = (await request.json().catch(() => ({}))) || {};
        if (Array.isArray(ids) && ids.length) {
          const placeholders = ids.map(() => "?").join(",");
          await env.DB.exec(
            `UPDATE notifications SET read = 1 WHERE id IN (${placeholders})`,
            ids,
          );
        }
        return json({ ok: true });
      }

      if (path === "/api/templates" && method === "PUT") {
        const body = (await request.json().catch(() => null)) || null;
        if (!body) return json({ error: "invalid_body" }, 400);
        await env.DB.exec(
          "INSERT INTO kv (k, v) VALUES ('templates', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
          [JSON.stringify(body)],
        );
        return json({ ok: true });
      }

      if (path === "/api/acervo" && method === "GET") {
        return json({ acervo: await listAcervo(env) });
      }
      if (path.startsWith("/api/acervo/")) {
        if (!isManager) return json({ error: "forbidden" }, 403);
        const id = decodeURIComponent(path.slice("/api/acervo/".length));
        if (method === "PUT") {
          const doc = (await request.json().catch(() => null)) || null;
          if (!doc) return json({ error: "invalid_body" }, 400);
          await env.DB.exec(
            "INSERT INTO acervo (id, payload) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
            [id, JSON.stringify({ ...doc, id })],
          );
          return json({ ok: true });
        }
        if (method === "DELETE") {
          await env.DB.exec("DELETE FROM acervo WHERE id = ?", [id]);
          return json({ ok: true });
        }
      }

      if (path === "/api/files" && method === "POST") {
        const body = (await request.json().catch(() => null)) || null;
        if (!body || typeof body.data !== "string")
          return json({ error: "invalid_body" }, 400);
        return fileRefResponse(await fileInsert(env, body), body);
      }
      if (path.startsWith("/api/files/") && method === "GET") {
        const id = decodeURIComponent(path.slice("/api/files/".length));
        return await fileResponse(env, id, url.searchParams.get("download") === "1");
      }

      if (path === "/api/reseller-lookup" && method === "GET") {
        return await resellerLookup(request, env, url.searchParams.get("cnpj") || "");
      }

      return json({ error: "not_found" }, 404);
    } catch (e) {
      console.log("[erro]", method, path, String((e && e.message) || e).slice(0, 300));
      return json({ error: "server_error" }, 500);
    }
  },
};
