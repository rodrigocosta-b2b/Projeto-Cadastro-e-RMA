/* gocase — Cadastro de Fornecedores.
   Plataforma separada do Service Desk (RMA): aqui ficam só os processos de
   solicitação de cadastro/homologação de fornecedores (portal do fornecedor +
   portal interno de análise), com o mesmo layout e estilo do Service Desk.
   Trocas e garantias continuam em https://gocase-service-desk.devgogroup.com/ */
import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Home, Plus, FileText, Building2, BookOpen, User as UserIcon,
  Search, Bell, LogOut, ChevronRight, ChevronDown, Clock, RefreshCw,
  CheckCircle2, XCircle, AlertTriangle, Paperclip, LayoutDashboard,
  Users, BarChart3, Settings, Filter, Image as ImageIcon, Sparkles,
  Send, ArrowLeft, ShieldCheck, FileCheck, Download, Phone, Mail,
  MapPin, Smartphone, MessageSquare, TrendingUp, Package, Check,
  Loader2, X, Film, FileText as FileIcon, ExternalLink, Maximize2, Minimize2, Save,
  Sun, Moon, Monitor, Eye, LayoutGrid, List, Menu, Pencil, FileSpreadsheet,
} from "lucide-react";
// recharts é carregado sob demanda (import dinâmico, ver useRecharts()) — é a maior
// fatia do bundle e só o Dashboard usa gráficos, então isolá-lo reduz o JS inicial
// baixado por todo mundo (inclusive quem só abre o portal do fornecedor).
let _rechartsPromise = null;
function loadRecharts() {
  if (!_rechartsPromise) _rechartsPromise = import("recharts");
  return _rechartsPromise;
}
function useRecharts() {
  const [mod, setMod] = useState(null);
  useEffect(() => {
    let alive = true;
    loadRecharts().then(m => { if (alive) setMod(m); });
    return () => { alive = false; };
  }, []);
  return mod;
}

/* ===================== Brand tokens — gocase ===================== */
// Paletas de tema. "coral" é o nome histórico da cor de destaque (hoje azul nos dois temas).
// page = fundo da página; bg = preenchimento suave de chips, colunas do quadro e balões.
// LIGHT: azul claro com fundo branco (sem o rosa antigo); danger é o vermelho semântico.
const LIGHT = {
  coral: "#3F7FE0", coralDark: "#2C63B8", coralSoft: "#E7F0FD",
  yellow: "#FFC247", ink: "#16213A", bg: "#F2F6FC", page: "#FFFFFF", line: "#E2E9F4",
  text: "#1E2A3D", muted: "#7A879C", cyan: "#00B8D9", violet: "#6C5CE7",
  green: "#1FBF75", danger: "#E5484D", accent: "#D7E600", surface: "#FFFFFF",
};
// DARK usa a paleta navy + amarelo-lima de referência (marca gogroup). "coral" vira o
// azul-marinho de destaque (era vermelho); "danger" carrega o vermelho semântico que
// antes vinha de coral (Negada, Fora do SLA, excluir), para não perder o sinal de alerta.
const DARK = {
  coral: "#3A6FC4", coralDark: "#0E1F44", coralSoft: "rgba(58,111,196,0.16)",
  yellow: "#FFC247", ink: "#0A1220", bg: "#0A1220", page: "#0A1220", line: "#223154",
  text: "#F2F5FB", muted: "#93A1C2", cyan: "#00B8D9", violet: "#8E7DF5",
  green: "#27C77F", danger: "#F76B62", accent: "#D7E600", surface: "#121D38",
};
// C é mutável: applyPalette troca os valores e os componentes leem os novos no próximo render.
const C = { ...LIGHT };
function applyPalette(mode) { Object.assign(C, mode === "dark" ? DARK : LIGHT); }
// Resolve o tema "auto" pelo horário (escuro das 18h às 6h).
function resolveTheme(pref) {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  const h = new Date().getHours();
  return (h >= 18 || h < 6) ? "dark" : "light";
}
// Aplica o tema salvo já no carregamento, antes do primeiro render (evita flash).
try {
  const _pref = (typeof localStorage !== "undefined" && localStorage.getItem("gocase_theme")) || "dark";
  const _res = resolveTheme(_pref);
  applyPalette(_res);
  if (typeof document !== "undefined") document.documentElement.setAttribute("data-theme", _res);
} catch (e) { }

// Status do chamado (na ordem das colunas do quadro). Aprovada/Negada saíram: os chamados
// antigos viraram Concluída (o worker migra uma vez) e só aparecem no histórico (STATUS_HIST).
// Recadastro abre um novo ciclo de análise, com prazo novo (ver confirmModal).
const STATUS = {
  NOVA:          { label: "Nova",                        color: C.cyan   },
  EM_ANALISE:    { label: "Em análise",                  color: C.violet },
  AGUARDANDO:    { label: "Aguardando devolutiva",       color: C.yellow },
  JURIDICO:      { label: "Submetido ao Jurídico",        color: "#7B5EA7" },
  FISCAL:        { label: "Submetido ao Fiscal",          color: "#0077B6" },
  FINANCEIRO:    { label: "Submetido ao Financeiro",      color: "#008B8B" },
  CONCLUIDA:     { label: "Concluída",                   color: "#8A8A99"},
  RECADASTRO:    { label: "Recadastro",                  color: "#F08C2E" },
};
// Para exibir status de movimentações antigas (linha do tempo, relatórios).
const STATUS_HIST = { ...STATUS, APROVADA: { label: "Aprovada", color: C.green }, NEGADA: { label: "Negada", color: C.danger } };
const SLA = {
  DENTRO: { label: "Dentro do SLA", color: C.green },
  PROXIMO: { label: "Próximo do venc.", color: C.yellow },
  VENCIDO: { label: "Fora do SLA", color: C.danger },
};

function relTime(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "agora";
  const m = Math.floor(s / 60); if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60); if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24); return `há ${d} d`;
}


/* ===================== UI atoms ===================== */
const Pill = ({ label, color }) => (
  <span style={{ background: color + "1f", color, border: `1px solid ${color}40` }}
    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap">{label}</span>
);
const Card = ({ children, className = "", style, onClick }) => (
  <div onClick={onClick} className={`rounded-2xl bg-white border ${className} ${onClick ? "cursor-pointer hover:shadow-md transition" : ""}`}
    style={{ borderColor: C.line, ...style }}>{children}</div>
);
const StatCard = ({ icon: Icon, label, value, color, onClick }) => (
  <Card onClick={onClick} className="p-5 flex items-center gap-4">
    <div className="rounded-xl p-3" style={{ background: color + "1a", color }}><Icon size={22} /></div>
    <div><div className="text-3xl font-bold" style={{ color: C.text }}>{value}</div>
      <div className="text-xs" style={{ color: C.muted }}>{label}</div></div>
  </Card>
);
/* ===================== Avisos na tela (notificação do sistema) ===================== */
/* A equipe é avisada na tela do computador (notificação do Windows/macOS) de cadastro novo e de
   mensagem do solicitante. Funciona com o portal aberto (pode estar minimizado ou em outra aba):
   o portal busca novidades a cada 20 s e compara com o que já tinha visto. É uma escolha por
   navegador/computador (localStorage) e precisa da permissão do navegador. */
const AVISO_TELA_KEY = "gocase_forn_aviso_tela_v1";
const avisoTelaSuportado = () => typeof window !== "undefined" && "Notification" in window;
const avisoTelaPermissao = () => (avisoTelaSuportado() ? window.Notification.permission : "unsupported");
const avisoTelaLigado = () => { try { return localStorage.getItem(AVISO_TELA_KEY) === "1"; } catch (e) { return false; } };
const definirAvisoTela = (on) => { try { if (on) localStorage.setItem(AVISO_TELA_KEY, "1"); else localStorage.removeItem(AVISO_TELA_KEY); } catch (e) { } };
const LOGO_SVG_AVISO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128"><rect width="64" height="64" rx="14" fill="#0E1F44"/><path d="M18 11h19l11 11v29a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4z" fill="#fff"/><path d="M37 11v8a3 3 0 0 0 3 3h8z" fill="#BFD4F6"/><rect x="20" y="25" width="18" height="3.5" rx="1.75" fill="#BFD4F6"/><rect x="20" y="32" width="13" height="3.5" rx="1.75" fill="#BFD4F6"/><rect x="20" y="39" width="8" height="3.5" rx="1.75" fill="#BFD4F6"/><circle cx="45" cy="46" r="11" fill="#3A6FC4" stroke="#0E1F44" stroke-width="3"/><path d="M40 46.2l3.6 3.6 6.6-7" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
let _iconeAviso = null;
// A notificação do sistema pede imagem raster: converte a logo em PNG uma vez.
function iconeAviso() {
  if (!_iconeAviso) _iconeAviso = new Promise((ok) => {
    try {
      const img = new Image();
      img.onload = () => { try { const c = document.createElement("canvas"); c.width = 128; c.height = 128; c.getContext("2d").drawImage(img, 0, 0, 128, 128); ok(c.toDataURL("image/png")); } catch (e) { ok(""); } };
      img.onerror = () => ok("");
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(LOGO_SVG_AVISO);
    } catch (e) { ok(""); }
  });
  return _iconeAviso;
}
async function mostrarAvisoTela({ titulo, corpo, tag, aoClicar }) {
  if (!avisoTelaSuportado() || window.Notification.permission !== "granted") return;
  try {
    const icon = await iconeAviso();
    const n = new window.Notification(titulo, { body: corpo, tag, ...(icon ? { icon } : {}) });
    n.onclick = () => { try { window.focus(); } catch (e) { } if (aoClicar) aoClicar(); try { n.close(); } catch (e) { } };
  } catch (e) { }
}
// O que apareceu desde a última busca: chamado novo e mensagem nova do solicitante. A 1ª busca
// só registra o que já existe (sem avisar); `base` guarda o que já foi visto.
function novidadesDosChamados(lista, base) {
  const out = [];
  for (const r of lista) {
    if (r.tipo !== "Cadastro") continue;
    if (!base.reqs.has(r.id)) {
      base.reqs.add(r.id);
      if (base.pronto) out.push({ id: r.id, tag: `gcf-req-${r.id}`, titulo: "Nova solicitação de cadastro", corpo: `${r.parceiro || "Cliente"} · ${r.id}\nSolicitante: ${nomeSolicitante(r)}` });
    }
    for (const m of r.chat || []) {
      if (!m || !m.id || m.role !== "cliente" || m.excluida || base.msgs.has(m.id)) continue;
      base.msgs.add(m.id);
      if (base.pronto) out.push({ id: r.id, tag: `gcf-msg-${m.id}`, titulo: `Mensagem de ${nomeSolicitante(r)} — ${r.id}`, corpo: String(m.texto || "(anexo)").slice(0, 140) });
    }
  }
  base.pronto = true;
  return out;
}

/* Logo da plataforma ("Ficha aprovada": ficha de cadastro com selo de check). O mesmo
   desenho é o ícone da aba (favicon em index.html). Cores fixas: funciona nos dois temas. */
const LogoMarca = ({ size = 30 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Logo gocase Cadastro de Fornecedores" className="shrink-0">
    <rect width="64" height="64" rx="14" fill="#0E1F44" />
    <path d="M18 11h19l11 11v29a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4z" fill="#FFFFFF" />
    <path d="M37 11v8a3 3 0 0 0 3 3h8z" fill="#BFD4F6" />
    <rect x="20" y="25" width="18" height="3.5" rx="1.75" fill="#BFD4F6" />
    <rect x="20" y="32" width="13" height="3.5" rx="1.75" fill="#BFD4F6" />
    <rect x="20" y="39" width="8" height="3.5" rx="1.75" fill="#BFD4F6" />
    <circle cx="45" cy="46" r="11" fill="#3A6FC4" stroke="#0E1F44" strokeWidth="3" />
    <path d="M40 46.2l3.6 3.6 6.6-7" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Btn = ({ children, onClick, variant = "solid", color = C.coral, icon: Icon, disabled = false }) => {
  const base = "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition";
  const style = variant === "solid" ? { background: color, color: "white" }
    : variant === "outline" ? { border: `1px solid ${color}`, color } : { color };
  return <button onClick={onClick} disabled={disabled} className={base} style={{ ...style, ...(disabled ? { opacity: 0.5, cursor: "not-allowed" } : {}) }}>{Icon && <Icon size={16} />}{children}</button>;
};
const Field = ({ label, value, onChange, type = "text", full, options }) => (
  <div className={full ? "sm:col-span-2" : ""}>
    <label className="text-xs font-semibold" style={{ color: C.muted }}>{label}</label>
    {options ? (
      <select value={value} onChange={onChange} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }}>
        {options.map(o => <option key={o}>{o}</option>)}
      </select>
    ) : (
      <input type={type} value={value} onChange={onChange} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }} />
    )}
  </div>
);

/* Upload real de arquivos — converte para base64 (data: URL) para persistência
   entre sessões. blob: URLs somem ao fechar a página; data: URLs sobrevivem
   no storage (localStorage / window.storage). Limite recomendado: ~3 MB por arquivo. */
// Planilha (CSV/XLSX/XLS) pelo tipo ou pela extensão — usado só para escolher o ícone.
const ehPlanilha = (ref) => /csv|spreadsheet|ms-excel/.test(String(ref?.type || "")) || /\.(csv|xlsx|xls)$/i.test(String(ref?.name || ""));
function FileUpload({ accept = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/pdf", hint = "Clique ou arraste para adicionar — imagens (JPG, PNG, WEBP), vídeos (MP4, MOV) e PDF", initial = [], onFiles, upload = (file) => db.uploadFile(file) }) {
  const [files, setFiles] = useState(initial);
  const [drag, setDrag] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef(null);

  const update = (next) => { setFiles(next); if (onFiles) onFiles(next); };
  const remove = (i) => update(files.filter((_, idx) => idx !== i));

  const add = async (list) => {
    setLoading(true); setErr("");
    try {
      // Cada arquivo vai para o banco nativo (env.DB) e volta com URL própria.
      const arr = await Promise.all(Array.from(list).map((file) => upload(file)));
      update([...files, ...arr]);
    } catch (e) {
      setErr(e && e.message ? e.message : "Não foi possível enviar o arquivo.");
    } finally {
      setLoading(false);
    }
  };

  const onDrop = (e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files?.length) add(e.dataTransfer.files); };
  const kb = (b) => b ? (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB") : "";

  return (
    <div>
      <input ref={inputRef} type="file" accept={accept} multiple className="hidden"
        onChange={e => { add(e.target.files); e.target.value = ""; }} />
      <div
        onClick={() => !loading && inputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className="rounded-xl border-2 border-dashed p-6 text-center text-sm cursor-pointer transition"
        style={{ borderColor: drag ? C.coral : C.line, background: drag ? C.coralSoft : "transparent", color: C.muted }}>
        {loading
          ? <><Loader2 className="mx-auto mb-2 animate-spin" size={20} style={{ color: C.coral }} />Convertendo arquivo…</>
          : <><Paperclip className="mx-auto mb-2" size={20} style={{ color: C.coral }} />
              {hint}</>
        }
      </div>
      {err && <div className="text-xs mt-2 font-semibold" style={{ color: C.danger }}>{err}</div>}
      {files.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
          {files.map((f, i) => {
            const isImg = f.type.startsWith("image"); const isVid = f.type.startsWith("video"); const isPdf = f.type.includes("pdf");
            return (
              <div key={i} className="relative rounded-xl border overflow-hidden" style={{ borderColor: C.line }}>
                <button onClick={() => remove(i)} className="absolute top-1 right-1 z-10 w-6 h-6 rounded-full flex items-center justify-center text-white" style={{ background: "rgba(30,30,42,.7)" }}><X size={13} /></button>
                <div className="h-24 flex items-center justify-center bg-gray-50">
                  {isImg ? <img src={f.preview || f.url} alt={f.name} className="h-full w-full object-cover" />
                    : isVid ? <video src={f.preview || f.url} className="h-full w-full object-cover" muted />
                      : <div style={{ color: C.coral }} className="flex flex-col items-center">{isPdf ? <FileIcon size={26} /> : ehPlanilha(f) ? <FileSpreadsheet size={26} style={{ color: C.green }} /> : <Paperclip size={26} />}</div>}
                </div>
                <div className="p-2">
                  <div className="text-xs font-medium truncate" style={{ color: C.text }}>{f.name}</div>
                  <div className="text-[10px] flex items-center gap-1" style={{ color: C.muted }}>{isVid && <Film size={10} />}{kb(f.size)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ===================== Contas & persistência ===================== */
// Contas da equipe interna. No site publicado, login e senha são validados no
// servidor (src/server.js) e as senhas nunca chegam ao navegador. As contas abaixo
// só existem no modo local (npm run dev / preview sem worker) — o servidor recusa
// esta senha de desenvolvimento.
const DB_KEY = "gocase_forn_users_v1";
const SESSION_KEY = "gocase_forn_session_v1"; // sessão do modo local
const SEED_USERS = [
  { email: "beatriz.nogueira@gocase.com", password: "dev-local-only", name: "Beatriz Nogueira", role: "ADMIN", status: "Ativo" },
  { email: "rodrigo.costa@gocase.com", password: "dev-local-only", name: "Rodrigo Costa", role: "ADMIN", status: "Ativo" },
  { email: "larissa.simoes@gocase.com", password: "dev-local-only", name: "Larissa Simões", role: "ADMIN", status: "Ativo" },
];
const isInterno = (role) => ["ADMIN", "GESTOR", "COLABORADOR"].includes(role);

// Armazenamento genérico (window.storage no Claude, localStorage no site publicado)
const REQ_KEY = "gocase_forn_requests_v1";
const NOTIF_KEY = "gocase_forn_notifs_v1";
const TPL_KEY = "gocase_forn_templates_v1";
const ACERVO_KEY = "gocase_forn_acervo_v1";
const CONFIG_KEY = "gocase_forn_config_v1";
// Configurações gerais (Configurações → Regras de negócio). slaDias: prazo das NOVAS solicitações.
// avisosSlack: o que vai para o canal do Slack (canalSlack), sempre marcando o solicitante.
// A abertura é a mensagem principal do chamado; os demais avisos respondem na conversa dela.
const CONFIG_PADRAO = { slaDias: 7, avisosSlack: { abertura: true, status: true, documentos: true, chat: true }, canalSlack: "cadastro-fornecedor-b2b" };
const AVISOS_SLACK = [
  ["abertura", "Nova solicitação", "Mensagem principal do chamado no canal, com cliente, CNPJ, empresa gocase e prazo."],
  ["status", "Mudança de etapa", "Resposta na conversa do chamado (ex.: Em análise → Submetido ao Jurídico). Em Aguardando devolutiva vai junto o que enviar."],
  ["documentos", "Documento liberado", "Resposta na conversa quando a equipe envia um documento ao solicitante."],
  ["chat", "Mensagem nova no chat", "Avisa o solicitante (marcando) que há mensagem da equipe para ler no chat. Um aviso por mensagem enviada; o texto não vai para o canal."],
];
// Acervo de documentos que o fornecedor pode pedir no cadastro. Gerenciado por
// admins/gestores na aba "Acervo de documentos". Cada item tem `documento` (nome sem a
// empresa), `empresa` ("bb" | "go" | "" = vale para as duas) e o nome exibido
// "Documento — Empresa" — é assim que os pares BB/Go se formam para a regra de empresa.
// Arquivo e link do Drive são opcionais; `envioAutomatico` libera o download na hora.
// (nome montado aqui sem depender de EMPRESA_NOME, que é declarado mais abaixo no arquivo)
const acervoItem = (id, documento, empresa, descricao) => ({ id, documento, empresa, nome: empresa ? `${documento} — ${{ bb: "BB Indústria", go: "Go Comércio" }[empresa]}` : documento, descricao, tipo: "link", url: "" });
const DEFAULT_ACERVO = [
  acervoItem("doc-cartao-cnpj-bb", "Cartão CNPJ", "bb", "Comprovante de inscrição no CNPJ (abr/2026)."),
  acervoItem("doc-cartao-cnpj-go", "Cartão CNPJ", "go", "Comprovante de inscrição no CNPJ (fev/2026)."),
  acervoItem("doc-contrato-social-bb", "Contrato Social", "bb", "Contrato social consolidado (14ª alteração)."),
  acervoItem("doc-contrato-social-go", "Contrato Social", "go", "Contrato social consolidado (20ª alteração)."),
  acervoItem("doc-inscricao-municipal-bb", "Inscrição Municipal", "bb", "Inscrição municipal (Itapeva)."),
  acervoItem("doc-inscricao-municipal-go90", "Inscrição Municipal", "go", "Inscrição municipal (GO 90)."),
  acervoItem("doc-alvara-bb", "Alvará de Funcionamento", "bb", "Alvará de funcionamento."),
  acervoItem("doc-alvara-go", "Alvará de Funcionamento", "go", "Alvará de funcionamento (venc. 31.12.2026)."),
  acervoItem("doc-cnd-rfb-bb", "CND RFB / Federal", "bb", "Certidão Negativa de Débitos federais."),
  acervoItem("doc-cnd-sefaz-bb", "CND SEFAZ / Estadual", "bb", "Certidão Negativa de Débitos estaduais."),
  acervoItem("doc-cnd-sefin-bb", "CND SEFIN / Municipal", "bb", "Certidão Negativa de Débitos municipais."),
  acervoItem("doc-balanco-contas-bb", "Balanço de Contas", "bb", "Balanço (1º tri/2025), assinado."),
  acervoItem("doc-balanco-contas-go", "Balanço de Contas", "go", "Demonstrações financeiras 31.12.2025, assinado."),
  acervoItem("doc-declaracao-faturamento-go", "Declaração de Faturamento", "go", "Declaração de faturamento 2025, assinada."),
  acervoItem("doc-comprovante-bancario-bb", "Comprovante Bancário", "bb", "Comprovante bancário assinado (dez/2025)."),
  acervoItem("doc-declaracao-bancaria-bb", "Declaração Bancária", "bb", "Declaração bancária."),
  acervoItem("doc-declaracao-conta-go", "Declaração Bancária", "go", "Declaração de abertura e manutenção de conta."),
  acervoItem("doc-minuta-contrato-b2b", "Minuta padrão — Contrato B2B", "", "Modelo padrão de contrato B2B."),
];
// Modelos de resposta rápida (e-mail automático ao cliente). Placeholders: {id} {cliente} {status}
const DEFAULT_TEMPLATES = {
  EM_ANALISE: "Olá {cliente}, recebemos sua solicitação {id} e ela está EM ANÁLISE pela nossa equipe. Em breve retornaremos com uma definição.",
  AGUARDANDO: "Olá {cliente}, para dar andamento à sua solicitação {id} precisamos de informações ou documentos complementares. Por favor, responda este contato com os dados solicitados.",
  CONCLUIDA: "Olá {cliente}, sua solicitação {id} foi CONCLUÍDA. Obrigado por contar com a gocase!",
  RECADASTRO: "Olá {cliente}, abrimos o RECADASTRO da sua solicitação {id}. Nossa equipe vai analisar as informações atualizadas e retorna em breve.",
};
function renderTemplate(tpl, { id, cliente, status }) {
  return (tpl || "").replace(/\{id\}/g, id || "").replace(/\{cliente\}/g, cliente || "cliente").replace(/\{status\}/g, status || "");
}
/* ===================== Banco de dados nativo (GoDeploy) =====================
   Todo registro do sistema é gravado no banco SQLite do GoDeploy (env.DB),
   através do worker src/server.js. Cada entidade (conta, solicitação,
   notificação, documento do acervo) é persistida individualmente.

   Acesso: rotas /api/public/* são abertas (formulário de cadastro e consulta de
   status); o resto exige a sessão da equipe (cookie HttpOnly emitido no login —
   o token também vai no header Authorization como reserva).

   Em desenvolvimento (npm run dev) ou no preview, quando o worker não existe,
   a camada cai automaticamente para o localStorage do navegador. O modo é
   detectado uma vez por sessão via GET /api/health. */
let _dbMode = null; // "remote" | "local"
let _dbModeBusca = null;
// O modo local (localStorage) é só para o desenvolvimento (localhost sem worker). No site
// publicado, uma falha do /api/health (ex.: servidor reiniciando logo após um deploy) é
// tentada de novo e, se persistir, o app segue em modo remoto — assim o login mostra
// "não foi possível conectar" em vez de cair no modo local e dizer "senha inválida".
const EH_DESENVOLVIMENTO = typeof location !== "undefined" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
async function dbMode() {
  if (_dbMode) return _dbMode;
  if (!_dbModeBusca) _dbModeBusca = (async () => {
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try {
        const r = await fetch("/api/health", { headers: { Accept: "application/json" } });
        const j = r.ok ? await r.json().catch(() => null) : null;
        if (j && j.ok) return "remote";
      } catch (e) { }
      if (EH_DESENVOLVIMENTO) break;
      await new Promise(res => setTimeout(res, 800 * (tentativa + 1)));
    }
    return EH_DESENVOLVIMENTO ? "local" : "remote";
  })();
  _dbMode = await _dbModeBusca;
  return _dbMode;
}
const TOKEN_KEY = "gocase_forn_token_v1";
let _token = (() => { try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } })();
function setToken(t) {
  _token = t || "";
  try { if (_token) sessionStorage.setItem(TOKEN_KEY, _token); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) { }
}
// Chamado quando uma rota da equipe responde 401 (sessão de 12 h expirada com a tela aberta):
// o App() mostra o login por cima da tela e, depois de entrar, regrava o que ficou pendente.
let _aoSessaoExpirada = null;
const ROTAS_SEM_SESSAO = /^\/api\/(public\/|login$|logout$|me$|health$)/;
async function apiJSON(method, path, body) {
  const r = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json", Accept: "application/json", ...(_token ? { Authorization: `Bearer ${_token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (r.status === 401 && !ROTAS_SEM_SESSAO.test(path) && _aoSessaoExpirada) _aoSessaoExpirada();
  return r;
}
// Chamados e notificações que o servidor ainda não gravou (sessão expirada, rede fora):
// ficam aqui até gravar — por cima do que vier do servidor e regravados depois do novo login.
const _pendentes = { requests: new Map(), notifs: new Map() };
const stripPw = (u) => { if (!u) return u; const { password, ...rest } = u; return rest; };
const readAsDataURL = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(new Error("Falha ao ler arquivo"));
  r.readAsDataURL(file);
});
const PUBLIC_FILE_MAX = 10 * 1024 * 1024; // igual ao limite do worker
// Anexos do formulário público: qualquer documento, menos programas executáveis, scripts e
// páginas web — mesma lista de EXTENSOES_BLOQUEADAS no worker (validação pela extensão).
const PUBLIC_FILE_BLOQUEADAS = ["exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "dll", "sys", "drv", "ocx", "lnk", "reg", "inf",
  "ps1", "psm1", "vbs", "vbe", "js", "mjs", "jse", "wsf", "wsh", "hta", "jar", "sh", "bash", "apk", "app", "dmg", "deb", "rpm",
  "html", "htm", "xhtml", "shtml", "svg", "svgz", "php", "asp", "aspx", "jsp"];
const PUBLIC_FILE_FORMATOS = "qualquer documento (Word, Excel, PDF, imagens, planilhas, ZIP…), exceto programas e scripts";
const PUBLIC_FILE_ACCEPT = "";

// ---- fallback local (dev/preview) ----
const _ls = {
  get(k, def = null) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  upsert(k, item, idKey = "id") {
    const arr = _ls.get(k, []) || [];
    const i = arr.findIndex(x => x[idKey] === item[idKey]);
    if (i >= 0) arr[i] = item; else arr.unshift(item);
    _ls.set(k, arr); return arr;
  },
};
const _lsUsers = () => {
  const arr = _ls.get(DB_KEY, null);
  if (Array.isArray(arr) && arr.length) return arr;
  _ls.set(DB_KEY, SEED_USERS); return SEED_USERS;
};
const fmtDataBR = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

// Modo local: documentos liberados (envio automático ou pela equipe), lidos do acervo
// atual — mesma regra de itensEntrega() no servidor.
const _entregaLocal = (req) => {
  const atual = new Map((_ls.get(ACERVO_KEY, null) || DEFAULT_ACERVO).map(d => [d.id, d]));
  return (req.docsEnviados || []).map(e => {
    const doc = atual.get(e.docId);
    let arquivo = null, link = "";
    if (e.liberado) {
      if (e.arquivoEnviado?.url) arquivo = e.arquivoEnviado;
      else if (doc) ({ arquivo, link } = acervoPartes(doc));
    } else if (e.automatico && doc?.envioAutomatico) ({ arquivo, link } = acervoPartes(doc));
    if (!arquivo && !link) return null;
    const nome = e.nome || doc?.nome || "Documento";
    return { id: e.docId, nome, link, arquivo: arquivo ? { url: arquivo.url, name: arquivo.name || nome, type: arquivo.type || "" } : null };
  }).filter(Boolean);
};

const db = {
  // Sessão atual da equipe (null = visitante do formulário público).
  async me() {
    if ((await dbMode()) === "remote") {
      try { const r = await apiJSON("GET", "/api/me"); if (r.ok) return (await r.json()).user; } catch (e) { }
      setToken("");
      return null;
    }
    try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch (e) { return null; }
  },
  async bootstrap() {
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("GET", "/api/bootstrap");
        if (r.ok) return await r.json();
      } catch (e) { }
      return null;
    }
    return {
      users: _lsUsers().map(stripPw),
      requests: _ls.get(REQ_KEY, null),
      notifications: _ls.get(NOTIF_KEY, null),
      templates: _ls.get(TPL_KEY, null),
      acervo: _ls.get(ACERVO_KEY, null),
      config: _ls.get(CONFIG_KEY, null),
    };
  },
  async login(email, password) {
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("POST", "/api/login", { email, password });
        if (r.status === 200) { const j = await r.json(); setToken(j.token); return { ok: true, user: j.user }; }
        if (r.status === 403) return { ok: false, reason: "inactive" };
        if (r.status === 429) return { ok: false, reason: "throttled" };
        if (r.status !== 401 && r.status !== 400) return { ok: false, reason: "error" }; // servidor fora (5xx), não é a senha
        return { ok: false, reason: "invalid" };
      } catch (e) { return { ok: false, reason: "error" }; }
    }
    const u = _lsUsers().find(x => (x.email || "").toLowerCase() === (email || "").trim().toLowerCase());
    if (!u || u.password !== password || !isInterno(u.role)) return { ok: false, reason: "invalid" };
    if (u.status && u.status !== "Ativo") return { ok: false, reason: "inactive" };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(stripPw(u))); } catch (e) { }
    return { ok: true, user: stripPw(u) };
  },
  async logout() {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("POST", "/api/logout"); } catch (e) { }
    }
    setToken("");
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { }
  },
  async changePassword(email, current, next) {
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("POST", "/api/me/password", { current, next });
        if (r.ok) return { ok: true };
        const j = await r.json().catch(() => ({}));
        return { ok: false, reason: j.error || "error" };
      } catch (e) { return { ok: false, reason: "error" }; }
    }
    const arr = _lsUsers();
    const u = arr.find(x => x.email === email);
    if (!u || u.password !== current) return { ok: false, reason: "invalid_current" };
    _ls.set(DB_KEY, arr.map(x => x.email === email ? { ...x, password: next } : x));
    return { ok: true };
  },
  async saveUser(user) {
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("POST", "/api/users", user);
        if (r.ok) return { ok: true, user: stripPw((await r.json()).user) };
        const j = await r.json().catch(() => ({}));
        return { ok: false, reason: j.error || "error" };
      } catch (e) { return { ok: false, reason: "error" }; }
    }
    _ls.upsert(DB_KEY, user, "email");
    return { ok: true, user: stripPw(user) };
  },
  async updateUser(email, changes) {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("PATCH", `/api/users/${encodeURIComponent(email)}`, changes); } catch (e) { }
      return;
    }
    const arr = _lsUsers().map(x => x.email === email ? { ...x, ...changes } : x);
    _ls.set(DB_KEY, arr);
  },
  async removeUser(email) {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("DELETE", `/api/users/${encodeURIComponent(email)}`); } catch (e) { }
      return;
    }
    _ls.set(DB_KEY, _lsUsers().filter(x => x.email !== email));
  },
  // Devolve true se gravou; senão o chamado fica em _pendentes até gravar.
  async saveRequest(req) {
    if ((await dbMode()) === "remote") {
      let ok = false;
      try { ok = (await apiJSON("PUT", `/api/requests/${encodeURIComponent(req.id)}`, req)).ok; } catch (e) { }
      if (ok) _pendentes.requests.delete(req.id); else _pendentes.requests.set(req.id, req);
      return ok;
    }
    _ls.upsert(REQ_KEY, req, "id");
    return true;
  },
  async saveNotification(n) {
    if ((await dbMode()) === "remote") {
      let ok = false;
      try { ok = (await apiJSON("POST", "/api/notifications", n)).ok; } catch (e) { }
      if (ok) _pendentes.notifs.delete(n.id); else _pendentes.notifs.set(n.id, n);
      return ok;
    }
    _ls.upsert(NOTIF_KEY, n, "id");
  },
  // Regrava o que ficou pendente (o servidor mescla chat e movimentos com o que já tem).
  async gravarPendentes() {
    let gravados = 0;
    for (const req of [..._pendentes.requests.values()]) if (await this.saveRequest(req)) gravados++;
    for (const n of [..._pendentes.notifs.values()]) await this.saveNotification(n);
    return { gravados, faltam: _pendentes.requests.size };
  },
  // Lista do servidor com as versões locais ainda não gravadas por cima.
  comPendentes(lista) {
    if (!_pendentes.requests.size) return lista;
    const ids = new Set(lista.map(r => r.id));
    return [...lista.map(r => _pendentes.requests.get(r.id) || r), ...[..._pendentes.requests.values()].filter(r => !ids.has(r.id))];
  },
  async markNotifsRead(ids) {
    if (!ids || !ids.length) return;
    if ((await dbMode()) === "remote") {
      try { await apiJSON("POST", "/api/notifications/read", { ids }); } catch (e) { }
      return;
    }
    const set = new Set(ids);
    _ls.set(NOTIF_KEY, (_ls.get(NOTIF_KEY, []) || []).map(n => set.has(n.id) ? { ...n, read: true } : n));
  },
  async saveTemplates(t) {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("PUT", "/api/templates", t); } catch (e) { }
      return;
    }
    _ls.set(TPL_KEY, t);
  },
  // Só ADMIN/GESTOR (o servidor recusa os demais). Devolve true se gravou.
  async saveConfig(c) {
    if ((await dbMode()) === "remote") {
      try { return (await apiJSON("PUT", "/api/config", c)).ok; } catch (e) { return false; }
    }
    _ls.set(CONFIG_KEY, c);
    return true;
  },
  async saveAcervoDoc(doc) {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("PUT", `/api/acervo/${encodeURIComponent(doc.id)}`, doc); } catch (e) { }
      return;
    }
    _ls.upsert(ACERVO_KEY, doc, "id");
  },
  async removeAcervoDoc(id) {
    if ((await dbMode()) === "remote") {
      try { await apiJSON("DELETE", `/api/acervo/${encodeURIComponent(id)}`); } catch (e) { }
      return;
    }
    _ls.set(ACERVO_KEY, (_ls.get(ACERVO_KEY, []) || []).filter(d => d.id !== id));
  },
  // Upload de arquivo pela equipe → banco nativo. Retorna { id?, name, type, size, url }.
  // No modo remoto a URL é /api/files/:id (same-origin, abre inline). Sem worker,
  // guarda o data: URL inline como fallback.
  async uploadFile(file) {
    const dataUrl = await readAsDataURL(file);
    if ((await dbMode()) === "remote") {
      try {
        const comma = dataUrl.indexOf(",");
        const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        const r = await apiJSON("POST", "/api/files", { name: file.name, type: file.type || "", size: file.size, data: b64 });
        if (r.ok) { const j = await r.json(); return { id: j.id, name: file.name, type: file.type || "", size: file.size, url: j.url }; }
        if (r.status === 401) throw new Error("Sua sessão expirou — entre de novo e anexe o arquivo outra vez.");
      } catch (e) { if (/sessão expirou/.test(e.message || "")) throw e; }
      throw new Error(`Não foi possível enviar "${file.name}". Tente novamente.`);
    }
    return { name: file.name, type: file.type || "", size: file.size, url: dataUrl };
  },

  /* ---- rotas públicas (formulário de cadastro, sem login) ---- */
  // Anexo enviado pelo fornecedor. Lança erro com mensagem amigável se não der certo.
  // `preview` é uma URL local só para a miniatura (o visitante não lê /api/files).
  async uploadPublicFile(file) {
    const ext = (String(file.name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
    if (PUBLIC_FILE_BLOQUEADAS.includes(ext)) throw new Error(`"${file.name}": programas e scripts não são aceitos. Envie documentos, imagens ou planilhas.`);
    if (file.size > PUBLIC_FILE_MAX) throw new Error(`"${file.name}" passa de 10 MB.`);
    const dataUrl = await readAsDataURL(file);
    const preview = (file.type || "").match(/^(image|video)\//) ? URL.createObjectURL(file) : "";
    if ((await dbMode()) === "remote") {
      const comma = dataUrl.indexOf(",");
      const r = await apiJSON("POST", "/api/public/files", { name: file.name, type: file.type || "", size: file.size, data: dataUrl.slice(comma + 1) })
        .catch(() => null);
      // O servidor devolve o tipo canônico (ex.: .csv vira text/csv mesmo se o Windows disser "vnd.ms-excel").
      if (r && r.ok) { const j = await r.json(); return { id: j.id, name: file.name, type: j.type || file.type || "", size: file.size, url: j.url, preview }; }
      if (r && r.status === 415) throw new Error(`"${file.name}": programas e scripts não são aceitos. Envie documentos, imagens ou planilhas.`);
      if (r && r.status === 413) throw new Error(`"${file.name}" passa de 10 MB.`);
      throw new Error(`Não foi possível enviar "${file.name}". Tente novamente.`);
    }
    return { name: file.name, type: file.type || "", size: file.size, url: dataUrl, preview };
  },
  // Documentos do acervo que o fornecedor pode pedir (só nome e descrição).
  async publicAcervo() {
    if ((await dbMode()) === "remote") {
      try { const r = await apiJSON("GET", "/api/public/acervo"); if (r.ok) return (await r.json()).acervo || []; } catch (e) { }
      return [];
    }
    return (_ls.get(ACERVO_KEY, null) || DEFAULT_ACERVO).map(d => ({ id: d.id, nome: d.nome, descricao: d.descricao || "" }));
  },
  // Envia a solicitação de cadastro. O servidor gera o protocolo (CAD-AAAA-NNN).
  async submitCadastro(payload) {
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("POST", "/api/public/cadastro", payload);
        const j = await r.json().catch(() => ({}));
        if (r.status === 201) return { ok: true, ...j };
        return { ok: false, reason: j.error || "error" };
      } catch (e) { return { ok: false, reason: "error" }; }
    }
    const reqs = _ls.get(REQ_KEY, []) || [];
    const now = new Date();
    const year = now.getFullYear();
    const nums = reqs.filter(r => r.id.startsWith(`CAD-${year}-`)).map(r => parseInt(r.id.split("-")[2], 10)).filter(n => !isNaN(n));
    const id = `CAD-${year}-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, "0")}`;
    const d = payload.dados || {};
    const acervoAll = _ls.get(ACERVO_KEY, null) || DEFAULT_ACERVO;
    const docs = acervoAll.filter(doc => (payload.docsSolicitados || []).includes(doc.id));
    const slaDias = (_ls.get(CONFIG_KEY, null) || CONFIG_PADRAO).slaDias || 7;
    const req = {
      id, tipo: "Cadastro", status: "NOVA", resp: "—", sla: "DENTRO", origem: "publico",
      abertura: fmtDataBR(now), aberturaTs: now.getTime(), prazo: fmtDataBR(new Date(now.getTime() + slaDias * 86400000)), slaDias,
      ultimaAtualiz: now.toLocaleString("pt-BR"), ultimaAtualizTs: now.getTime(),
      parceiro: d.nomeFantasia || d.razaoSocial || `CNPJ ${payload.cnpj}`, cnpj: payload.cnpj, uf: d.estado || "—",
      email: payload.emailSolicitante || d.email || "", emailSolicitante: (payload.emailSolicitante || "").toLowerCase(), ie: d.inscricaoEstadual || "", ownerEmail: (payload.emailSolicitante || "").toLowerCase(), dados: d,
      produto: "—", modelo: "—", nf: "—", venda: "—",
      problema: payload.mensagem || "Solicitação de cadastro / homologação de parceiro.", mensagemCadastro: payload.mensagem || "",
      anexos: (payload.anexos || []).map(({ preview, ...a }) => a),
      docsSolicitados: docs.map(doc => doc.nome),
      docsEnviados: docs.map(doc => { const p = acervoPartes(doc); return { docId: doc.id, nome: doc.nome, url: p.arquivo ? p.arquivo.url : p.link, link: p.link, tipo: p.arquivo ? "arquivo" : "link", arquivoType: p.arquivo ? p.arquivo.type || "" : "", automatico: !!doc.envioAutomatico && !!(p.arquivo || p.link) && !foraDaRegra(doc, acervoAll, empresaDoFornecedor(d.inscricaoEstadual, payload.mensagem).empresa) }; }),
      empresaGocase: empresaDoFornecedor(d.inscricaoEstadual, payload.mensagem).empresa || "",
      listaDocumentos: payload.listaDocumentos || "", docsNaoEncontrados: payload.docsNaoEncontrados || [],
    };
    _ls.upsert(REQ_KEY, req, "id");
    _ls.upsert(NOTIF_KEY, { id: `n-${Date.now()}`, ts: Date.now(), read: false, audience: "interno", requestId: id, color: C.cyan, message: `Nova solicitação de cadastro recebida (${id}) de ${req.parceiro}.` }, "id");
    return { ok: true, id, abertura: req.abertura, prazo: req.prazo, entregues: _entregaLocal(req) };
  },
  // Acompanhamento: basta UM entre e-mail do solicitante, CNPJ e protocolo (mesma regra
  // do servidor) — qualquer um abre o chamado (documentos + chat). Devolve { resultados } , { throttled } ou null.
  async publicStatus(id, cnpj, email) {
    if ((await dbMode()) === "remote") {
      try {
        const qs = `id=${encodeURIComponent(id || "")}&cnpj=${encodeURIComponent(cnpj || "")}&email=${encodeURIComponent(email || "")}`;
        const r = await apiJSON("GET", `/api/public/status?${qs}`);
        if (r.ok) return await r.json();
        if (r.status === 429) return { throttled: true };
      } catch (e) { }
      return null;
    }
    const d = String(cnpj || "").replace(/\D/g, ""), p = String(id || "").trim().toUpperCase(), m = String(email || "").trim().toLowerCase();
    const achados = (_ls.get(REQ_KEY, []) || []).filter(x => (!p || x.id === p) && (!d || String(x.cnpj || "").replace(/\D/g, "") === d) && (!m || (x.emailSolicitante || x.ownerEmail || "").toLowerCase() === m));
    if (!achados.length) return null;
    const acessoLocal = (r) => {
      if (!r.acessoToken) { r.acessoToken = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, "0")).join(""); _ls.upsert(REQ_KEY, r, "id"); }
      return r.acessoToken;
    };
    return { resultados: achados.map(r => ({ id: r.id, status: r.status, abertura: r.abertura, prazo: r.prazo, ultimaAtualiz: r.ultimaAtualiz || r.abertura, entregues: _entregaLocal(r), acesso: acessoLocal(r) })) };
  },
  // Chamado aberto ao fornecedor (status, chat e documentos liberados), pelo `acesso`
  // que vem na consulta por e-mail/CNPJ. null se o acesso não vale.
  async publicChamado(acesso) {
    if ((await dbMode()) === "remote") {
      try { const r = await apiJSON("GET", `/api/public/chamado/${encodeURIComponent(acesso)}`); if (r.ok) return await r.json(); } catch (e) { }
      return null;
    }
    const r = (_ls.get(REQ_KEY, []) || []).find(x => x.acessoToken === acesso);
    if (!r) return null;
    return { id: r.id, status: r.status, abertura: r.abertura, prazo: r.prazo, ultimaAtualiz: r.ultimaAtualiz || r.abertura, parceiro: r.parceiro,
      chat: (r.chat || []).map(m => ({ ...m, role: m.role === "cliente" ? "cliente" : "equipe", autor: m.role === "cliente" ? nomeSolicitante(r) : m.autor,
        editada: !!m.editadaTs && !m.excluida, texto: m.excluida ? "" : m.texto, arquivos: m.excluida ? [] : m.arquivos })), entregues: _entregaLocal(r) };
  },
  // Solicitante edita ({ texto }) ou exclui (texto === null) uma mensagem dele no chat.
  async publicAlterarMensagem(acesso, msgId, texto) {
    const excluir = texto === null;
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON(excluir ? "DELETE" : "PATCH", `/api/public/chamado/${encodeURIComponent(acesso)}/mensagens/${encodeURIComponent(msgId)}`, excluir ? undefined : { texto });
        return r.ok;
      } catch (e) { return false; }
    }
    const r = (_ls.get(REQ_KEY, []) || []).find(x => x.acessoToken === acesso);
    const m = r && (r.chat || []).find(x => x.id === msgId && x.role === "cliente" && !x.excluida);
    if (!m) return false;
    const now = Date.now();
    const novo = excluir ? { ...m, texto: "", arquivos: [], excluida: true, excluidaTs: now, alteradoTs: now } : { ...m, texto, editadaTs: now, alteradoTs: now };
    _ls.upsert(REQ_KEY, { ...r, chat: r.chat.map(x => (x.id === msgId ? novo : x)) }, "id");
    return true;
  },
  // Mensagem do fornecedor no chat (o servidor define autor, reabre se encerrado e avisa a equipe).
  async publicEnviarMensagem(acesso, { texto, arquivos }) {
    const limpos = (arquivos || []).map(({ preview, ...a }) => a);
    if ((await dbMode()) === "remote") {
      try {
        const r = await apiJSON("POST", `/api/public/chamado/${encodeURIComponent(acesso)}/mensagens`, { texto, arquivos: limpos });
        if (r.status === 201) return { ok: true, ...(await r.json()) };
      } catch (e) { }
      return { ok: false };
    }
    const r = (_ls.get(REQ_KEY, []) || []).find(x => x.acessoToken === acesso);
    if (!r) return { ok: false };
    const now = Date.now(), autor = nomeSolicitante(r);
    const reaberto = ["CONCLUIDA", "NEGADA"].includes(r.status);
    const novo = { ...r, chat: [...(r.chat || []), { id: `msg-${now}`, ts: now, role: "cliente", autor, texto, arquivos: limpos, viaPortal: true }], ultimaAtualiz: new Date(now).toLocaleString("pt-BR"), ultimaAtualizTs: now,
      ...(reaberto ? { status: "EM_ANALISE", movimentos: [...(r.movimentos || []), { status: "EM_ANALISE", actor: "cliente", who: autor, ts: now, text: "Chamado reaberto automaticamente por nova mensagem do solicitante." }] } : {}) };
    _ls.upsert(REQ_KEY, novo, "id");
    _ls.upsert(NOTIF_KEY, { id: `n-${now}`, ts: now, read: false, audience: "interno", requestId: r.id, color: C.cyan, message: `Nova mensagem do solicitante no chamado ${r.id}: "${texto.slice(0, 60)}"` }, "id");
    return { ok: true, reaberto, status: novo.status };
  },
  // Base de clientes gocase (Datamart / Reseller) — só para a equipe logada.
  async resellerLookup(cnpj) {
    if ((await dbMode()) === "remote") {
      try { const r = await apiJSON("GET", `/api/reseller-lookup?cnpj=${encodeURIComponent(cnpj)}`); if (r.ok) return await r.json(); } catch (e) { }
      return { found: false, error: "lookup_error" };
    }
    return { found: false, error: "local" };
  },
};

// Envio de e-mail das atualizações. Aponte NOTIFY_API para o backend publicado
// (rota /api/notify). Enquanto estiver vazio, o app só usa a notificação interna.
// Ex.: const NOTIFY_API = "https://gocase-service-desk.devgogroup.com";
const NOTIFY_API = "";
async function notifyEmail(payload) {
  if (!NOTIFY_API || !payload?.to) return; // backend não configurado ou sem e-mail do cliente
  try {
    await fetch(`${NOTIFY_API}/api/notify`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
  } catch (e) { /* silencioso: não bloqueia a experiência do usuário */ }
}

// Consulta de CNPJ resiliente: tenta vários provedores (cada um isolado) e
// devolve o primeiro que responder. Nunca lança erro — retorna null se todos falharem.
// open.cnpja.com e cnpj.ws trazem inscrição estadual; BrasilAPI é o fallback estável.
async function fetchJSON(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    return await r.json();
  } finally { clearTimeout(t); }
}
// inscricaoEstadual: número (contribuinte) | "" (a fonte confirma que não há IE ativa) | null (fonte não informa).
async function viaCnpja(d) {
  const j = await fetchJSON(`https://open.cnpja.com/office/${d}`);
  if (!j) return null;
  const regs = Array.isArray(j.registrations) ? j.registrations : null;
  const reg = regs ? regs.find(x => x.enabled) : null;
  const ph = (j.phones || [])[0];
  return {
    razaoSocial: j.company?.name || "",
    nomeFantasia: j.alias || j.company?.name || "",
    inscricaoEstadual: regs ? (reg?.number || "") : null,
    situacao: j.status?.text || "",
    cep: j.address?.zip ? String(j.address.zip).replace(/^(\d{5})(\d{3})$/, "$1-$2") : "",
    logradouro: [j.address?.street, j.address?.number].filter(Boolean).join(", "),
    complemento: j.address?.details || "",
    bairro: j.address?.district || "",
    municipio: j.address?.city || "",
    estado: j.address?.state || "",
    telefone: ph ? `(${ph.area}) ${ph.number}` : "",
    email: (j.emails || [])[0]?.address || "",
    fonte: "Receita Federal (CNPJá)",
  };
}
async function viaCnpjWs(d) {
  const j = await fetchJSON(`https://publica.cnpj.ws/cnpj/${d}`);
  if (!j) return null;
  const est = j.estabelecimento || {};
  const ies = Array.isArray(est.inscricoes_estaduais) ? est.inscricoes_estaduais : null;
  const ie = ies ? ies.find(x => x.ativo) : null;
  return {
    razaoSocial: j.razao_social || "",
    nomeFantasia: est.nome_fantasia || j.razao_social || "",
    inscricaoEstadual: ies ? (ie?.inscricao_estadual || "") : null,
    situacao: est.situacao_cadastral || "",
    cep: est.cep ? String(est.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2") : "",
    logradouro: [est.tipo_logradouro, est.logradouro, est.numero].filter(Boolean).join(" "),
    complemento: est.complemento || "",
    bairro: est.bairro || "",
    municipio: est.cidade?.nome || "",
    estado: est.estado?.sigla || "",
    telefone: est.ddd1 && est.telefone1 ? `(${est.ddd1}) ${est.telefone1}` : "",
    email: est.email || "",
    fonte: "Receita Federal (CNPJ.ws)",
  };
}
async function viaBrasilAPI(d) {
  const j = await fetchJSON(`https://brasilapi.com.br/api/cnpj/v1/${d}`);
  if (!j) return null;
  return {
    razaoSocial: j.razao_social || "",
    nomeFantasia: j.nome_fantasia || j.razao_social || "",
    inscricaoEstadual: null, // BrasilAPI não traz inscrição estadual
    situacao: j.descricao_situacao_cadastral || "",
    cep: j.cep ? String(j.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2") : "",
    logradouro: [j.descricao_tipo_de_logradouro, j.logradouro, j.numero].filter(Boolean).join(" "),
    complemento: j.complemento || "",
    bairro: j.bairro || "",
    municipio: j.municipio || "",
    estado: j.uf || "",
    telefone: j.ddd_telefone_1 ? j.ddd_telefone_1.replace(/^(\d{2})(\d+)/, "($1) $2") : "",
    email: j.email || "",
    fonte: "Receita Federal (BrasilAPI)",
  };
}
// Consulta o CNPJ nos provedores públicos da Receita e define a situação da IE:
// ieStatus "contribuinte" (com o número), "isento" (inscricaoEstadual = "ISENTO")
// ou "desconhecido" (nenhuma fonte informou — o fornecedor preenche).
async function consultarCNPJ(d) {
  const digits = String(d || "").replace(/\D/g, "");
  if (digits.length !== 14) return null;
  const providers = [viaCnpja, viaCnpjWs, viaBrasilAPI];
  let dados = null;
  for (let i = 0; i < providers.length; i++) {
    let r = null;
    try { r = await providers[i](digits); } catch (e) { /* tenta o próximo provedor */ }
    if (!r || !(r.razaoSocial || r.nomeFantasia)) continue;
    if (!dados) dados = r;
    if (r.inscricaoEstadual !== null) {
      dados = { ...dados, inscricaoEstadual: r.inscricaoEstadual, fonte: dados.fonte === r.fonte ? dados.fonte : `${dados.fonte} · IE via ${r.fonte.replace(/^Receita Federal /, "")}` };
      break;
    }
  }
  if (!dados) return null;
  const ie = dados.inscricaoEstadual;
  return {
    ...dados,
    inscricaoEstadual: ie ? ie : ie === "" ? "ISENTO" : "",
    ieStatus: ie ? "contribuinte" : ie === "" ? "isento" : "desconhecido",
  };
}
// CNPJ válido (dígitos verificadores) — mesma regra do servidor.
function cnpjValido(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => {
    let soma = 0, peso = n - 7;
    for (let i = 0; i < n; i++) { soma += Number(d[i]) * peso--; if (peso < 2) peso = 9; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || "").trim()); // igual ao worker
// "karliene.oliveira@gocase.com" → "Karliene Oliveira" (igual a nomeDoEmail no worker).
function nomeDoEmail(email) {
  const local = String(email || "").split("@")[0].split("+")[0];
  return local.split(/[._\-+\d]+/).filter(Boolean)
    .map((p, i) => (i > 0 && ["da", "de", "do", "das", "dos", "e"].includes(p.toLowerCase()) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())).join(" ");
}
// Nome do solicitante mostrado no chat (vem do e-mail dele).
const nomeSolicitante = (r) => nomeDoEmail(r?.emailSolicitante) || r?.dados?.nomeContato || r?.parceiro || "Solicitante";
const fmtCnpjInput = (v) => {
  const d = String(v || "").replace(/\D/g, "").slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
};

/* Lista de documentos colada pelo fornecedor → documentos do acervo.
   Cada linha (ou item separado por ; , •) é comparada com nome + descrição de cada
   documento, sem acentos/pontuação e com alguns sinônimos (CND = certidão negativa,
   RFB = federal…). Marca o(s) documento(s) de maior pontuação (empates entram
   todos, ex.: "Cartão CNPJ" marca o da BB e o da Go). */
const DOC_STOP = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "as", "os", "em", "para", "com", "na", "no", "ou", "por", "um", "uma", "copia", "via"]);
const DOC_SIN = {
  cnd: ["certidao", "negativa", "debitos"], certidao: ["cnd"], negativa: ["cnd"], debitos: ["cnd"],
  rfb: ["federal", "receita"], federal: ["rfb"], receita: ["rfb", "federal"],
  sefaz: ["estadual"], estadual: ["sefaz"], sefin: ["municipal"], municipal: ["sefin"],
  balanco: ["demonstracoes", "financeiras", "balancete"], balancete: ["balanco"], demonstracoes: ["balanco"], financeiras: ["balanco"],
  cartao: ["comprovante", "inscricao"], comprovante: ["cartao"], estatuto: ["contrato", "social"], minuta: ["contrato"],
  banco: ["bancaria", "bancario"], bancaria: ["bancario", "banco"], bancario: ["bancaria", "banco"],
};
const docNorm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const docTokens = (s) => docNorm(s).split(" ").filter(t => t && !DOC_STOP.has(t));
function casarListaDocumentos(texto, docs, empresa = null) {
  const itens = String(texto || "")
    .split(/\r?\n|;|,|•|•|\t/)
    .map(l => l.replace(/^\s*(\d+\s*[.)\-–:]|[-*–>·]|\[\s*x?\s*\])\s*/i, "").trim())
    .filter(l => docTokens(l).length);
  const alvo = docs.map(d => ({ d, set: new Set(docTokens(`${d.nome} ${d.descricao || ""}`)) }));
  const ids = new Set(); const naoEncontrados = [];
  for (const item of itens) {
    const toks = docTokens(item);
    let melhor = 0, melhores = [];
    for (const { d, set } of alvo) {
      const hits = toks.filter(t => set.has(t) || (DOC_SIN[t] || []).some(x => set.has(x))).length;
      const score = hits / toks.length;
      if (score > melhor) { melhor = score; melhores = [d]; } else if (score === melhor && score > 0) melhores.push(d);
    }
    // Empate entre BB e Go (ex.: "Declaração bancária"): fica só a empresa da regra.
    if (empresa && melhores.some(d => empresaDe(d) === empresa)) melhores = melhores.filter(d => !empresaDe(d) || empresaDe(d) === empresa);
    if (melhor >= 0.6) melhores.forEach(d => ids.add(d.id)); else naoEncontrados.push(item);
  }
  return { ids, naoEncontrados, total: itens.length };
}

/* Regra de empresa gocase (BB Indústria × Go Comércio) — igual no worker.
   Fornecedor isento de IE ou venda de Gift (citada na mensagem) → Go Comércio;
   com Inscrição Estadual → BB Indústria. Vale para todo documento que existe nas
   duas empresas (mesmo nome sem o nome da empresa); os que só existem para uma
   empresa continuam disponíveis. */
const EMPRESA_TOK = { bb: "bb", industria: "bb", go: "go", comercio: "go" };
const EMPRESA_NOME = { bb: "BB Indústria", go: "Go Comércio" };
function docEmpresa(nome) { for (const t of docTokens(nome)) if (EMPRESA_TOK[t]) return EMPRESA_TOK[t]; return null; }
const docBase = (nome) => docTokens(nome).filter(t => !EMPRESA_TOK[t] && !/^\d+$/.test(t)).join(" ");
// Empresa e documento (nome sem a empresa) de um item do acervo: campos `empresa`
// ("bb" | "go" | "" = nenhuma) e `documento`; itens antigos são lidos do nome.
const empresaDe = (d) => (d.empresa === "bb" || d.empresa === "go" ? d.empresa : d.empresa === "" ? null : docEmpresa(d.nome));
const baseDe = (d) => docBase(d.documento || d.nome);
const nomeComEmpresa = (documento, empresa) => (empresa ? `${documento} — ${EMPRESA_NOME[empresa]}` : documento);
function nomeSemEmpresa(nome) {
  let s = String(nome || "").replace(/\b(bb|ind[uú]stria|go|com[eé]rcio)\b/giu, " ").replace(/\s+/g, " ").trim();
  let antes;
  do { antes = s; s = s.replace(/^[\s—–\-\/|:·,()]+|[\s—–\-\/|:·,()]+$/g, "").replace(/[\s—–\-\/|]+\d+$/g, "").trim(); } while (s !== antes);
  return s || String(nome || "").trim();
}
const ehGift = (mensagem) => /\bgifts?\b/.test(docNorm(mensagem));
function empresaDoFornecedor(ie, mensagem) {
  if (ehGift(mensagem)) return { empresa: "go", motivo: "venda de Gift" };
  const v = String(ie || "").trim().toUpperCase();
  if (v === "ISENTO") return { empresa: "go", motivo: "empresa isenta de Inscrição Estadual" };
  if (v) return { empresa: "bb", motivo: "empresa com Inscrição Estadual" };
  return { empresa: null, motivo: "" };
}
// Documento de outra empresa que tem equivalente na empresa da regra → não se aplica.
function contrapartes(doc, docs, empresa) {
  const b = baseDe(doc);
  return docs.filter(o => o.id !== doc.id && empresaDe(o) === empresa && baseDe(o) === b);
}
function foraDaRegra(doc, docs, empresa) {
  const e = empresaDe(doc);
  return !!(empresa && e && e !== empresa && contrapartes(doc, docs, empresa).length);
}
// Troca cada documento fora da regra pelo equivalente da empresa certa.
function aplicarRegraEmpresa(ids, docs, empresa) {
  const out = new Set();
  for (const id of ids) {
    const d = docs.find(x => x.id === id);
    if (!d) continue;
    if (foraDaRegra(d, docs, empresa)) contrapartes(d, docs, empresa).forEach(o => out.add(o.id));
    else out.add(id);
  }
  return out;
}

// Indicador de etapas (wizard)
function Stepper({ step, labels }) {
  return (
    <div className="flex items-center gap-2 mb-6">
      {labels.map((l, i) => {
        const n = i + 1, done = n < step, active = n === step;
        return (
          <React.Fragment key={l}>
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{ background: done ? C.green : active ? C.coral : "#cfd3da" }}>{done ? <Check size={14} /> : n}</span>
              <span className="text-xs font-semibold hidden sm:block" style={{ color: active ? C.text : C.muted }}>{l}</span>
            </div>
            {n < labels.length && <div className="flex-1 h-px" style={{ background: C.line }} />}
          </React.Fragment>
        );
      })}
    </div>
  );
}

const AuthShell = ({ children }) => (
  <div className="min-h-screen flex items-center justify-center p-6" style={{ background: `linear-gradient(150deg, ${C.coral}, ${C.coralDark})` }}>
    <div className="w-full max-w-4xl grid md:grid-cols-2 rounded-3xl overflow-hidden shadow-2xl bg-white">
      <div className="hidden md:flex flex-col justify-between p-10 text-white" style={{ background: `linear-gradient(160deg, ${C.coral}, ${C.coralDark})` }}>
        <div className="flex items-center gap-3"><LogoMarca size={40} /><span className="text-3xl font-extrabold lowercase tracking-tight">gocase</span></div>
        <div>
          <div className="text-2xl font-bold leading-snug">Cadastro de Fornecedores</div>
          <p className="mt-3 text-sm opacity-90 leading-relaxed">Solicitações de cadastro da gocase (BB Indústria e Go Comércio) como fornecedora, com acompanhamento de ponta a ponta.</p>
        </div>
        <div className="text-xs opacity-70">© 2026 gocase</div>
      </div>
      <div className="p-10 flex flex-col justify-center">{children}</div>
    </div>
  </div>
);

/* ===================== Login (equipe interna) ===================== */
/* Sessão da equipe expirou com a tela aberta: pede a senha por cima da tela (sem perder o que
   está nela). Depois de entrar, o App() regrava os chamados que ficaram pendentes. */
function SessaoExpirada({ email, onRenovado, onSair }) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const entrar = async () => {
    if (loading || !password) return;
    setLoading(true);
    const res = await db.login(email, password);
    setLoading(false);
    if (!res.ok) {
      setErr(res.reason === "throttled" ? "Muitas tentativas. Aguarde 15 minutos e tente de novo."
        : res.reason === "error" ? "Não foi possível conectar. Tente novamente." : "Senha inválida.");
      return;
    }
    onRenovado(res.user);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(30,30,42,.6)" }} role="dialog" aria-modal="true" aria-labelledby="sessao-titulo">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6" style={{ border: `1px solid ${C.line}` }}>
        <h2 id="sessao-titulo" className="text-lg font-bold mb-1" style={{ color: C.text }}>Sua sessão expirou</h2>
        <p className="text-sm mb-4" style={{ color: C.muted }}>Entre de novo para continuar. O que você fez desde então ainda não foi salvo — será salvo assim que você entrar.</p>
        <div className="text-xs mb-1" style={{ color: C.muted }}>E-mail</div>
        <div className="text-sm font-semibold mb-3" style={{ color: C.text }}>{email}</div>
        <label htmlFor="sessao-senha" className="text-xs font-semibold" style={{ color: C.muted }}>Senha</label>
        <input id="sessao-senha" type="password" autoFocus value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && entrar()}
          className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
        {err && <div className="text-xs font-semibold mt-2" style={{ color: C.danger }}>{err}</div>}
        <div className="flex gap-2 mt-5">
          <button onClick={entrar} disabled={loading} className="flex-1 rounded-xl py-2.5 text-sm font-bold text-white inline-flex items-center justify-center gap-2" style={{ background: C.coral, opacity: loading ? .7 : 1 }}>
            {loading && <Loader2 size={15} className="animate-spin" />}Entrar e salvar
          </button>
          <button onClick={onSair} className="rounded-xl px-4 py-2.5 text-sm font-bold border" style={{ borderColor: C.line, color: C.muted }}>Sair</button>
        </div>
      </div>
    </div>
  );
}

function Login({ onLogin, goBack }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    if (loading) return;
    setLoading(true);
    const res = await db.login(email, password);
    setLoading(false);
    if (!res.ok) {
      setErr(res.reason === "inactive" ? "Conta inativa. Procure um administrador."
        : res.reason === "throttled" ? "Muitas tentativas. Aguarde 15 minutos e tente de novo."
        : res.reason === "error" ? "Não foi possível conectar. Tente novamente."
        : "E-mail ou senha inválidos.");
      return;
    }
    setErr(""); onLogin(res.user);
  };
  return (
    <AuthShell>
      <button onClick={goBack} className="flex items-center gap-1 text-sm font-semibold mb-4 -mt-2 self-start" style={{ color: C.muted }}>
        <ArrowLeft size={16} /> Voltar ao formulário de cadastro
      </button>
      <h1 className="text-xl font-bold" style={{ color: C.text }}>Portal interno</h1>
      <p className="text-sm mb-6" style={{ color: C.muted }}>Acesso restrito à equipe gocase — dados, dashboard e relatórios.</p>
      <label className="text-xs font-semibold" style={{ color: C.muted }}>E-mail</label>
      <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && submit()} placeholder="seu@gocase.com"
        className="mt-1 mb-4 w-full rounded-xl border px-3 py-2.5 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
      <label className="text-xs font-semibold" style={{ color: C.muted }}>Senha</label>
      <input type="password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && submit()} placeholder="••••••••"
        className="mt-1 mb-2 w-full rounded-xl border px-3 py-2.5 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
      {err && <div className="text-xs mb-2 font-semibold" style={{ color: C.coral }}>{err}</div>}
      <p className="text-xs mb-5" style={{ color: C.muted }}>Esqueceu a senha? Peça a um gestor para redefinir.</p>
      <button onClick={submit} disabled={loading} className="w-full rounded-xl py-2.5 text-sm font-bold text-white inline-flex items-center justify-center gap-2" style={{ background: C.coral, opacity: loading ? .7 : 1 }}>
        {loading && <Loader2 size={15} className="animate-spin" />}Entrar
      </button>
    </AuthShell>
  );
}

/* ===================== Acesso público (fornecedor, sem login) ===================== */
// Mesmo cabeçalho do portal interno, sem menu lateral: formulário de cadastro,
// consulta de status e o botão de acesso da equipe.
function PublicShell({ view, setView, themePref, onCycleTheme, children }) {
  const tabs = [["form", "Solicitar cadastro", Building2], ["status", "Acompanhar solicitação", Search]];
  return (
    <div className="min-h-screen" style={{ background: C.page }}>
      <header className="h-16 flex items-center px-4 gap-4 text-white sticky top-0 z-30" style={{ background: C.coral }}>
        <div onClick={() => setView("form")} className="flex items-center gap-2 cursor-pointer shrink-0">
          <LogoMarca size={30} />
          <span className="text-xl font-extrabold lowercase tracking-tight">gocase</span>
          <span className="text-xs opacity-80 hidden lg:inline whitespace-nowrap">Cadastro de Fornecedores</span>
        </div>
        <nav className="flex-1 flex items-center gap-1 min-w-0 overflow-x-auto">
          {tabs.map(([id, label, Icon]) => (
            <button key={id} onClick={() => setView(id)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition"
              style={view === id ? { background: "rgba(255,255,255,.2)" } : { opacity: .85 }}>
              <Icon size={14} /><span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </nav>
        <button onClick={onCycleTheme}
          title={themePref === "light" ? "Tema: Claro (clique para Escuro)" : themePref === "dark" ? "Tema: Escuro (clique para Automático)" : "Tema: Automático (clique para Claro)"}
          className="opacity-90 hover:opacity-100 shrink-0">
          {themePref === "light" ? <Sun size={19} /> : themePref === "dark" ? <Moon size={19} /> : <Monitor size={19} />}
        </button>
        <button onClick={() => setView("login")} className="rounded-lg px-3 py-1.5 text-xs font-bold shrink-0 inline-flex items-center gap-1.5" style={{ background: C.accent, color: C.ink }}>
          <ShieldCheck size={14} /><span className="hidden sm:inline">Acesso da equipe</span>
        </button>
      </header>
      <main className="p-4 sm:p-6 w-full max-w-3xl mx-auto">{children}</main>
    </div>
  );
}

// Consulta pública do andamento: basta UM entre e-mail do solicitante, CNPJ e protocolo
// (com mais de um, todos precisam bater). E-mail ou CNPJ trazem todas as solicitações e
// os documentos liberados; só o protocolo mostra o status (não mostra outros dados).
function ConsultaStatus() {
  const [id, setId] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [aberto, setAberto] = useState(null); // acesso do chamado aberto (chat)
  const consultar = async () => {
    const temId = !!id.trim(), temCnpj = !!cnpj.replace(/\D/g, ""), temEmail = !!email.trim();
    if (!temId && !temCnpj && !temEmail) { setErr("Informe o seu e-mail, o CNPJ da empresa ou o protocolo."); return; }
    if (temCnpj && !cnpjValido(cnpj)) { setErr("CNPJ inválido — confira os dígitos."); return; }
    if (temEmail && !emailValido(email)) { setErr("E-mail inválido — confira o endereço."); return; }
    setErr(""); setLoading(true);
    const r = await db.publicStatus(id.trim(), temCnpj ? cnpj : "", temEmail ? email.trim() : "");
    setLoading(false);
    if (r && r.throttled) { setRes(null); setErr("Muitas consultas seguidas. Aguarde alguns minutos e tente de novo."); return; }
    if (!r || !r.resultados?.length) {
      setRes(null);
      const usados = [temEmail && "e-mail", temCnpj && "CNPJ", temId && "protocolo"].filter(Boolean);
      setErr(`Não encontramos solicitações com ${usados.length > 1 ? `esses dados (${usados.join(" + ")})` : `esse ${usados[0]}`}.`);
      return;
    }
    setRes(r.resultados);
  };
  if (aberto) return <ChamadoFornecedor acesso={aberto} onVoltar={() => { setAberto(null); consultar(); }} />;
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: C.muted }}>Solicitante</div>
      <h1 className="text-2xl font-bold" style={{ color: C.text }}>Acompanhar solicitação</h1>
      <p className="text-sm mb-5" style={{ color: C.muted }}>Basta preencher <b style={{ color: C.text }}>um</b> dos campos para abrir o chamado, ver os documentos e conversar com a equipe. Com o seu e-mail ou o CNPJ aparecem todas as suas solicitações.</p>
      <Card className="p-5 mb-4">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Seu e-mail (solicitante)" value={email} onChange={e => setEmail(e.target.value)} type="email" />
          <Field label="CNPJ da empresa" value={cnpj} onChange={e => setCnpj(fmtCnpjInput(e.target.value))} />
          <Field label="Protocolo" value={id} onChange={e => setId(e.target.value.toUpperCase())} />
        </div>
        {err && <div className="text-xs mt-3 font-semibold" style={{ color: C.danger }}>{err}</div>}
        <div className="mt-4"><Btn icon={loading ? Loader2 : Search} onClick={consultar}>{loading ? "Consultando…" : "Consultar"}</Btn></div>
      </Card>
      {res && res.length > 1 && <p className="text-xs mb-2" style={{ color: C.muted }}>{res.length} solicitações encontradas.</p>}
      {res && res.map(item => {
        const st = STATUS_HIST[item.status] || STATUS.NOVA;
        return (
          <div key={item.id} className="mb-4">
            <Card className="p-5">
              <div className="flex items-center gap-3 flex-wrap mb-3">
                <span className="font-mono text-lg font-bold" style={{ color: C.text }}>{item.id}</span>
                <Pill label={st.label} color={st.color} />
              </div>
              <div className="grid sm:grid-cols-3 gap-3 text-sm">
                {[["Aberta em", item.abertura], ["Prazo de análise", item.prazo], ["Última atualização", item.ultimaAtualiz]].map(([k, v]) => (
                  <div key={k}><div className="text-xs" style={{ color: C.muted }}>{k}</div><div className="font-medium" style={{ color: C.text }}>{v || "—"}</div></div>
                ))}
              </div>
              {item.acesso && <div className="mt-4"><Btn icon={MessageSquare} onClick={() => setAberto(item.acesso)}>Abrir chamado e chat</Btn></div>}
            </Card>
            {item.entregues && <DocsLiberados entregues={item.entregues} />}
          </div>
        );
      })}
    </div>
  );
}

/* Chamado aberto pelo fornecedor (via "Acompanhar solicitação" com e-mail ou CNPJ):
   status, datas, documentos liberados e o chat com a equipe — sem a linha do tempo
   interna nem dados cadastrais. Recarrega sozinho a cada 20 s com a aba visível. */
function ChamadoFornecedor({ acesso, onVoltar }) {
  const [ch, setCh] = useState(null);
  const [erro, setErro] = useState("");
  const carregar = async () => {
    const r = await db.publicChamado(acesso);
    if (r) { setCh(r); setErro(""); } else setErro("Não foi possível abrir o chamado agora. Volte e consulte de novo.");
  };
  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 20000);
    return () => clearInterval(t);
  }, [acesso]);
  // Edita (texto) ou exclui (null) uma mensagem do próprio solicitante e recarrega o chat.
  const alterar = async (msgId, texto) => { const ok = await db.publicAlterarMensagem(acesso, msgId, texto); if (ok) await carregar(); return ok; };
  const enviar = async (msg) => {
    const res = await db.publicEnviarMensagem(acesso, msg);
    if (res.ok) await carregar();
    return res.ok;
  };
  if (!ch) return (
    <div>
      <button onClick={onVoltar} className="flex items-center gap-1 text-sm mb-3" style={{ color: C.muted }}><ArrowLeft size={15} /> Voltar</button>
      {erro ? <div className="text-sm font-semibold" style={{ color: C.danger }}>{erro}</div>
        : <div className="flex items-center gap-2 text-sm" style={{ color: C.muted }}><Loader2 size={16} className="animate-spin" /> Abrindo chamado…</div>}
    </div>
  );
  const st = STATUS_HIST[ch.status] || STATUS.NOVA;
  return (
    <div>
      <button onClick={onVoltar} className="flex items-center gap-1 text-sm mb-3" style={{ color: C.muted }}><ArrowLeft size={15} /> Voltar para a consulta</button>
      <div className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: C.muted }}>Solicitante</div>
      <div className="flex items-center gap-3 flex-wrap mb-1">
        <h1 className="text-2xl font-bold font-mono" style={{ color: C.text }}>{ch.id}</h1>
        <Pill label={st.label} color={st.color} />
      </div>
      <p className="text-sm mb-4" style={{ color: C.muted }}>{ch.parceiro}</p>
      <Card className="p-5 mb-4">
        <div className="grid sm:grid-cols-3 gap-3 text-sm">
          {[["Aberta em", ch.abertura], ["Prazo de análise", ch.prazo], ["Última atualização", ch.ultimaAtualiz]].map(([k, v]) => (
            <div key={k}><div className="text-xs" style={{ color: C.muted }}>{k}</div><div className="font-medium" style={{ color: C.text }}>{v || "—"}</div></div>
          ))}
        </div>
      </Card>
      <ChatPanel r={ch} fornecedor onEnviar={enviar} onEditar={(msg, t) => alterar(msg.id, t)} onExcluir={(msg) => alterar(msg.id, null)} />
      <DocsLiberados entregues={ch.entregues || []} />
    </div>
  );
}

/* ===================== Menus ===================== */
// Só o portal interno tem menu — o fornecedor usa o acesso público (PublicShell).
const MENU = {
  interno: [
    { id: "dash", label: "Dashboard", icon: LayoutDashboard },
    { id: "lista-cad", label: "Cadastros", icon: FileCheck },
    { id: "clientes", label: "Clientes", icon: Building2 },
    { id: "acervo", label: "Acervo de documentos", icon: BookOpen, roles: ["ADMIN", "GESTOR"] },
    { id: "usuarios", label: "Usuários", icon: Users },
    { id: "relatorios", label: "Relatórios", icon: BarChart3 },
    { id: "config", label: "Configurações", icon: Settings },
    { id: "conta", label: "Minha conta", icon: UserIcon },
  ],
};

/* ===================== Shell ===================== */
function Shell({ portal, view, nav, onLogout, notifOpen, setNotifOpen, user, notifs, badge, onOpenNotifs, themePref, onCycleTheme, requests, children }) {
  const initials = (user?.name || "?").split(" ").filter(Boolean).slice(0, 2).map(s => s[0]).join("").toUpperCase();
  const staff = ["ADMIN", "GESTOR", "COLABORADOR"].includes(user?.role);
  const [fs, setFs] = useState(false);
  const [q, setQ] = useState("");
  const [qOpen, setQOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const searchBoxRef = useRef(null);
  useEffect(() => { setMobileNavOpen(false); }, [view]);

  // Busca global: interno vê todas as solicitações; fornecedor só vê as suas.
  const searchable = useMemo(() => {
    const all = requests || [];
    return portal === "externo"
      ? all.filter(r => (r.ownerEmail ? r.ownerEmail === user?.email : r.parceiro === user?.name))
      : all;
  }, [requests, portal, user]);

  const qNorm = q.trim().toLowerCase();
  const qResults = useMemo(() => {
    if (qNorm.length < 2) return [];
    return searchable.filter(r => casaBusca(r, qNorm)).slice(0, 8);
  }, [searchable, qNorm]);

  useEffect(() => {
    const onDocClick = (e) => { if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) setQOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const goToResult = (r) => { setQ(""); setQOpen(false); nav("detalhe", r.id); };
  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);
  const toggleFs = () => {
    try {
      if (!document.fullscreenElement) (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)?.call(document.documentElement);
      else (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    } catch (e) { }
  };
  return (
    <div className="min-h-screen" style={{ background: C.page }}>
      <header className="h-16 flex items-center px-4 gap-4 text-white sticky top-0 z-30" style={{ background: C.coral }}>
        <button onClick={() => setMobileNavOpen(v => !v)} className="md:hidden opacity-90 hover:opacity-100 shrink-0" title="Abrir menu" aria-label="Abrir menu">
          <Menu size={22} />
        </button>
        <div onClick={() => nav(portal === "externo" ? "inicio" : "dash")} className="flex items-center gap-2 w-auto md:w-60 xl:w-72 cursor-pointer shrink-0">
          <LogoMarca size={30} />
          <span className="text-xl font-extrabold lowercase tracking-tight">gocase</span>
          <span className="text-xs opacity-80 hidden xl:inline whitespace-nowrap">Cadastro de Fornecedores</span>
        </div>
        <div className="flex-1 max-w-xl relative" ref={searchBoxRef}>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-70" />
          <input placeholder="Busca global — nº da solicitação, CNPJ, solicitante…"
            value={q}
            onChange={e => { setQ(e.target.value); setQOpen(true); }}
            onFocus={() => q.trim().length >= 2 && setQOpen(true)}
            onKeyDown={e => { if (e.key === "Enter" && qResults[0]) goToResult(qResults[0]); if (e.key === "Escape") setQOpen(false); }}
            className="w-full rounded-xl py-2 pl-9 pr-3 text-sm text-white placeholder-white/60 outline-none" style={{ background: "rgba(255,255,255,.16)" }} />
          {qOpen && qNorm.length >= 2 && (
            <div className="absolute left-0 right-0 mt-2 rounded-2xl bg-white border shadow-xl p-2 z-40 max-h-96 overflow-auto" style={{ borderColor: C.line }}>
              {qResults.length === 0 ? (
                <div className="px-3 py-4 text-sm text-center" style={{ color: C.muted }}>Nenhum resultado para "{q.trim()}".</div>
              ) : qResults.map(r => (
                <button key={r.id} onClick={() => goToResult(r)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 text-left">
                  <span className="rounded-lg p-1.5 shrink-0" style={{ background: C.coralSoft, color: C.coral }}><FileText size={14} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate" style={{ color: C.text }}>{r.id} · {r.parceiro}</div>
                    <div className="text-xs truncate" style={{ color: C.muted }}>{r.cnpj} — {STATUS_HIST[r.status]?.label || r.status}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        <button onClick={onCycleTheme}
          title={themePref === "light" ? "Tema: Claro (clique para Escuro)" : themePref === "dark" ? "Tema: Escuro (clique para Automático)" : "Tema: Automático (clique para Claro)"}
          className="opacity-90 hover:opacity-100">
          {themePref === "light" ? <Sun size={19} /> : themePref === "dark" ? <Moon size={19} /> : <Monitor size={19} />}
        </button>
        <button onClick={toggleFs} title={fs ? "Sair da tela cheia" : "Tela cheia"} className="opacity-90 hover:opacity-100">
          {fs ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
        </button>
        <div className="relative">
          <button onClick={() => { const willOpen = !notifOpen; setNotifOpen(willOpen); if (willOpen && onOpenNotifs) onOpenNotifs(); }} className="relative block">
            <Bell size={20} />
            {badge > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full text-[10px] flex items-center justify-center font-bold" style={{ background: C.accent, color: C.ink }}>{badge}</span>}
          </button>
          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white border shadow-xl p-2 z-40 max-h-96 overflow-auto" style={{ borderColor: C.line }}>
              <div className="px-3 py-2 text-sm font-bold" style={{ color: C.text }}>Notificações</div>
              {(!notifs || notifs.length === 0) && <div className="px-3 py-4 text-sm text-center" style={{ color: C.muted }}>Sem notificações por enquanto.</div>}
              {notifs && notifs.map((n) => (
                <button key={n.id} onClick={() => { setNotifOpen(false); if (n.requestId) nav("detalhe", n.requestId); }}
                  className="w-full flex gap-3 items-start px-3 py-2.5 rounded-xl hover:bg-gray-50 text-left" style={{ background: n.read ? "transparent" : C.coralSoft }}>
                  <span className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: n.color }} />
                  <div><div className="text-sm font-medium" style={{ color: C.text }}>{n.message}</div>
                    <div className="text-xs" style={{ color: C.muted }}>{n.requestId ? n.requestId + " · " : ""}{relTime(n.ts)}</div></div>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 pl-1">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: C.accent, color: C.ink }}>{initials}</div>
          <button onClick={onLogout} className="opacity-90 hover:opacity-100"><LogOut size={18} /></button>
        </div>
      </header>

      <div className="flex">
        {mobileNavOpen && (
          <div className="fixed inset-0 bg-black/40 z-40 md:hidden" onClick={() => setMobileNavOpen(false)} />
        )}
        <aside className={`w-60 shrink-0 border-r p-3 self-start z-50
            fixed left-0 top-0 bottom-0 overflow-y-auto transition-transform duration-200
            ${mobileNavOpen ? "translate-x-0" : "-translate-x-full"}
            md:translate-x-0 md:sticky md:top-16 md:bottom-auto md:min-h-[calc(100vh-4rem)]`}
          style={{ borderColor: C.line, background: C.surface }}>
          <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: C.muted }}>
            {portal === "externo" ? "Portal do Solicitante" : "Portal Interno"}
          </div>
          {MENU[portal].filter(it => !it.roles || it.roles.includes(user?.role)).map(it => {
            const active = view === it.id;
            return (
              <button key={it.id} onClick={() => { nav(it.id); setMobileNavOpen(false); }}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium mb-1 transition"
                style={active ? { background: C.coralSoft, color: C.coral } : { color: C.text }}>
                <it.icon size={18} style={{ color: active ? C.coral : C.muted }} />{it.label}
                {active && <ChevronRight size={15} className="ml-auto" />}
              </button>
            );
          })}
        </aside>
        <main className="flex-1 p-6 w-full min-w-0" onClick={() => notifOpen && setNotifOpen(false)}>{children}</main>
      </div>
    </div>
  );
}

/* ===================== SLA / time helpers ===================== */
function parseBR(s) {
  if (!s || typeof s !== "string") return null;
  const [d, m, y] = s.split("/");
  if (!d || !m || !y) return null;
  const ts = new Date(+y, +m - 1, +d).getTime();
  return isNaN(ts) ? null : ts;
}
function fmtDuration(ms) {
  if (ms == null || ms < 0) return "—";
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  if (h < 24) return `${h}h ${totalMin % 60}min`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}
// Status em que o prazo deixa de correr: Concluída (Aprovada/Negada ficam para os movimentos
// antigos — chamado aprovado no dia 3 e concluído no dia 9 continua no prazo).
const SLA_PARADO = ["APROVADA", "NEGADA", "CONCLUIDA"];
// Momento em que o SLA parou: início da sequência atual de status parados nas movimentações
// (Aprovada em 29/10 e Concluída em 05/11 → 29/10). Voltar para análise (ex.: reabertura) volta
// a contar. Chamados sem movimentações usam aprovadoTs/finalizadoTs/última atualização.
function paradaSLA(r) {
  if (!SLA_PARADO.includes(r.status)) return null;
  let inicio = null;
  for (const mv of (r.movimentos || []).filter(x => x && x.ts).sort((a, b) => a.ts - b.ts))
    inicio = SLA_PARADO.includes(mv.status) ? (inicio || mv.ts) : null;
  return inicio || r.aprovadoTs || r.finalizadoTs || r.ultimaAtualizTs || null;
}
function calcSLAMetrics(r) {
  const now = Date.now();
  const aberturaTs = r.aberturaTs || parseBR(r.abertura);
  // O prazo exibido é uma data ("02/11/2026"): vale até o fim desse dia.
  const prazoTs = r.prazoTs || (parseBR(r.prazo) ? parseBR(r.prazo) + 86400000 - 1 : null);
  const ultimaAtualizTs = r.ultimaAtualizTs || aberturaTs;
  const finalizadoTs = ["CONCLUIDA", "NEGADA"].includes(r.status) ? (r.finalizadoTs || prazoTs || now) : null;
  const paradaTs = paradaSLA(r);
  const tempoAberto = finalizadoTs ? finalizadoTs - aberturaTs : now - aberturaTs;
  const tempoAtendimento = finalizadoTs ? finalizadoTs - aberturaTs : null;
  const inicioSLA = r.cicloTs || aberturaTs; // recadastro recomeça o ciclo
  const slaTotal = prazoTs && inicioSLA ? prazoTs - inicioSLA : 7 * 24 * 3600000;
  const slaRestante = prazoTs && !paradaTs ? prazoTs - now : null;
  const slaPct = slaTotal > 0 ? Math.min(100, Math.round((((paradaTs || now) - inicioSLA) / slaTotal) * 100)) : 0;
  // Calculado na hora (o campo `sla` gravado na abertura nunca era atualizado): com decisão,
  // compara a data da decisão com o prazo; sem decisão, o momento atual.
  let slaStatus = r.sla || "DENTRO";
  if (prazoTs) {
    if (paradaTs) slaStatus = paradaTs > prazoTs ? "VENCIDO" : "DENTRO";
    else if (now > prazoTs) slaStatus = "VENCIDO";
    else if (prazoTs - now < 24 * 3600000) slaStatus = "PROXIMO";
    else slaStatus = "DENTRO";
  }
  return { aberturaTs, prazoTs, ultimaAtualizTs, finalizadoTs, paradaTs, tempoAberto, tempoAtendimento, slaRestante, slaPct, slaStatus, slaTotal };
}
// SLA da solicitação — usar sempre este, nunca `r.sla` (fica parado em "DENTRO"). Vale para
// relatórios e indicadores de cumprimento, inclusive de chamados concluídos.
const slaDe = (r) => calcSLAMetrics(r).slaStatus;
// SLA para exibir em cards, lista e cabeçalho: chamado Concluído não mostra selo (o resultado
// fica só no histórico/relatórios).
const slaSelo = (r) => (r.status === "CONCLUIDA" ? null : SLA[slaDe(r)]);

/* Busca de solicitações por solicitante (empresa, razão social, e-mail ou nome do
   solicitante), nº do cadastro ou CNPJ. Número sozinho ("8", "008") acha o protocolo de
   sequência 8; CNPJ casa pelos dígitos, com ou sem pontuação. */
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function casaBusca(r, busca) {
  const q = semAcento(busca).trim();
  if (!q) return true;
  const dq = q.replace(/\D/g, "");
  const seq = parseInt(String(r.id || "").split("-")[2], 10);
  if (/^\d{1,6}$/.test(q) && seq === parseInt(q, 10)) return true;
  if (semAcento(r.id).includes(q)) return true;
  if (dq.length >= 3 && String(r.cnpj || "").replace(/\D/g, "").includes(dq)) return true;
  return [r.parceiro, r.dados?.razaoSocial, r.dados?.nomeFantasia, r.emailSolicitante, nomeSolicitante(r)]
    .some(t => semAcento(t).includes(q));
}

// Opener do visualizador embutido — injetado pelo <DocViewer/> (SPA de instância única).
let _openDocViewer = null;

// Descobre a natureza do documento (imagem, vídeo, PDF ou outro) pelo MIME/nome/URL.
function inferKind(ref) {
  const type = (ref.type || "").toLowerCase();
  const s = `${ref.name || ""} ${ref.url || ""}`.toLowerCase();
  if (type.startsWith("image") || /\.(png|jpe?g|webp|gif|bmp|svg)(\?|#|$)/.test(s)) return "image";
  if (type.startsWith("video") || /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/.test(s)) return "video";
  if (type.includes("pdf") || /\.pdf(\?|#|$)/.test(s) || (ref.url || "").startsWith("data:application/pdf")) return "pdf";
  return "other";
}

// Abre um documento SEM sair da página (visualização embutida). Aceita uma URL
// (string) ou um objeto { url, name/nome, type/arquivoType }. Só recorre a uma
// nova aba se o visualizador ainda não estiver montado.
function abrirDoc(ref, toast) {
  const o = typeof ref === "string" ? { url: ref } : (ref || {});
  const url = o.url;
  if (!url) { if (toast) toast("Documento sem link cadastrado."); return; }
  const valido = url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("/") ||
    (() => { try { const p = new URL(url); return p.protocol === "http:" || p.protocol === "https:"; } catch { return false; } })();
  if (!valido) { if (toast) toast("Este documento tem um caminho inválido. Edite-o e informe uma URL completa começando com https://."); return; }
  const doc = { url, name: o.name || o.nome || "Documento", type: o.type || o.arquivoType || "" };
  if (_openDocViewer) { _openDocViewer(doc); return; }
  try { window.open(url, "_blank", "noopener,noreferrer"); } catch (e) { }
}

// Visualizador de documentos embutido — abre imagens, vídeos e PDFs dentro da
// própria página, com botão de baixar. Fica montado uma vez no App.
function DocViewer() {
  const [doc, setDoc] = useState(null);
  useEffect(() => { _openDocViewer = setDoc; return () => { _openDocViewer = null; }; }, []);
  if (!doc) return null;
  const kind = inferKind(doc);
  const isExternal = /^https?:/i.test(doc.url) && !doc.url.startsWith("/api/");
  const dlUrl = doc.url.startsWith("/api/files/") ? `${doc.url}?download=1` : doc.url;
  const close = () => setDoc(null);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(15,15,22,.7)" }} onClick={close}>
      <div className="w-full max-w-5xl rounded-2xl bg-white overflow-hidden flex flex-col" style={{ border: `1px solid ${C.line}`, maxHeight: "92vh" }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b" style={{ borderColor: C.line }}>
          <FileIcon size={16} style={{ color: C.coral }} />
          <h2 className="font-bold text-sm truncate mr-auto" style={{ color: C.text }}>{doc.name}</h2>
          <a href={dlUrl} download={doc.name} className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold border hover:bg-gray-50" style={{ borderColor: C.line, color: C.text }}><Download size={14} /> Baixar</a>
          <button onClick={close} className="rounded-xl px-3 py-2 text-sm font-bold border hover:bg-gray-50" style={{ borderColor: C.line, color: C.muted }}><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-auto flex items-center justify-center bg-gray-50" style={{ minHeight: "50vh" }}>
          {kind === "image" ? <img src={doc.url} alt={doc.name} className="max-w-full max-h-[80vh] object-contain" />
            : kind === "video" ? <video src={doc.url} controls className="max-w-full max-h-[80vh]" />
              : kind === "pdf" ? <iframe title={doc.name} src={doc.url} className="w-full" style={{ border: 0, height: "80vh", background: "#fff" }} />
                : isExternal ? (
                  <div className="text-center p-8">
                    <ExternalLink size={40} style={{ color: C.coral }} className="mx-auto mb-3" />
                    <p className="text-sm mb-4" style={{ color: C.muted }}>Este documento está hospedado externamente e pode não permitir visualização embutida.</p>
                    <a href={doc.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: C.coral }}><ExternalLink size={15} /> Abrir em nova aba</a>
                  </div>
                ) : (
                  <div className="text-center p-8">
                    <FileIcon size={40} style={{ color: C.coral }} className="mx-auto mb-3" />
                    <p className="text-sm mb-4" style={{ color: C.muted }}>Pré-visualização não disponível para este tipo de arquivo.</p>
                    <a href={dlUrl} download={doc.name} className="inline-flex items-center gap-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: C.coral }}><Download size={15} /> Baixar arquivo</a>
                  </div>
                )}
        </div>
      </div>
    </div>
  );
}

/* ===================== Timeline builder ===================== */
function buildTimeline(r) {
  if (Array.isArray(r.timeline) && r.timeline.length > 0) return r.timeline;
  const aberturaTs = r.aberturaTs || parseBR(r.abertura) || Date.now();
  const fmtTs = (ts) => {
    if (!ts) return r.abertura || "—";
    const d = new Date(ts);
    return `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
  };
  const ev = [{ status: "NOVA", actor: "cliente", who: r.parceiro, ts: aberturaTs, when: fmtTs(aberturaTs), text: "Solicitação aberta no portal." }];
  // Hora real da atribuição (atribTs, gravado na 1ª movimentação da equipe); chamados antigos
  // usam a 1ª movimentação registrada. Sem nenhuma das duas, não inventa horário.
  const primeiroMov = Math.min(...(r.movimentos || []).map(mv => mv.ts).filter(Boolean));
  const atribTs = r.atribTs || (Number.isFinite(primeiroMov) ? primeiroMov : null);
  if (r.resp && r.resp !== "—" && r.resp !== "IA" && atribTs) {
    ev.push({ status: "EM_ANALISE", actor: "user", who: r.resp, ts: atribTs, when: fmtTs(atribTs), text: `Solicitação atribuída a ${r.resp}. Analisando informações e anexos.` });
  }
  if (Array.isArray(r.movimentos)) {
    r.movimentos.forEach(mv => ev.push({ status: mv.status, actor: mv.actor || "user", who: mv.who, ts: mv.ts, when: fmtTs(mv.ts), text: mv.text }));
  } else {
    if (r.status === "AGUARDANDO") { const ts = r.aguardandoTs || (aberturaTs + 3 * 3600000); ev.push({ status: "AGUARDANDO", actor: "user", who: r.resp, ts, when: fmtTs(ts), text: "Aguardando informações ou documentos complementares." }); }
    if (r.status === "APROVADA" || r.status === "CONCLUIDA") { const ts = r.aprovadoTs || r.ultimaAtualizTs || parseBR(r.prazo) || (aberturaTs + 4 * 3600000); ev.push({ status: "APROVADA", actor: "user", who: r.resp, ts, when: fmtTs(ts), text: r.msgAprovacao || "Solicitação aprovada." }); }
    if (r.status === "NEGADA" && r.resp !== "IA") { const ts = r.negadoTs || r.ultimaAtualizTs || parseBR(r.prazo) || (aberturaTs + 4 * 3600000); ev.push({ status: "NEGADA", actor: "user", who: r.resp, ts, when: fmtTs(ts), text: r.msgNegativa || "Solicitação negada." }); }
    if (r.status === "CONCLUIDA") { const ts = r.concluidoTs || r.finalizadoTs || (aberturaTs + 5 * 3600000); ev.push({ status: "CONCLUIDA", actor: "user", who: r.resp, ts, when: fmtTs(ts), text: "Processo concluído e solicitante comunicado." }); }
  }
  // Só movimentações de status e envios de documentos: as mensagens ficam no chat.
  return ev.sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

/* ===================== SLA Panel ===================== */
function SLAPanel({ r }) {
  const m = calcSLAMetrics(r);
  const slaInfo = SLA[m.slaStatus] || SLA.DENTRO;
  const isOpen = !["CONCLUIDA", "NEGADA"].includes(r.status);
  const rows = [
    ["Aberta em", r.abertura || "—"],
    ["Prazo SLA", r.prazo || "—"],
    ["Última atualização", r.ultimaAtualiz || r.abertura || "—"],
    ["Tempo em aberto", fmtDuration(m.tempoAberto)],
    ["Tempo de atendimento", m.tempoAtendimento ? fmtDuration(m.tempoAtendimento) : (isOpen ? "Em andamento" : "—")],
  ];
  return (
    <Card className="p-5 mb-5">
      <div className="flex items-center gap-2 mb-3">
        <Clock size={16} style={{ color: C.coral }} />
        <h2 className="font-bold text-sm" style={{ color: C.text }}>Indicadores de SLA</h2>
        <div className="ml-auto">{slaSelo(r) ? <Pill {...slaInfo} />
          : <span className="text-[11px]" style={{ color: C.muted }}>Histórico: {m.slaStatus === "VENCIDO" ? "decidido após o prazo" : "cumprido no prazo"}</span>}</div>
      </div>
      <div className="mb-4">
        <div className="flex justify-between text-xs mb-1" style={{ color: C.muted }}>
          <span>Uso do prazo</span>
          <span style={{ color: m.slaPct >= 100 ? C.coral : m.slaPct >= 80 ? C.yellow : C.green, fontWeight: 700 }}>{m.slaPct}%</span>
        </div>
        <div className="rounded-full h-2.5 overflow-hidden" style={{ background: C.line }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, m.slaPct)}%`, background: m.slaPct >= 100 ? C.coral : m.slaPct >= 80 ? C.yellow : C.green }} />
        </div>
        {m.paradaTs && (
          <div className="text-xs mt-1" style={{ color: C.muted }}>
            Prazo encerrado na decisão em {new Date(m.paradaTs).toLocaleDateString("pt-BR")}{m.slaStatus === "VENCIDO" ? " (após o prazo)." : " (dentro do prazo)."}
          </div>
        )}
        {isOpen && m.slaRestante != null && (
          <div className="text-xs mt-1" style={{ color: m.slaRestante < 0 ? C.coral : C.muted }}>
            {m.slaRestante < 0 ? `Vencido há ${fmtDuration(Math.abs(m.slaRestante))}` : `Restam ${fmtDuration(m.slaRestante)}`}
          </div>
        )}
      </div>
      <div className="space-y-2">
        {rows.map(([label, val]) => (
          <div key={label} className="flex items-center justify-between text-xs">
            <span style={{ color: C.muted }}>{label}</span>
            <span className="font-semibold" style={{ color: C.text }}>{val}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ===================== Chat persistente ===================== */
/* Chat do chamado, o mesmo para os dois lados:
   - equipe (padrão): mensagem sai como "equipe" via onSendMsg(reqId, msg); "minha" = do
     usuário logado (cada atendente aparece separado);
   - solicitante (`fornecedor`): usado em "Acompanhar solicitação"; mensagem sai como
     "cliente" via onEnviar(msg) (servidor grava, reabre se encerrado e avisa a equipe);
     anexos sobem pela rota pública.
   Cada um edita/exclui só as PRÓPRIAS mensagens (onEditar(msg, texto) / onExcluir(msg));
   a excluída vira "Mensagem apagada". As do solicitante aparecem com o nome tirado do
   e-mail dele (nomeSolicitante). */
function ChatPanel({ r, currentUser, onSendMsg, onReopenRequest, fornecedor = false, onEnviar, onEditar, onExcluir }) {
  const [texto, setTexto] = useState("");
  const [arquivos, setArquivos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [subindo, setSubindo] = useState(false);
  const [erro, setErro] = useState("");
  const [editando, setEditando] = useState(null); // { id, texto }
  const endRef = useRef(null);
  const msgs = Array.isArray(r.chat) ? r.chat : [];
  const isClosed = ["CONCLUIDA", "NEGADA"].includes(r.status);
  const isInternal = !fornecedor && isInterno(currentUser?.role);
  const ehMinha = (msg) => (fornecedor ? msg.role === "cliente"
    : msg.role !== "cliente" && (msg.autorEmail ? msg.autorEmail === currentUser?.email : msg.autor === currentUser?.name));
  const autorDe = (msg) => (msg.role === "cliente" ? (fornecedor ? msg.autor : nomeSolicitante(r)) || msg.autor : msg.autor);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs.length]);
  const enviar = async () => {
    const t = texto.trim();
    if ((!t && arquivos.length === 0) || enviando) return;
    const msg = { id: `msg-${Date.now()}`, ts: Date.now(), role: isInternal ? "equipe" : "cliente", autor: currentUser?.name || "Usuário", autorEmail: currentUser?.email || "", texto: t, arquivos: arquivos.map(f => ({ name: f.name, url: f.url, type: f.type })) };
    setErro("");
    if (fornecedor) {
      setEnviando(true);
      const ok = await onEnviar(msg);
      setEnviando(false);
      if (!ok) { setErro("Não foi possível enviar agora. Tente novamente."); return; }
    } else {
      onSendMsg(r.id, msg);
      if (isClosed && !isInternal) onReopenRequest(r.id, msg);
    }
    setTexto(""); setArquivos([]);
  };
  const salvarEdicao = async () => {
    const t = (editando?.texto || "").trim();
    const msg = msgs.find(m => m.id === editando?.id);
    if (!msg) { setEditando(null); return; }
    if (!t && !(msg.arquivos || []).length) { setErro("A mensagem não pode ficar vazia — use Excluir."); return; }
    const ok = await onEditar(msg, t);
    if (ok === false) { setErro("Não foi possível editar agora. Tente novamente."); return; }
    setErro(""); setEditando(null);
  };
  const excluir = async (msg) => {
    if (!window.confirm("Excluir esta mensagem? Ela some para todos e aparece como \"Mensagem apagada\".")) return;
    const ok = await onExcluir(msg);
    if (ok === false) setErro("Não foi possível excluir agora. Tente novamente.");
  };
  const anexar = async (e) => {
    const lista = Array.from(e.target.files || []); e.target.value = "";
    if (!lista.length) return;
    setErro(""); setSubindo(true);
    try {
      const novos = await Promise.all(lista.map(f => (fornecedor ? db.uploadPublicFile(f) : db.uploadFile(f))));
      setArquivos(a => [...a, ...novos].slice(0, 5));
    } catch (er) { setErro(er?.message || "Não foi possível anexar o arquivo."); }
    finally { setSubindo(false); }
  };
  const handleKey = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } };
  const fmtMsgTime = (ts) => { const d = new Date(ts); return `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; };
  return (
    <Card className="flex flex-col" style={{ minHeight: 340 }}>
      <div className="flex items-center gap-2 px-5 py-3 border-b flex-wrap" style={{ borderColor: C.line }}>
        <MessageSquare size={16} style={{ color: C.coral }} />
        <h2 className="font-bold text-sm" style={{ color: C.text }}>{fornecedor ? "Chat com a equipe gocase" : "Chat do chamado"}</h2>
        {!fornecedor && <span className="text-[11px]" style={{ color: C.muted }}>· visível para o solicitante em "Acompanhar solicitação"</span>}
        {isClosed && <span className="ml-auto text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: C.coralSoft, color: C.coral }}>{isInternal ? "Encerrado — uma mensagem do solicitante reabre" : "Encerrado — envie uma mensagem para reabrir"}</span>}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: 320 }}>
        {msgs.length === 0 && <div className="text-center text-sm py-8" style={{ color: C.muted }}>{fornecedor ? "Nenhuma mensagem ainda. Escreva aqui para falar com a equipe de cadastro da gocase." : "Nenhuma mensagem ainda. Use o chat para comunicação direta sobre este chamado."}</div>}
        {msgs.map((msg) => {
          const isMine = ehMinha(msg);
          const apagada = !!msg.excluida;
          const editada = !apagada && (msg.editada || !!msg.editadaTs);
          const emEdicao = editando?.id === msg.id;
          return (
            <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[80%]">
                <div className="text-[10px] mb-1" style={{ color: C.muted, textAlign: isMine ? "right" : "left" }}>
                  {autorDe(msg)}{!fornecedor && msg.role === "cliente" ? " (solicitante)" : ""} · {fmtMsgTime(msg.ts)}{editada ? " · editada" : ""}
                </div>
                {apagada ? (
                  <div className="rounded-2xl px-4 py-2 text-xs italic" style={{ color: C.muted, border: `1px dashed ${C.line}` }}>Mensagem apagada</div>
                ) : emEdicao ? (
                  <div className="rounded-2xl p-2 border" style={{ borderColor: C.coral, background: C.surface }}>
                    <textarea value={editando.texto} onChange={e => setEditando(s => ({ ...s, texto: e.target.value }))} rows={3} maxLength={4000} autoFocus
                      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); salvarEdicao(); } if (e.key === "Escape") setEditando(null); }}
                      className="w-full rounded-xl border px-3 py-2 text-sm resize-none bg-white" style={{ borderColor: C.line }} />
                    <div className="flex gap-3 justify-end text-xs font-semibold mt-1">
                      <button onClick={() => setEditando(null)} style={{ color: C.muted }}>Cancelar</button>
                      <button onClick={salvarEdicao} style={{ color: C.coral }}>Salvar</button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl px-4 py-2.5 text-sm" style={{ background: isMine ? C.coral : C.bg, color: isMine ? "white" : C.text, border: isMine ? "none" : `1px solid ${C.line}`, borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px" }}>
                    {msg.texto && <p className="whitespace-pre-wrap break-words">{msg.texto}</p>}
                    {msg.arquivos?.length > 0 && <div className="mt-2 space-y-1">{msg.arquivos.map((f, i) => <button key={i} onClick={() => abrirDoc(f, null)} className="flex items-center gap-1 text-xs underline opacity-90 text-left"><Paperclip size={11} className="shrink-0" />{f.name}</button>)}</div>}
                  </div>
                )}
                {isMine && !apagada && !emEdicao && (onEditar || onExcluir) && (
                  <div className="flex gap-3 justify-end mt-1 text-[11px] font-semibold">
                    {onEditar && <button onClick={() => { setErro(""); setEditando({ id: msg.id, texto: msg.texto || "" }); }} style={{ color: C.muted }}>Editar</button>}
                    {onExcluir && <button onClick={() => excluir(msg)} style={{ color: C.danger }}>Excluir</button>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <div className="border-t p-3" style={{ borderColor: C.line }}>
        {erro && <div className="text-xs mb-2 font-semibold" style={{ color: C.danger }}>{erro}</div>}
        {arquivos.length > 0 && <div className="flex gap-2 mb-2 flex-wrap">{arquivos.map((f, i) => <div key={i} className="flex items-center gap-1 text-xs rounded-lg px-2 py-1" style={{ background: C.coralSoft, color: C.coral }}><Paperclip size={11} />{f.name}<button onClick={() => setArquivos(a => a.filter((_, j) => j !== i))}><X size={11} /></button></div>)}</div>}
        <div className="flex gap-2 items-end">
          <textarea value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={handleKey} maxLength={4000} placeholder={isClosed && !isInternal ? "Envie uma mensagem para reabrir o chamado…" : "Escreva uma mensagem… (Enter para enviar)"} rows={2} className="flex-1 min-w-0 rounded-xl border px-3 py-2 text-sm resize-none bg-white" style={{ borderColor: C.line }} />
          <label className="cursor-pointer rounded-xl p-2.5 hover:bg-gray-50 shrink-0" title={fornecedor ? "Anexar documento (até 10 MB; programas e scripts não são aceitos)" : "Anexar arquivo"}>
            <input type="file" className="hidden" multiple accept={fornecedor ? PUBLIC_FILE_ACCEPT : undefined} onChange={anexar} />
            {subindo ? <Loader2 size={18} className="animate-spin" style={{ color: C.coral }} /> : <Paperclip size={18} style={{ color: C.muted }} />}
          </label>
          <button onClick={enviar} disabled={enviando || subindo} className="rounded-xl px-4 py-2.5 text-sm font-bold text-white flex items-center gap-1.5 shrink-0" style={{ background: C.coral, opacity: enviando || subindo ? .7 : 1 }}>
            {enviando ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}Enviar
          </button>
        </div>
      </div>
    </Card>
  );
}

/* Consulta o CNPJ na base de clientes gocase (Reseller / Datamart). Depende da
   sessão da plataforma GoDeploy de quem está logado — sem ela aparece como indisponível. */
function ResellerCard({ cnpj }) {
  const [res, setRes] = useState(null);
  useEffect(() => {
    let alive = true;
    setRes(null);
    db.resellerLookup(cnpj).then(r => { if (alive) setRes(r || { found: false, error: "lookup_error" }); });
    return () => { alive = false; };
  }, [cnpj]);
  const indisponivel = res && !res.found && res.error;
  return (
    <Card className="p-4 flex items-start gap-3">
      <span className="rounded-lg p-2 shrink-0" style={{ background: C.coralSoft, color: C.coral }}><Users size={16} /></span>
      <div className="text-sm min-w-0">
        <div className="font-bold" style={{ color: C.text }}>Base de clientes gocase (Reseller)</div>
        {!res ? <div className="flex items-center gap-2" style={{ color: C.muted }}><Loader2 size={13} className="animate-spin" /> Consultando…</div>
          : res.found ? <>
              <div style={{ color: C.text }}>CNPJ já está na base: <b>{res.nomeFantasia || res.razaoSocial}</b>{res.razaoSocial && res.nomeFantasia !== res.razaoSocial ? ` (${res.razaoSocial})` : ""}.</div>
              <div className="text-xs mt-0.5" style={{ color: C.muted }}>
                IE no Reseller: <b style={{ color: C.text }}>{res.inscricaoEstadual || "não informada"}</b>
                {res.contribuinteIcms ? <> · Contribuinte ICMS: <b style={{ color: C.text }}>{res.contribuinteIcms}</b></> : null}
              </div>
            </>
          : indisponivel ? <div style={{ color: C.muted }}>Consulta indisponível agora{res.error === "not_authenticated" ? " — entre na plataforma GoDeploy neste navegador para habilitar" : ""}.</div>
          : <div style={{ color: C.muted }}>CNPJ não encontrado na base de clientes.</div>}
      </div>
    </Card>
  );
}

/* Documento pedido pelo fornecedor, no chamado. A equipe envia com um clique (usa o
   arquivo/link atual do acervo) ou anexa um arquivo na hora; o fornecedor baixa em
   "Acompanhar solicitação" (protocolo + CNPJ). O envio pode ser cancelado. */
// Documento do acervo de um pedido: pelo id e, se o documento foi recriado no Acervo (id novo),
// pela dupla documento + empresa ("Contrato Social — Go Comércio"). Igual a docDoAcervo() no worker.
function docDoAcervo(acervo, d) {
  const lista = acervo || [];
  return lista.find(x => x.id === d.docId)
    || lista.find(x => baseDe(x) === baseDe(d) && (empresaDe(x) || "") === (empresaDe(d) || "")) || null;
}
function DocEnvioItem({ d, acervo, interno, onLiberar, onCancelar }) {
  const fileRef = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const doc = docDoAcervo(acervo, d);
  const partes = doc ? acervoPartes(doc) : { arquivo: null, link: "" };
  const conteudo = d.arquivoEnviado || partes.arquivo || (linkValido(partes.link) ? partes.link : null);
  const abrir = () => {
    if (d.arquivoEnviado) abrirDoc({ ...d.arquivoEnviado, nome: d.arquivoEnviado.name || d.nome });
    else if (partes.arquivo) abrirDoc({ ...partes.arquivo, nome: partes.arquivo.name || d.nome });
    else if (linkValido(partes.link)) abrirDoc(partes.link);
    else if (d.url) abrirDoc(d);
  };
  const anexar = async (e) => {
    const file = e.target.files?.[0]; if (e.target) e.target.value = "";
    if (!file) return;
    setEnviando(true); setErroEnvio("");
    try { const up = await db.uploadFile(file); await onLiberar(d.docId, { url: up.url, name: file.name, type: up.type || file.type || "" }); }
    catch (er) { setErroEnvio(er?.message || "Não foi possível enviar o arquivo."); }
    finally { setEnviando(false); }
  };
  const quando = d.liberadoTs ? new Date(d.liberadoTs).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const status = d.automatico ? { t: "Enviado automaticamente", c: C.green }
    : d.liberado ? { t: `Enviado pela equipe${quando ? ` em ${quando}` : ""}${d.liberadoPor ? ` · ${d.liberadoPor}` : ""}`, c: C.green }
    : d.foraDaRegra ? { t: "Outra empresa gocase — não se aplica", c: C.muted }
    : { t: conteudo ? "Pendente de envio" : "Sem arquivo no acervo — anexe para enviar", c: C.yellow };
  return (
    <div className="rounded-xl border px-3 py-2.5 text-sm" style={{ borderColor: C.line, color: C.text }}>
      <div className="flex items-center gap-2">
        <button onClick={abrir} disabled={!conteudo && !d.url} className="rounded-lg p-1.5 shrink-0" title="Abrir" style={{ background: C.coralSoft, color: C.coral, opacity: conteudo || d.url ? 1 : .5 }}><FileIcon size={15} /></button>
        <span className="flex-1 min-w-0">
          <button onClick={abrir} disabled={!conteudo && !d.url} className="font-medium truncate block text-left max-w-full hover:underline disabled:no-underline">{d.nome}</button>
          <span className="text-[10px] font-semibold" style={{ color: status.c }}>{status.t}</span>
        </span>
      </div>
      {interno && !d.automatico && (
        <div className="flex gap-3 flex-wrap mt-2 pl-9 text-xs font-semibold">
          <input ref={fileRef} type="file" className="hidden" onChange={anexar} accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" />
          {d.liberado ? (
            <button onClick={() => onCancelar(d.docId)} style={{ color: C.danger }}>Cancelar envio</button>
          ) : (
            <>
              {conteudo && <button onClick={() => onLiberar(d.docId, null)} className="inline-flex items-center gap-1" style={{ color: C.green }}><Send size={12} /> Enviar ao solicitante</button>}
              <button onClick={() => !enviando && fileRef.current?.click()} className="inline-flex items-center gap-1" style={{ color: C.coral }}>
                {enviando ? <Loader2 size={12} className="animate-spin" /> : <Paperclip size={12} />} {conteudo ? "Anexar outro arquivo e enviar" : "Anexar arquivo e enviar"}
              </button>
            </>
          )}
          {erroEnvio && <span className="basis-full font-semibold" style={{ color: C.danger }}>{erroEnvio}</span>}
        </div>
      )}
    </div>
  );
}

/* ===================== Detalhe ===================== */
function Detalhe({ r, back, interno, openModal, currentUser, onSendMsg, onReopenRequest, onEditMsg, onDeleteMsg, acervo, onLiberarDoc, onCancelarEnvio, toast, onAbrirGoService, onMudarStatus }) {
  if (!r) return null;
  const tl = buildTimeline(r);
  return (
    <div>
      <button onClick={back} className="flex items-center gap-1 text-sm mb-3" style={{ color: C.muted }}><ArrowLeft size={15} /> Voltar</button>
      <div className="flex items-center gap-3 mb-1 flex-wrap">
        <h1 className="text-2xl font-bold font-mono" style={{ color: C.text }}>{r.id}</h1>
        <Pill {...(STATUS_HIST[r.status] || STATUS.NOVA)} />{slaSelo(r) && <Pill {...slaSelo(r)} />}
      </div>
      <p className="text-sm mb-4" style={{ color: C.muted }}>{r.tipo} · Aberta em {r.abertura} · Prazo SLA {r.prazo} · Responsável {r.resp}</p>
      <SLAPanel r={r} />
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <h2 className="font-bold" style={{ color: C.text }}>Dados do solicitante</h2>
              {r.dados?.fonte && <span className="text-[11px]" style={{ color: C.muted }}>Fonte: {r.dados.fonte}</span>}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {(() => {
                const d = r.dados || {};
                const ie = (d.inscricaoEstadual || r.ie || "").trim();
                const endereco = [d.logradouro, d.complemento, d.bairro, [d.municipio, d.estado].filter(Boolean).join("/"), d.cep].filter(Boolean).join(" · ");
                return [
                  ["Razão social", d.razaoSocial || r.parceiro], ["Nome fantasia", d.nomeFantasia || "—"],
                  ["CNPJ", r.cnpj], ["Inscrição estadual", ie ? (ie.toUpperCase() === "ISENTO" ? "Isento" : ie) : "Não informada"],
                  ["Situação cadastral", d.situacao || "—"], ["UF", r.uf],
                  ["Contato", d.nomeContato || "—"], ["Telefone", d.telefone || "—"],
                  ...(r.empresaGocase ? [["Documentos da empresa", EMPRESA_NOME[r.empresaGocase] || r.empresaGocase]] : []),
                  ["E-mail do solicitante", r.emailSolicitante || r.email || "—"], ["E-mail da empresa (Receita)", d.email || "—"],
                  ["Endereço", endereco || "—"],
                ];
              })().map(([k, v]) =>
                <div key={k}><div className="text-xs" style={{ color: C.muted }}>{k}</div><div className="font-medium break-words" style={{ color: C.text }}>{v}</div></div>)}
            </div>
          </Card>
          {interno && <ResellerCard cnpj={r.cnpj} />}
          <Card className="p-5">
            <h2 className="font-bold mb-3" style={{ color: C.text }}>Anexos enviados pelo solicitante</h2>
            {(r.anexos && r.anexos.length > 0) ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {r.anexos.map((a, i) => {
                  const isImg = (a.type || "").startsWith("image"); const isVid = (a.type || "").startsWith("video"); const isPdf = (a.type || "").includes("pdf");
                  return (
                    <button key={i} onClick={() => abrirDoc(a, null)} className="block rounded-xl border overflow-hidden text-left w-full hover:shadow-md transition" style={{ borderColor: C.line }}>
                      <div className="h-24 flex items-center justify-center bg-gray-50">
                        {isImg ? <img src={a.url} alt={a.name} className="h-full w-full object-cover" />
                          : isVid ? <video src={a.url} className="h-full w-full object-cover" muted />
                            : <div style={{ color: C.coral }}>{isPdf ? <FileIcon size={26} /> : ehPlanilha(a) ? <FileSpreadsheet size={26} style={{ color: C.green }} /> : <Paperclip size={26} />}</div>}
                      </div>
                      <div className="p-2">
                        <div className="text-xs font-medium truncate" style={{ color: C.text }}>{a.name}</div>
                        <div className="text-[10px] flex items-center gap-1 font-semibold" style={{ color: C.coral }}>
                          {isVid && <Film size={10} />}<ExternalLink size={10} />Abrir / baixar
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm" style={{ color: C.muted }}>Nenhum anexo enviado pelo solicitante nesta solicitação.</p>
            )}
          </Card>
          {/* Mensagem do fornecedor — visível para equipe interna */}
          {(r.mensagemCadastro || (r.tipo === "Cadastro" && r.problema && r.problema !== "Solicitação de cadastro / homologação de parceiro.")) && (
            <Card className="p-5" style={{ borderColor: C.cyan + "50", background: C.cyan + "08" }}>
              <div className="flex items-center gap-2 mb-2">
                <MessageSquare size={16} style={{ color: C.cyan }} />
                <h2 className="font-bold text-sm" style={{ color: C.text }}>Mensagem do solicitante</h2>
              </div>
              <p className="text-sm whitespace-pre-wrap" style={{ color: C.text }}>
                {r.mensagemCadastro || r.problema}
              </p>
            </Card>
          )}
          {((r.docsEnviados && r.docsEnviados.length > 0) || (r.docsSolicitados && r.docsSolicitados.length > 0) || (r.docsNaoEncontrados && r.docsNaoEncontrados.length > 0)) && (
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2 flex-wrap mb-1">
                <h2 className="font-bold" style={{ color: C.text }}>Documentos que o solicitante pediu à gocase</h2>
                {interno && (r.docsEnviados || []).some(d => d.liberado || d.automatico) && (
                  <button onClick={() => {
                    const txt = `Olá! Os documentos da gocase da sua solicitação ${r.id} estão disponíveis para download em ${window.location.origin} → "Acompanhar solicitação" (protocolo ${r.id} e CNPJ ${r.cnpj}).`;
                    try { navigator.clipboard.writeText(txt).then(() => toast && toast("Aviso copiado — cole no e-mail ou WhatsApp do solicitante."), () => toast && toast(txt)); } catch (e) { toast && toast(txt); }
                  }} className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: C.coral }}><Mail size={13} /> Copiar aviso para o solicitante</button>
                )}
              </div>
              <p className="text-xs mb-3" style={{ color: C.muted }}>Os de <b>envio automático</b> já foram liberados ao enviar a solicitação. Os demais: clique em <b>Enviar ao solicitante</b> — ele baixa em "Acompanhar solicitação" (protocolo + CNPJ).</p>
              {r.docsEnviados && r.docsEnviados.length > 0 ? (
                <div className="grid sm:grid-cols-2 gap-2">
                  {r.docsEnviados.map((d, i) => (
                    <DocEnvioItem key={d.docId || i} d={d} acervo={acervo} interno={interno}
                      onLiberar={(docId, arquivo) => onLiberarDoc(r.id, docId, arquivo)} onCancelar={(docId) => onCancelarEnvio(r.id, docId)} />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {(r.docsSolicitados || []).map((d, i) => <div key={i} className="flex items-center gap-2 text-sm" style={{ color: C.text }}><FileCheck size={15} style={{ color: C.coral }} /> {d}</div>)}
                </div>
              )}
              {r.docsNaoEncontrados && r.docsNaoEncontrados.length > 0 && (
                <div className="mt-3 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: C.yellow + "66", background: C.yellow + "12", color: C.text }}>
                  <div className="font-semibold mb-1 flex items-center gap-1"><AlertTriangle size={13} style={{ color: C.yellow }} /> Itens da lista do solicitante que não estão no acervo</div>
                  {r.docsNaoEncontrados.join(" · ")}
                </div>
              )}
              {r.listaDocumentos && (
                <details className="mt-3 text-xs" style={{ color: C.muted }}>
                  <summary className="cursor-pointer font-semibold">Lista colada pelo solicitante</summary>
                  <pre className="mt-2 whitespace-pre-wrap font-sans" style={{ color: C.text }}>{r.listaDocumentos}</pre>
                </details>
              )}
            </Card>
          )}
          {interno && (
            <div className="space-y-3">
              {/* Mudar status: os mesmos status do quadro; os que pedem informação abrem a janela */}
              {onMudarStatus && (
                <div className="flex items-center gap-2 flex-wrap">
                  <label htmlFor={`status-${r.id}`} className="text-xs font-semibold" style={{ color: C.muted }}>Mudar status:</label>
                  <select id={`status-${r.id}`} value="" onChange={e => { if (e.target.value) onMudarStatus(r.id, e.target.value); }}
                    className="rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line, color: C.text }}>
                    <option value="">Selecione o novo status…</option>
                    {Object.entries(STATUS).filter(([k]) => k !== r.status).map(([k, st]) => <option key={k} value={k}>{st.label}</option>)}
                  </select>
                </div>
              )}
              {/* Submissão setorial — apenas para solicitações de Cadastro em andamento */}
              {r.tipo === "Cadastro" && r.status !== "CONCLUIDA" && (
                <div>
                  <div className="text-xs font-semibold mb-2" style={{ color: C.muted }}>Submeter para análise setorial:</div>
                  <div className="flex gap-2 flex-wrap">
                    <Btn icon={ShieldCheck} variant="outline" color="#7B5EA7" onClick={() => openModal("juridico")}>Setor Jurídico</Btn>
                    <Btn icon={FileCheck}   variant="outline" color="#0077B6" onClick={() => openModal("fiscal")}>Setor Fiscal</Btn>
                    <Btn icon={TrendingUp}  variant="outline" color="#008B8B" onClick={() => openModal("financeiro")}>Setor Financeiro</Btn>
                  </div>
                  {onAbrirGoService && (
                    <div className="mt-3 flex items-center gap-3 flex-wrap">
                      <Btn icon={ExternalLink} variant={r.status === "JURIDICO" ? "solid" : "outline"} color="#7B5EA7" onClick={onAbrirGoService}>Abrir chamado no Jurídico (GoService)</Btn>
                      {r.goserviceJuridico?.preparadoTs && <span className="text-xs" style={{ color: C.muted }}>Formulário preparado em {new Date(r.goserviceJuridico.preparadoTs).toLocaleString("pt-BR")} por {r.goserviceJuridico.por}</span>}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <ChatPanel r={r} currentUser={currentUser} onSendMsg={onSendMsg} onReopenRequest={onReopenRequest} onEditar={(msg, t) => onEditMsg(r.id, msg.id, t)} onExcluir={(msg) => onDeleteMsg(r.id, msg.id)} />
          {interno && (r.avisos || []).length > 0 && (
            <Card className="p-4">
              <h2 className="font-bold text-sm mb-2" style={{ color: C.text }}>Avisos no Slack</h2>
              <ul className="space-y-1 text-xs">
                {[...r.avisos].reverse().slice(0, 8).map((a, i) => (
                  <li key={i} className="flex gap-2" style={{ color: a.erro ? C.danger : C.muted }}>
                    <span>{new Date(a.ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                    <span>{{ abertura: "Nova solicitação", status: "Mudança de etapa", documento: "Documento liberado", chat: "Mensagem no chat" }[a.tipo] || a.tipo}</span>
                    <span>{a.erro ? `— não enviado: ${a.erro}` : `— no canal, marcando ${a.para}${a.obs ? ` (${a.obs})` : ""}`}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <Card className="p-5 self-start">
          <h2 className="font-bold mb-4" style={{ color: C.text }}>Linha do tempo</h2>
          <div className="relative pl-6">
            <div className="absolute left-2 top-1 bottom-1 w-px" style={{ background: C.line }} />
            {tl.map((t, i) => {
              const dot = t.actor === "ia" ? C.violet : t.actor === "cliente" ? C.cyan : C.coral;
              const stDef = STATUS_HIST[t.status] || STATUS.NOVA;
              return (
                <div key={i} className="relative mb-5">
                  <span className="absolute -left-[18px] top-1 w-3 h-3 rounded-full border-2 border-white" style={{ background: dot }} />
                  <div className="flex items-center gap-2 flex-wrap">
                    <Pill label={stDef.label} color={stDef.color} />
                    {t.actor === "ia" && <Sparkles size={13} style={{ color: C.violet }} />}
                  </div>
                  <div className="text-xs mt-1" style={{ color: C.muted }}>{t.who} · {t.when}</div>
                  <p className="text-sm mt-0.5" style={{ color: C.text }}>{t.text}</p>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

/* ===================== External screens (acesso público) ===================== */
// Documentos do acervo liberados ao fornecedor (envio automático) + os que a equipe
// ainda vai enviar. Arquivos abrem no visualizador embutido; links do Drive também.
function DocsLiberados({ entregues = [], pendentes = [] }) {
  if (!entregues.length && !pendentes.length) return null;
  return (
    <Card className="p-5 mt-4">
      {entregues.length > 0 && (
        <>
          <div className="flex items-center gap-2 mb-3">
            <Download size={16} style={{ color: C.green }} />
            <h2 className="font-bold" style={{ color: C.text }}>Documentos da gocase liberados para você</h2>
          </div>
          <div className="space-y-2">
            {entregues.map(d => (
              <div key={d.id} className="flex items-center gap-3 rounded-xl border px-3 py-2.5 flex-wrap" style={{ borderColor: C.line }}>
                <span className="rounded-lg p-1.5 shrink-0" style={{ background: C.coralSoft, color: C.coral }}><FileIcon size={15} /></span>
                <span className="flex-1 min-w-0 text-sm font-medium truncate" style={{ color: C.text }}>{d.nome}</span>
                {d.arquivo && <Btn icon={Eye} variant="outline" onClick={() => abrirDoc({ ...d.arquivo, nome: d.arquivo.name || d.nome })}>Abrir / baixar</Btn>}
                {d.link && <Btn icon={ExternalLink} variant="outline" onClick={() => abrirDoc(d.link)}>Link do Drive</Btn>}
              </div>
            ))}
          </div>
        </>
      )}
      {pendentes.length > 0 && (
        <p className={`text-xs ${entregues.length ? "mt-4" : ""}`} style={{ color: C.muted }}>
          A equipe gocase envia depois da análise: <b style={{ color: C.text }}>{pendentes.join(", ")}</b>.
        </p>
      )}
    </Card>
  );
}

// Solicitação de cadastro aberta a qualquer pessoa: só o CNPJ é obrigatório. Ao
// digitar os 14 dígitos, os dados são buscados na Receita Federal, inclusive se a
// empresa tem Inscrição Estadual ativa ou é isenta.
function ExtNovaCad({ toast, acervo, goStatus }) {
  const docsDisponiveis = useMemo(() => acervo || [], [acervo]);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(""); // validação do passo
  const [erroCnpj, setErroCnpj] = useState(""); // resultado da consulta do CNPJ (não apaga o erro do passo)
  const [consultado, setConsultado] = useState(false);
  const [ieStatus, setIeStatus] = useState(""); // contribuinte | isento | desconhecido
  const [fonte, setFonte] = useState("");
  const ieConsultadaRef = useRef(""); // IE que veio da consulta (restaurada ao desmarcar "isento")
  const [protocolo, setProtocolo] = useState(null);
  const vazio = {
    cnpj: "", emailSolicitante: "", nomeContato: "", telefone: "", email: "",
    razaoSocial: "", nomeFantasia: "", inscricaoEstadual: "", situacao: "",
    cep: "", logradouro: "", bairro: "", municipio: "", estado: "", complemento: "",
  };
  const [f, setF] = useState(vazio);
  const [meusDocs, setMeusDocs] = useState([]);
  const [uploadKey, setUploadKey] = useState(0);
  // Marcação manual (chaveada por id do documento do acervo) — prevalece sobre a lista colada.
  const [solicitar, setSolicitar] = useState({});
  const [lista, setLista] = useState(""); // lista de documentos colada pelo fornecedor
  const [casamento, setCasamento] = useState({ ids: new Set(), naoEncontrados: [], total: 0 });
  const [mensagem, setMensagem] = useState("");
  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.value }));
  // Empresa gocase cujos documentos o fornecedor recebe (BB × Go) — ver empresaDoFornecedor().
  const regra = empresaDoFornecedor(f.inscricaoEstadual, mensagem);
  const docsDaLista = aplicarRegraEmpresa(casamento.ids, docsDisponiveis, regra.empresa);
  const finalIds = (() => {
    const desejados = new Set([...casamento.ids, ...Object.keys(solicitar).filter(id => solicitar[id])]);
    const out = aplicarRegraEmpresa(desejados, docsDisponiveis, regra.empresa);
    Object.keys(solicitar).forEach(id => { if (solicitar[id] === false) out.delete(id); });
    return out;
  })();
  const marcado = (id) => finalIds.has(id);
  const toggleDoc = (id) => setSolicitar(s => ({ ...s, [id]: !marcado(id) }));
  const selecionados = docsDisponiveis.filter(d => marcado(d.id));
  // Ao colar/editar a lista, marca sozinho as caixas correspondentes (sem clicar uma a uma).
  useEffect(() => {
    const t = setTimeout(() => setCasamento(casarListaDocumentos(lista, docsDisponiveis, regra.empresa)), 300);
    return () => clearTimeout(t);
  }, [lista, docsDisponiveis, regra.empresa]);
  const isento = f.inscricaoEstadual.trim().toUpperCase() === "ISENTO";
  const cnpjOk = cnpjValido(f.cnpj);

  const localizar = async () => {
    const d = (f.cnpj || "").replace(/\D/g, "");
    if (!cnpjValido(d)) { setErroCnpj("Informe um CNPJ válido (14 dígitos)."); return; }
    setErroCnpj(""); setLoading(true);
    const dados = await consultarCNPJ(d);
    setConsultado(true); setLoading(false);
    setErro(e => (e.startsWith("Aguarde a consulta") ? "" : e));
    if (!dados) {
      setIeStatus("desconhecido"); setFonte("");
      setErroCnpj("Não foi possível consultar o CNPJ agora. Você pode preencher os dados manualmente ou tentar de novo.");
      return;
    }
    setErroCnpj("");
    const { ieStatus: st, fonte: fnt, ...campos } = dados;
    setF(s => ({ ...s, ...campos, cnpj: s.cnpj }));
    setIeStatus(st); setFonte(fnt || "");
    ieConsultadaRef.current = st === "contribuinte" ? campos.inscricaoEstadual : "";
    toast(st === "contribuinte" ? "Dados localizados, incluindo a inscrição estadual."
      : st === "isento" ? "Dados localizados. Nenhuma inscrição estadual ativa: marcado como Isento."
      : "Dados localizados. Não foi possível verificar a inscrição estadual — preencha ou marque Isento.");
  };

  // Busca automática: assim que o CNPJ tem 14 dígitos, consulta sozinho (com debounce),
  // sem precisar clicar no botão. O ref evita repetir a busca do mesmo CNPJ.
  const autoRef = useRef("");
  useEffect(() => {
    const digits = (f.cnpj || "").replace(/\D/g, "");
    if (digits.length === 14 && autoRef.current !== digits && !loading) {
      autoRef.current = digits;
      const t = setTimeout(() => { localizar(); }, 500);
      return () => clearTimeout(t);
    }
    if (digits.length < 14) autoRef.current = "";
  }, [f.cnpj]);

  const avancar = () => {
    if (!cnpjOk) { setErro("Informe um CNPJ válido para continuar."); return; }
    if (!emailValido(f.emailSolicitante)) { setErro("Informe o seu e-mail (solicitante) para contato e acompanhamento."); return; }
    if (!consultado) { setErro("Aguarde a consulta do CNPJ terminar."); if (!loading) localizar(); return; }
    // A IE define de qual empresa gocase (BB ou Go) são os documentos enviados.
    if (!f.inscricaoEstadual.trim()) { setErro("Informe a Inscrição Estadual ou marque \"Empresa isenta de IE\" para continuar."); return; }
    setErro(""); setStep(2);
  };

  const finalizar = async () => {
    if (enviando) return;
    setEnviando(true);
    const { cnpj, emailSolicitante, ...dados } = f;
    const res = await db.submitCadastro({
      cnpj, emailSolicitante: emailSolicitante.trim(),
      dados: { ...dados, fonte },
      mensagem: mensagem.trim(),
      anexos: meusDocs.map(({ preview, ...a }) => a),
      docsSolicitados: selecionados.map(d => d.id),
      listaDocumentos: lista.trim(),
      docsNaoEncontrados: lista.trim() ? casamento.naoEncontrados : [],
    });
    setEnviando(false);
    if (!res.ok) {
      toast(res.reason === "invalid_cnpj" ? "CNPJ inválido. Confira o número." : res.reason === "invalid_email" ? "E-mail do solicitante inválido. Confira no passo 1." : "Não foi possível enviar agora. Tente novamente em instantes.");
      return;
    }
    setProtocolo({ id: res.id, abertura: res.abertura, prazo: res.prazo, cnpj, email: emailSolicitante.trim(), entregues: res.entregues || [], pendentes: selecionados.filter(d => !(res.entregues || []).some(e => e.id === d.id)).map(d => d.nome) });
  };

  const novaSolicitacao = () => {
    setF(vazio); setMeusDocs([]); setUploadKey(k => k + 1); setSolicitar({}); setLista(""); setMensagem("");
    setConsultado(false); setIeStatus(""); setFonte(""); setErro(""); setErroCnpj(""); setProtocolo(null); setStep(1);
    ieConsultadaRef.current = "";
    autoRef.current = "";
  };

  if (protocolo) return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: C.muted }}>Solicitante</div>
      <h1 className="text-2xl font-bold mb-5" style={{ color: C.text }}>Solicitação enviada!</h1>
      <Stepper step={4} labels={["Identificação", "Documentos", "Revisão"]} />
      <Card className="p-6 text-center" style={{ borderColor: C.green + "55" }}>
        <CheckCircle2 size={40} className="mx-auto mb-3" style={{ color: C.green }} />
        <div className="text-sm mb-1" style={{ color: C.muted }}>Seu protocolo</div>
        <div className="font-mono text-2xl font-bold mb-3" style={{ color: C.text }}>{protocolo.id}</div>
        <p className="text-sm max-w-md mx-auto" style={{ color: C.muted }}>
          A equipe de cadastro da gocase vai analisar sua solicitação até <b style={{ color: C.text }}>{protocolo.prazo}</b>.
          Guarde o protocolo: com ele, com o CNPJ ({protocolo.cnpj}) ou com o seu e-mail ({protocolo.email}) você acompanha o andamento.
        </p>
        <div className="flex gap-2 justify-center mt-5 flex-wrap">
          <Btn icon={Search} onClick={goStatus}>Acompanhar solicitação</Btn>
          <Btn variant="outline" icon={Plus} onClick={novaSolicitacao}>Nova solicitação</Btn>
        </div>
      </Card>
      <DocsLiberados entregues={protocolo.entregues} pendentes={protocolo.pendentes} />
    </div>
  );

  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: C.muted }}>Solicitante</div>
      <h1 className="text-2xl font-bold" style={{ color: C.text }}>Solicitação de Cadastro</h1>
      <p className="text-sm mb-5" style={{ color: C.muted }}>Informe o CNPJ da empresa para iniciar o processo de homologação junto à gocase. Não é preciso criar conta.</p>
      <Stepper step={step} labels={["Identificação", "Documentos", "Revisão"]} />

      {step === 1 && (
        <>
          <Card className="p-5 mb-4">
            <label className="text-xs font-semibold" style={{ color: C.muted }}>CNPJ <span style={{ color: C.danger }}>*</span></label>
            <div className="flex gap-2 mt-1">
              <input value={f.cnpj} onChange={e => setF(s => ({ ...s, cnpj: fmtCnpjInput(e.target.value) }))} inputMode="numeric" placeholder="00.000.000/0000-00" className="flex-1 min-w-0 rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }} />
              <button onClick={localizar} disabled={loading} className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shrink-0" style={{ background: C.coral, opacity: loading ? 0.7 : 1 }}>
                {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}<span className="hidden sm:inline">{loading ? "Localizando…" : "Localizar dados"}</span>
              </button>
            </div>
            {f.cnpj.replace(/\D/g, "").length === 14 && !cnpjOk && <div className="text-xs mt-2 font-semibold" style={{ color: C.danger }}>CNPJ inválido — confira os dígitos.</div>}
            {erroCnpj && <div className="text-xs mt-2 font-semibold" style={{ color: C.danger }}>{erroCnpj}</div>}
            {erro && <div className="text-xs mt-2 font-semibold" style={{ color: C.danger }}>{erro}</div>}
            <p className="text-xs mt-2" style={{ color: C.muted }}>A busca é automática ao digitar os 14 dígitos: os dados vêm da Receita Federal, inclusive a Inscrição Estadual (ou se a empresa é isenta). Você pode ajustar qualquer campo depois.</p>
            <div className="mt-4">
              <label className="text-xs font-semibold" style={{ color: C.muted }}>Seu e-mail (solicitante) <span style={{ color: C.danger }}>*</span></label>
              <input type="email" value={f.emailSolicitante} onChange={set("emailSolicitante")} placeholder="voce@empresa.com.br" autoComplete="email"
                className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: f.emailSolicitante && !emailValido(f.emailSolicitante) ? C.danger : C.line }} />
              <p className="text-xs mt-1" style={{ color: C.muted }}>É por ele que a equipe gocase fala com você — pode ser diferente do e-mail cadastrado no CNPJ. Também serve para acompanhar a solicitação.</p>
            </div>
          </Card>

          {consultado && (
            <Card className="p-5 mb-4">
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: C.cyan }}><FileCheck size={16} /> Dados cadastrais</div>
                {fonte && <span className="text-[11px]" style={{ color: C.muted }}>Fonte: {fonte}</span>}
              </div>
              <div className="rounded-xl border px-3 py-2.5 mb-4 flex items-center gap-2 flex-wrap text-sm" style={{ borderColor: C.line }}>
                <span className="font-semibold" style={{ color: C.text }}>Inscrição Estadual:</span>
                {isento
                  ? <Pill label="Isento" color={C.violet} />
                  : f.inscricaoEstadual.trim()
                    ? <Pill label={`Contribuinte · IE ${f.inscricaoEstadual}`} color={C.green} />
                    : <Pill label="Não verificada" color={C.yellow} />}
                <label className="ml-auto flex items-center gap-2 text-xs cursor-pointer" style={{ color: C.muted }}>
                  <input type="checkbox" checked={isento} className="w-4 h-4" style={{ accentColor: C.coral }}
                    onChange={e => setF(s => ({ ...s, inscricaoEstadual: e.target.checked ? "ISENTO" : ieConsultadaRef.current }))} />
                  Empresa isenta de IE
                </label>
              </div>
              {ieStatus === "desconhecido" && !f.inscricaoEstadual.trim() && (
                <p className="text-xs mb-3 -mt-2" style={{ color: C.muted }}>Não foi possível confirmar a IE na consulta. Informe o número ou marque "Empresa isenta de IE".</p>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Razão social" value={f.razaoSocial} onChange={set("razaoSocial")} />
                <Field label="Nome fantasia" value={f.nomeFantasia} onChange={set("nomeFantasia")} />
                <Field label="Inscrição estadual" value={f.inscricaoEstadual} onChange={set("inscricaoEstadual")} />
                <Field label="Situação cadastral" value={f.situacao} onChange={set("situacao")} />
                <Field label="Nome do contato" value={f.nomeContato} onChange={set("nomeContato")} />
                <Field label="Telefone" value={f.telefone} onChange={set("telefone")} />
                <Field label="E-mail da empresa (cadastro na Receita)" value={f.email} onChange={set("email")} full />
                <Field label="CEP" value={f.cep} onChange={set("cep")} />
                <Field label="Logradouro" value={f.logradouro} onChange={set("logradouro")} />
                <Field label="Bairro" value={f.bairro} onChange={set("bairro")} />
                <Field label="Município" value={f.municipio} onChange={set("municipio")} />
                <Field label="Estado (UF)" value={f.estado} onChange={set("estado")} />
                <Field label="Complemento" value={f.complemento} onChange={set("complemento")} full />
              </div>
            </Card>
          )}

          <div className="flex justify-end">
            <Btn onClick={avancar}>Próximo: Documentos</Btn>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <Card className="p-5 mb-4">
            <div className="flex items-center gap-2 mb-1">
              <span className="rounded-lg p-2" style={{ background: C.coralSoft, color: C.coral }}><Package size={16} /></span>
              <h2 className="font-bold" style={{ color: C.text }}>Documentos (opcional)</h2>
            </div>
            <p className="text-sm mb-4" style={{ color: C.muted }}>Envie os documentos da sua empresa e indique o que precisa receber da gocase.</p>

            <div className="text-xs font-semibold mb-2 flex items-center gap-1" style={{ color: C.text }}><Send size={13} /> Enviar meus documentos</div>
            <FileUpload key={uploadKey} initial={meusDocs} onFiles={setMeusDocs} upload={(file) => db.uploadPublicFile(file)} accept={PUBLIC_FILE_ACCEPT}
              hint="Clique ou arraste para adicionar — qualquer documento (Word, Excel, PDF, imagens, planilhas, ZIP…), até 10 MB cada" />

            <div className="text-xs font-semibold mt-5 mb-2 flex items-center gap-1" style={{ color: C.text }}><Download size={13} /> Solicitar da gocase</div>
            {docsDisponiveis.length === 0 ? (
              <p className="text-sm rounded-xl border px-3 py-3" style={{ borderColor: C.line, color: C.muted }}>Nenhum documento disponível no momento.</p>
            ) : (
              <>
                {regra.empresa && (
                  <div className="rounded-xl border px-3 py-2.5 mb-3 text-xs flex items-start gap-2" style={{ borderColor: C.cyan + "55", background: C.cyan + "10", color: C.text }}>
                    <Building2 size={14} className="mt-0.5 shrink-0" style={{ color: C.cyan }} />
                    <span>
                      Você vai receber os documentos da <b>{EMPRESA_NOME[regra.empresa]}</b> ({regra.motivo}).
                      {regra.empresa === "bb" && <> Se for <b>venda de Gift</b>, informe na mensagem abaixo.</>}
                    </span>
                  </div>
                )}
                <label className="text-xs font-semibold" style={{ color: C.muted }}>Tem uma lista pronta? Cole aqui e marcamos os documentos para você</label>
                <textarea value={lista} onChange={e => setLista(e.target.value)} rows={3} maxLength={4000}
                  placeholder={"Ex.:\nCartão CNPJ\nContrato Social\nCND Federal, CND Estadual e CND Municipal"}
                  className="mt-1 w-full rounded-xl border px-3 py-2.5 text-sm resize-y bg-white" style={{ borderColor: C.line }} />
                {lista.trim() && (
                  <div className="mt-1.5 mb-3 text-xs space-y-1">
                    <div className="flex items-center gap-1 font-semibold" style={{ color: docsDaLista.size ? C.green : C.muted }}>
                      <CheckCircle2 size={13} /> {docsDaLista.size ? `${docsDaLista.size} documento(s) marcado(s) a partir da lista — confira abaixo.` : "Nenhum documento do acervo reconhecido na lista."}
                    </div>
                    {casamento.naoEncontrados.length > 0 && (
                      <div style={{ color: C.muted }}>
                        Não encontrados no acervo (a equipe vai verificar): <b style={{ color: C.text }}>{casamento.naoEncontrados.join(" · ")}</b>
                      </div>
                    )}
                  </div>
                )}
                <div className="space-y-2 mt-2">
                  {docsDisponiveis.map(d => {
                    const on = marcado(d.id);
                    const fora = foraDaRegra(d, docsDisponiveis, regra.empresa);
                    if (fora) return (
                      <div key={d.id} className="w-full flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 text-left opacity-60" style={{ borderColor: C.line }}
                        title={`Não se aplica: você recebe os documentos da ${EMPRESA_NOME[regra.empresa]}.`}>
                        <span className="w-5 h-5 rounded-md shrink-0" style={{ border: `1.5px solid ${C.line}` }} />
                        <span className="flex-1 min-w-0">
                          <span className="text-sm block line-through" style={{ color: C.muted }}>{d.nome}</span>
                          <span className="text-[11px] block" style={{ color: C.muted }}>Não se aplica ao seu cadastro ({EMPRESA_NOME[regra.empresa]})</span>
                        </span>
                      </div>
                    );
                    return (
                      <button key={d.id} onClick={() => toggleDoc(d.id)} className="w-full flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition"
                        style={{ borderColor: on ? C.coral : C.line, background: on ? C.coralSoft : C.surface }}>
                        <span className="w-5 h-5 rounded-md flex items-center justify-center shrink-0" style={{ background: on ? C.coral : C.surface, border: `1.5px solid ${on ? C.coral : C.line}` }}>
                          {on && <Check size={13} color="#fff" />}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="text-sm font-medium block" style={{ color: C.text }}>{d.nome}</span>
                          {d.descricao && <span className="text-xs block" style={{ color: C.muted }}>{d.descricao}</span>}
                        </span>
                        {d.envioAutomatico && <span className="shrink-0"><Pill label="Envio imediato" color={C.green} /></span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <p className="text-xs mt-2" style={{ color: C.muted }}>Documentos com <b style={{ color: C.text }}>envio imediato</b> ficam disponíveis para download assim que você enviar a solicitação. Os demais a equipe gocase envia pelo e-mail informado, depois da análise inicial.</p>

            {/* Caixa de mensagem */}
            <div className="mt-5 border-t pt-4" style={{ borderColor: C.line }}>
              <div className="text-xs font-semibold mb-2 flex items-center gap-1" style={{ color: C.text }}>
                <MessageSquare size={13} /> Mensagem para a equipe gocase (opcional)
              </div>
              <p className="text-xs mb-2" style={{ color: C.muted }}>
                Descreva sua solicitação, informe detalhes adicionais, contexto da parceria ou qualquer dúvida para a equipe de cadastro da gocase. <b style={{ color: C.text }}>Se for venda de Gift, informe aqui</b> — isso define os documentos que você recebe.
              </p>
              <textarea
                value={mensagem}
                onChange={e => setMensagem(e.target.value)}
                placeholder="Ex.: Somos uma rede de lojas e queremos cadastrar a gocase como fornecedora para começar a comprar os produtos..."
                rows={4}
                maxLength={4000}
                className="w-full rounded-xl border px-3 py-2.5 text-sm resize-none bg-white"
                style={{ borderColor: C.line }}
              />
            </div>
          </Card>
          <div className="flex justify-between">
            <Btn variant="outline" color={C.muted} icon={ArrowLeft} onClick={() => setStep(1)}>Voltar</Btn>
            <Btn onClick={() => setStep(3)}>Próximo: Revisão</Btn>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <Card className="p-5 mb-4">
            <div className="flex items-center gap-2 mb-3 text-sm font-semibold" style={{ color: C.green }}><CheckCircle2 size={16} /> Revisão final</div>
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              {[["Empresa", f.nomeFantasia || f.razaoSocial || "—"], ["CNPJ", f.cnpj || "—"], ["E-mail do solicitante", f.emailSolicitante || "—"], ["Inscrição estadual", isento ? "Isento" : (f.inscricaoEstadual || "Não informada")], ["Município/UF", `${f.municipio || "—"}/${f.estado || "—"}`], ["Contato", f.nomeContato || "—"], ["E-mail", f.email || "—"]].map(([k, v]) => (
                <div key={k}><div className="text-xs" style={{ color: C.muted }}>{k}</div><div className="font-medium" style={{ color: C.text }}>{v}</div></div>
              ))}
            </div>
            <div className="mt-4 text-sm">
              <div className="text-xs" style={{ color: C.muted }}>Meus documentos enviados</div>
              <div className="font-medium" style={{ color: C.text }}>{meusDocs.length ? `${meusDocs.length} arquivo(s)` : "Nenhum"}</div>
            </div>
            <div className="mt-3 text-sm">
              <div className="text-xs" style={{ color: C.muted }}>Mensagem para a equipe</div>
              <div className="font-medium whitespace-pre-wrap" style={{ color: C.text }}>{mensagem.trim() || <span style={{ color: C.muted, fontStyle: "italic" }}>Nenhuma mensagem</span>}</div>
            </div>
            <div className="mt-3 text-sm">
              <div className="text-xs" style={{ color: C.muted }}>Documentos solicitados da gocase</div>
              <div className="font-medium" style={{ color: C.text }}>{selecionados.map(d => d.nome).join(", ") || "Nenhum"}</div>
            </div>
          </Card>
          <div className="flex justify-between">
            <Btn variant="outline" color={C.muted} icon={ArrowLeft} onClick={() => setStep(2)}>Voltar</Btn>
            <Btn icon={enviando ? Loader2 : Send} color={C.green} onClick={finalizar}>{enviando ? "Enviando…" : "Concluir e enviar"}</Btn>
          </div>
        </>
      )}
    </div>
  );
}

/* Minha conta (equipe interna): troca da própria senha. */
function MinhaConta({ toast, user }) {
  const initials = (user?.name || "?").split(" ").filter(Boolean).slice(0, 2).map(s => s[0]).join("").toUpperCase();
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const setP = (k) => (e) => setPw(s => ({ ...s, [k]: e.target.value }));
  const salvar = async () => {
    if (pw.next.length < 8) { setErr("A nova senha deve ter ao menos 8 caracteres."); return; }
    if (pw.next !== pw.confirm) { setErr("As senhas não conferem."); return; }
    setErr(""); setSaving(true);
    const res = await db.changePassword(user?.email, pw.current, pw.next);
    setSaving(false);
    if (!res.ok) { setErr(res.reason === "invalid_current" ? "Senha atual incorreta." : res.reason === "weak_password" ? "Escolha uma senha mais forte." : "Não foi possível alterar a senha."); return; }
    setPw({ current: "", next: "", confirm: "" });
    toast("Senha alterada.");
  };
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold mb-4" style={{ color: C.text }}>Minha conta</h1>
      <Card className="p-5 mb-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold" style={{ background: C.coralSoft, color: C.coral }}>{initials}</div>
          <div>
            <div className="font-bold text-lg" style={{ color: C.text }}>{user?.name}</div>
            <div className="text-sm" style={{ color: C.muted }}>{user?.email} · {ROLE_LABEL[user?.role] || user?.role}</div>
          </div>
        </div>
      </Card>
      <Card className="p-5">
        <h2 className="font-bold mb-3" style={{ color: C.text }}>Alterar senha</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Senha atual" value={pw.current} onChange={setP("current")} type="password" full />
          <Field label="Nova senha (mín. 8 caracteres)" value={pw.next} onChange={setP("next")} type="password" />
          <Field label="Confirmar nova senha" value={pw.confirm} onChange={setP("confirm")} type="password" />
        </div>
        {err && <div className="text-xs mt-3 font-semibold" style={{ color: C.danger }}>{err}</div>}
        <div className="mt-4"><Btn icon={saving ? Loader2 : Save} onClick={salvar}>{saving ? "Salvando…" : "Salvar nova senha"}</Btn></div>
      </Card>
    </div>
  );
}

/* ===================== Internal screens ===================== */
const PERIODOS = [
  { label: "Últimos 7 dias",  dias: 7 },
  { label: "Últimos 30 dias", dias: 30 },
  { label: "Últimos 3 meses", dias: 90 },
  { label: "Últimos 6 meses", dias: 180 },
  { label: "Último ano",      dias: 365 },
  { label: "Todo período",    dias: null },
];
function calcMetrics(reqs) {
  const total = reqs.length;
  const abertos    = reqs.filter(r => !["CONCLUIDA","NEGADA"].includes(r.status)).length;
  const finalizados= reqs.filter(r =>  ["CONCLUIDA","NEGADA"].includes(r.status)).length;
  const recadastros= reqs.filter(r => (r.movimentos || []).some(m => m.status === "RECADASTRO") || r.status === "RECADASTRO").length;
  const dentroPrazo= reqs.filter(r => ["DENTRO", "PROXIMO"].includes(slaDe(r))).length;
  const foraPrazo  = reqs.filter(r => slaDe(r) === "VENCIDO").length;
  const taxaSLA    = total > 0 ? Math.round((dentroPrazo / total) * 100) : 0;
  const temposAtend= reqs.filter(r => r.finalizadoTs && r.aberturaTs).map(r => r.finalizadoTs - r.aberturaTs);
  const tMedioAtend= temposAtend.length > 0 ? temposAtend.reduce((a,b)=>a+b,0)/temposAtend.length : null;
  const temposResp = reqs.filter(r => r.atribTs && r.aberturaTs).map(r => r.atribTs - r.aberturaTs);
  const tMedioResp = temposResp.length > 0 ? temposResp.reduce((a,b)=>a+b,0)/temposResp.length : null;
  const byMes = {};
  reqs.forEach(r => {
    const p = (r.abertura||"").split("/");
    if (p.length===3) { const k=`${p[1]}/${p[2].slice(-2)}`; byMes[k]=(byMes[k]||0)+1; }
  });
  const mesDados = Object.entries(byMes).sort().slice(-6).map(([m,v])=>({m,v}));
  const apMes = {};
  reqs.forEach(r => {
    const p=(r.abertura||"").split("/");
    if (p.length===3){const k=`${p[1]}/${p[2].slice(-2)}`;if(!apMes[k])apMes[k]={m:k,ap:0,ng:0};if(r.status==="CONCLUIDA")apMes[k].ap++;if(r.status==="RECADASTRO"||(r.movimentos||[]).some(x=>x.status==="RECADASTRO"))apMes[k].ng++;}
  });
  const apMesDados = Object.values(apMes).sort((a,b)=>a.m.localeCompare(b.m)).slice(-4);
  const byResp = {};
  reqs.forEach(r=>{const k=!r.resp||r.resp==="—"?"Não atribuído":r.resp==="IA"?"IA":r.resp;byResp[k]=(byResp[k]||0)+1;});
  return { total, abertos, finalizados, recadastros, dentroPrazo, foraPrazo, taxaSLA, tMedioAtend, tMedioResp, mesDados, apMesDados, byResp };
}

function IntDash({ nav, requests }) {
  const RC = useRecharts(); // recharts carregado sob demanda — ver useRecharts()
  const [tab,    setTab]    = useState("oper");
  const [period, setPeriod] = useState(180);
  const [showPeriodDrop, setShowPeriodDrop] = useState(false);

  const reqTipo = "Cadastro";
  const destino = "lista-cad";
  const now = Date.now();

  const base = useMemo(() => requests.filter(r => {
    if (r.tipo !== reqTipo) return false;
    if (!period) return true;
    const ts = r.aberturaTs || parseBR(r.abertura);
    return ts && (now - ts) <= period * 86400000;
  }), [requests, reqTipo, period]);

  const count    = (s) => base.filter(r => r.status === s).length;
  const slaOk    = base.filter(r => ["DENTRO", "PROXIMO"].includes(slaDe(r))).length;
  const cumprSla = base.length > 0 ? Math.round((slaOk/base.length)*100) : 0;
  const foraSla  = base.filter(r => slaSelo(r) === SLA.VENCIDO).length; // concluídos ficam só no histórico

  const m = calcMetrics(base);

  const dist = [
    { name: "Nova",       v: count("NOVA"),       fill: C.cyan   },
    { name: "Em análise", v: count("EM_ANALISE"), fill: C.violet },
    { name: "Aguardando", v: count("AGUARDANDO"), fill: C.yellow },
    { name: "Setores",    v: count("JURIDICO") + count("FISCAL") + count("FINANCEIRO"), fill: "#7B5EA7" },
    { name: "Recadastro", v: count("RECADASTRO"), fill: "#F08C2E" },
    { name: "Concluída",  v: count("CONCLUIDA"),  fill: "#8A8A99"},
  ];

  const semanas = useMemo(() => {
    const weeks = {};
    base.forEach(r => {
      const ts = r.aberturaTs || parseBR(r.abertura);
      if (!ts) return;
      const d = new Date(ts);
      const day = d.getDay()===0 ? 6 : d.getDay()-1;
      const monday = new Date(ts - day*86400000);
      const key = `${String(monday.getDate()).padStart(2,"0")}/${String(monday.getMonth()+1).padStart(2,"0")}`;
      weeks[key] = (weeks[key]||0) + 1;
    });
    return Object.entries(weeks).sort().slice(-6).map(([sem,v])=>({sem,v}));
  }, [base]);

  const periodoLabel = PERIODOS.find(p => p.dias===period)?.label || "Todo período";

  const slaDonut = [
    { name: "Dentro do SLA", value: m.dentroPrazo,                                    fill: C.green  },
    { name: "Próximo",        value: base.filter(r => slaDe(r) === "PROXIMO").length,          fill: C.yellow },
    { name: "Fora",           value: m.foraPrazo,                                       fill: C.coral  },
  ].filter(d => d.value > 0);
  const slaTotal = slaDonut.reduce((a,b)=>a+b.value,0)||1;

  const respEntries = Object.entries(m.byResp).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const maxResp = Math.max(...respEntries.map(e=>e[1]),1);

  if (!RC) {
    return (
      <div className="flex items-center justify-center h-64 gap-2">
        <Loader2 className="animate-spin" size={20} style={{ color: C.coral }} />
        <span className="text-sm" style={{ color: C.muted }}>Carregando indicadores…</span>
      </div>
    );
  }
  const { ResponsiveContainer, BarChart, CartesianGrid, XAxis, YAxis, Tooltip, Bar, Cell, LineChart, Line, PieChart, Pie } = RC;

  return (
    <div>
      {/* ── Cabeçalho: título + todos os controles em linha ── */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: C.text }}>Dashboard</h1>
          <p className="text-sm" style={{ color: C.muted }}>Indicadores das solicitações de cadastro em tempo real.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Período */}
          <div className="relative">
            <button onClick={()=>setShowPeriodDrop(v=>!v)}
              className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-semibold"
              style={{ borderColor:C.line, background:C.surface, color:C.text }}>
              {periodoLabel} <ChevronDown size={14} style={{color:C.muted}}/>
            </button>
            {showPeriodDrop && (
              <div className="absolute right-0 mt-1 w-44 rounded-xl bg-white border shadow-lg z-20 py-1 text-sm" style={{borderColor:C.line}}>
                {PERIODOS.map(p=>(
                  <button key={String(p.dias)} onClick={()=>{setPeriod(p.dias);setShowPeriodDrop(false);}}
                    className="w-full text-left px-4 py-2 hover:bg-gray-50"
                    style={{color: period===p.dias ? C.coral : C.text, fontWeight: period===p.dias ? 700 : 400}}>
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Operacional / Gerencial */}
          <div className="flex gap-1 rounded-xl p-1 border" style={{ borderColor:C.line, background:C.surface }}>
            {[["oper","Operacional"],["admin","Gerencial"]].map(([id,l])=>(
              <button key={id} onClick={()=>setTab(id)} className="rounded-lg px-3 py-1.5 text-sm font-semibold transition"
                style={tab===id ? {background:C.coral,color:"white"} : {color:C.muted}}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {/* ── ABA OPERACIONAL ── */}
      {tab==="oper" && (
        <>
          <div className="grid sm:grid-cols-4 gap-4 mb-4">
            <StatCard icon={FileText}      label="Total no período"  value={base.length}  color={C.coral}   onClick={()=>nav(destino)}/>
            <StatCard icon={Clock}         label="Em aberto"         value={base.filter(r=>!["CONCLUIDA","NEGADA"].includes(r.status)).length} color={C.violet} onClick={()=>nav(destino)}/>
            <StatCard icon={CheckCircle2}  label="Finalizados"       value={base.filter(r=>["CONCLUIDA","NEGADA"].includes(r.status)).length}  color={C.green}  onClick={()=>nav(destino)}/>
            <StatCard icon={AlertTriangle} label="Fora do SLA"       value={foraSla}      color={C.danger}   onClick={()=>nav(destino)}/>
          </div>
          <div className="grid sm:grid-cols-4 gap-4 mb-6">
            <StatCard icon={Plus}          label="Novas"             value={count("NOVA")}        color={C.cyan}   onClick={()=>nav(destino)}/>
            <StatCard icon={AlertTriangle} label="Aguardando devolutiva" value={count("AGUARDANDO")}  color={C.yellow} onClick={()=>nav(destino)}/>
            <StatCard icon={RefreshCw}     label="Recadastro"        value={count("RECADASTRO")}  color="#F08C2E" onClick={()=>nav(destino)}/>
            <StatCard icon={ShieldCheck}   label="Cumprim. SLA"      value={`${cumprSla}%`}       color={C.cyan}  />
          </div>
          <div className="grid lg:grid-cols-2 gap-5">
            <Card className="p-5">
              <h2 className="font-bold mb-4" style={{color:C.text}}>Distribuição por status</h2>
              {base.length===0
                ? <div className="h-60 flex items-center justify-center text-sm" style={{color:C.muted}}>Sem dados no período.</div>
                : <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={dist} barCategoryGap="30%">
                      <CartesianGrid strokeDasharray="3 3" stroke={C.line} vertical={false}/>
                      <XAxis dataKey="name" tick={{fontSize:11,fill:C.muted}} axisLine={false} tickLine={false} interval={0}/>
                      <YAxis allowDecimals={false} tick={{fontSize:12,fill:C.muted}} axisLine={false} tickLine={false}/><Tooltip/>
                      <Bar dataKey="v" radius={[6,6,0,0]}>{dist.map((d,i)=><Cell key={i} fill={d.fill}/>)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
              }
            </Card>
            <Card className="p-5">
              <h2 className="font-bold mb-4" style={{color:C.text}}>Tendência semanal</h2>
              {semanas.length===0
                ? <div className="h-60 flex items-center justify-center text-sm" style={{color:C.muted}}>Sem dados no período.</div>
                : <ResponsiveContainer width="100%" height={240}>
                    <LineChart data={semanas}>
                      <CartesianGrid strokeDasharray="3 3" stroke={C.line} vertical={false}/>
                      <XAxis dataKey="sem" tick={{fontSize:11,fill:C.muted}} axisLine={false} tickLine={false}/>
                      <YAxis allowDecimals={false} tick={{fontSize:12,fill:C.muted}} axisLine={false} tickLine={false}/><Tooltip/>
                      <Line dataKey="v" stroke={C.coral} strokeWidth={3} dot={{fill:C.coral,r:4}} name="Solicitações"/>
                    </LineChart>
                  </ResponsiveContainer>
              }
            </Card>
          </div>
        </>
      )}

      {/* ── ABA GERENCIAL ── */}
      {tab==="admin" && (
        <>
          {/* Linha 1: cards horizontais compactos de tempo médio */}
          <div className="grid sm:grid-cols-4 gap-4 mb-4">
            {[
              {icon:Clock,      color:C.coral,  label:"Tempo médio de atendimento", val: m.tMedioAtend ? fmtDuration(m.tMedioAtend) : "—"},
              {icon:MessageSquare,color:C.violet,label:"Tempo médio 1ª resposta",    val: m.tMedioResp  ? fmtDuration(m.tMedioResp)  : "—"},
              {icon:TrendingUp, color:C.cyan,   label:"Tempo médio de resolução",   val: m.tMedioAtend ? fmtDuration(m.tMedioAtend) : "—"},
              {icon:ShieldCheck,color:C.green,  label:"Cumprimento de SLA",         val: `${m.taxaSLA} %`},
            ].map(({icon:Icon,color,label,val})=>(
              <Card key={label} className="p-4">
                <div className="flex items-center gap-2 mb-2"><Icon size={15} style={{color}}/><span className="text-xs font-semibold" style={{color:C.muted}}>{label}</span></div>
                <div className="text-2xl font-bold" style={{color:C.text}}>{val}</div>
              </Card>
            ))}
          </div>
          {/* Linha 2: 4 contadores clicáveis */}
          <div className="grid sm:grid-cols-4 gap-4 mb-5">
            <StatCard icon={FileText}      label="Total no período"     value={base.length}   color={C.coral}  onClick={()=>nav(destino)}/>
            <StatCard icon={Clock}         label="Chamados abertos"     value={m.abertos}     color={C.yellow} onClick={()=>nav(destino)}/>
            <StatCard icon={CheckCircle2}  label="Chamados finalizados" value={m.finalizados} color={C.green}  onClick={()=>nav(destino)}/>
            <StatCard icon={AlertTriangle} label="Fora do SLA"          value={m.foraPrazo}   color={C.danger}  onClick={()=>nav(destino)}/>
          </div>
          {/* Grid 2×2 */}
          <div className="grid lg:grid-cols-2 gap-5">
            {/* Volume por responsável — barras horizontais */}
            <Card className="p-5">
              <h2 className="font-bold mb-4" style={{color:C.text}}>Volume por responsável</h2>
              {respEntries.length===0
                ? <div className="py-8 text-center text-sm" style={{color:C.muted}}>Sem dados.</div>
                : <div className="space-y-3">
                    {respEntries.map(([resp,cnt])=>{
                      const pct=Math.round((cnt/maxResp)*100);
                      return (
                        <div key={resp}>
                          <div className="flex justify-between text-xs mb-1">
                            <span style={{color:C.text}}>{resp}</span>
                            <span style={{color:C.muted}}>{cnt} ({pct}%)</span>
                          </div>
                          <div className="rounded-full h-2.5 overflow-hidden" style={{background:C.line}}>
                            <div className="h-full rounded-full" style={{width:`${pct}%`,background:C.coral}}/>
                          </div>
                        </div>
                      );
                    })}
                  </div>
              }
            </Card>
            {/* Donut SLA */}
            <Card className="p-5 flex flex-col">
              <h2 className="font-bold mb-2" style={{color:C.text}}>Cumprimento de SLA</h2>
              {slaDonut.length===0
                ? <div className="flex-1 flex items-center justify-center text-sm" style={{color:C.muted}}>Sem dados.</div>
                : <>
                    <ResponsiveContainer width="100%" height={200}>
                      <PieChart>
                        <Pie data={slaDonut} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={62} outerRadius={88} paddingAngle={3} startAngle={90} endAngle={-270}>
                          {slaDonut.map((d,i)=><Cell key={i} fill={d.fill}/>)}
                        </Pie>
                        <Tooltip formatter={(v)=>[`${v} (${Math.round(v/slaTotal*100)}%)`,""]}/>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="flex justify-center gap-5 mt-2">
                      {[{label:"Dentro do SLA",color:C.green},{label:"Próximo",color:C.yellow},{label:"Fora",color:C.coral}].map(({label,color})=>(
                        <div key={label} className="flex items-center gap-1.5 text-xs" style={{color:C.muted}}>
                          <span className="w-2.5 h-2.5 rounded-full" style={{background:color}}/>{label}
                        </div>
                      ))}
                    </div>
                  </>
              }
            </Card>
            {/* Concluídas x recadastros por mês de abertura */}
            <Card className="p-5">
              <h2 className="font-bold mb-4" style={{color:C.text}}>Concluídas x recadastros</h2>
              {m.apMesDados.length>0
                ? <ResponsiveContainer width="100%" height={220}>
                    <LineChart data={m.apMesDados}>
                      <CartesianGrid strokeDasharray="3 3" stroke={C.line} vertical={false}/>
                      <XAxis dataKey="m" tick={{fontSize:12,fill:C.muted}} axisLine={false} tickLine={false}/>
                      <YAxis tick={{fontSize:12,fill:C.muted}} axisLine={false} tickLine={false}/><Tooltip/>
                      <Line dataKey="ap" stroke={C.green} strokeWidth={3} dot={{fill:C.green,r:4}}  name="Concluídas"/>
                      <Line dataKey="ng" stroke="#F08C2E" strokeWidth={3} dot={{fill:"#F08C2E",r:4}} name="Recadastros"/>
                    </LineChart>
                  </ResponsiveContainer>
                : <div className="py-8 text-center text-sm" style={{color:C.muted}}>Dados insuficientes.</div>
              }
            </Card>
            {/* Tendência semanal */}
            <Card className="p-5">
              <h2 className="font-bold mb-4" style={{color:C.text}}>Tendência semanal</h2>
              {semanas.length===0
                ? <div className="py-8 text-center text-sm" style={{color:C.muted}}>Sem dados.</div>
                : <ResponsiveContainer width="100%" height={220}>
                    <LineChart data={semanas}>
                      <CartesianGrid strokeDasharray="3 3" stroke={C.line} vertical={false}/>
                      <XAxis dataKey="sem" tick={{fontSize:11,fill:C.muted}} axisLine={false} tickLine={false}/>
                      <YAxis allowDecimals={false} tick={{fontSize:12,fill:C.muted}} axisLine={false} tickLine={false}/><Tooltip/>
                      <Line dataKey="v" stroke={C.coral} strokeWidth={3} dot={{fill:C.coral,r:4}} name="Solicitações"/>
                    </LineChart>
                  </ResponsiveContainer>
              }
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function DataTable({ rows, cols, render, onRow }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left" style={{ color: C.muted }}>
        {cols.map(h => <th key={h} className="px-4 py-3 text-xs font-semibold border-b" style={{ borderColor: C.line }}>{h}</th>)}
      </tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.id} onClick={() => onRow(r)} className="border-b hover:bg-gray-50 cursor-pointer" style={{ borderColor: C.line }}>{render(r)}</tr>
      ))}</tbody>
    </table>
  );
}

/* Paginação simples ("carregar mais") para listas grandes — usada em Clientes,
   Histórico, Acervo de documentos e Usuários. Reseta ao mudar `resetKey`. */
const PAGE_SIZE = 20;
function usePagedList(items, resetKey) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  useEffect(() => { setVisible(PAGE_SIZE); }, [resetKey]);
  return { paged: items.slice(0, visible), visible, more: () => setVisible(v => v + PAGE_SIZE) };
}
function LoadMore({ shown, total, onMore }) {
  if (shown >= total) return null;
  return (
    <div className="flex items-center justify-center py-3">
      <button onClick={onMore} className="text-sm font-semibold rounded-xl border px-4 py-2 transition hover:shadow-sm" style={{ borderColor: C.line, color: C.coral, background: C.surface }}>
        Carregar mais ({total - shown} restantes)
      </button>
    </div>
  );
}

/* Cartão de solicitação usado na visualização em cards (Kanban). Pode ser arrastado
   para outra coluna para mudar o status. */
function KanbanCard({ r, nav, arrastavel }) {
  return (
    <button onClick={() => nav("detalhe", r.id)}
      draggable={arrastavel}
      onDragStart={e => { e.dataTransfer.setData("text/plain", r.id); e.dataTransfer.effectAllowed = "move"; }}
      className="w-full text-left rounded-xl border bg-white p-3 mb-2.5 hover:shadow-md transition"
      style={{ borderColor: C.line, cursor: arrastavel ? "grab" : "pointer" }}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="font-mono text-xs font-bold" style={{ color: C.coral }}>{r.id}</span>
        {slaSelo(r) && <Pill {...slaSelo(r)} />}
      </div>
      <div className="text-sm font-semibold mb-1 truncate" style={{ color: C.text }}>{r.parceiro}</div>
      <div className="text-xs mb-2 line-clamp-2" style={{ color: C.muted }}>{r.problema}</div>
      <div className="flex items-center justify-between text-[11px]" style={{ color: C.muted }}>
        <span className="flex items-center gap-1"><Clock size={11} />{r.abertura}</span>
        <span className="font-medium truncate max-w-[45%]">{r.resp}</span>
      </div>
    </button>
  );
}

/* Visualização em cards: quadro com uma coluna por status (estilo kanban). Com
   `onMover`, os cards podem ser arrastados entre colunas. */
function KanbanBoard({ rows, nav, onMover }) {
  const cols = Object.entries(STATUS);
  const [alvo, setAlvo] = useState(null); // coluna sob o card arrastado
  // A COLUNA INTEIRA (título + lista + espaço vazio até o fim do quadro) recebe o card —
  // antes só a área dos cards recebia, e soltar abaixo do último card não fazia nada.
  const alvoProps = (key) => (onMover ? {
    onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (alvo !== key) setAlvo(key); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAlvo(a => (a === key ? null : a)); },
    onDrop: (e) => { e.preventDefault(); setAlvo(null); const id = e.dataTransfer.getData("text/plain"); if (id) onMover(id, key); },
  } : {});
  return (
    <div className="flex gap-4 overflow-x-auto pb-2" onDragEnd={() => setAlvo(null)}>
      {cols.map(([key, s]) => {
        const items = rows.filter(r => r.status === key);
        const destacado = alvo === key;
        return (
          <div key={key} className="shrink-0 w-72 flex flex-col rounded-2xl transition"
            style={{ height: "max(360px, calc(100vh - 290px))", outline: destacado ? `2px dashed ${s.color}` : "none", outlineOffset: 2 }}
            {...alvoProps(key)}>
            <div className="flex items-center gap-2 mb-3 px-1 shrink-0">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
              <span className="text-sm font-bold truncate" style={{ color: C.text }}>{s.label}</span>
              <span className="ml-auto text-xs font-bold rounded-full px-2 py-0.5 shrink-0" style={{ background: C.bg, color: C.muted }}>{items.length}</span>
            </div>
            <div className="flex-1 min-h-0 rounded-2xl p-2 overflow-y-auto transition" style={{ background: destacado ? s.color + "22" : C.bg }}>
              {items.length === 0
                ? <div className="text-xs text-center py-6" style={{ color: C.muted }}>{destacado ? "Solte aqui" : "Sem solicitações"}</div>
                : items.map(r => <KanbanCard key={r.id} r={r} nav={nav} arrastavel={!!onMover} />)}
              {items.length > 0 && destacado && <div className="text-xs text-center py-3 rounded-xl border border-dashed" style={{ color: s.color, borderColor: s.color }}>Solte aqui</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* Alternador compacto de visualização — só ícone (Cards | Lista) */
function ViewToggle({ viewMode, setViewMode }) {
  const opts = [
    { id: "board", label: "Visualização em cards", icon: LayoutGrid },
    { id: "list", label: "Visualização em lista", icon: List },
  ];
  return (
    <div className="flex gap-0.5 rounded-lg p-1 border shrink-0" style={{ borderColor: C.line, background: C.surface }}>
      {opts.map(o => {
        const active = viewMode === o.id;
        return (
          <button key={o.id} onClick={() => setViewMode(o.id)} title={o.label} aria-label={o.label} aria-pressed={active}
            className="w-8 h-8 rounded-md flex items-center justify-center transition"
            style={active ? { background: C.coralSoft, color: C.coral } : { color: C.muted }}>
            <o.icon size={16} />
          </button>
        );
      })}
    </div>
  );
}

function IntLista({ nav, requests, tipo, titulo, onMoverStatus }) {
  const [f, setF] = useState("Todos");
  const [viewMode, setViewMode] = useState("board"); // "board" (cards) | "list"
  const [busca, setBusca] = useState("");
  const base = requests.filter(r => r.tipo === tipo);
  const rows = (f === "Todos" ? base : base.filter(r => STATUS_HIST[r.status]?.label === f)).filter(r => casaBusca(r, busca));
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div><h1 className="text-2xl font-bold" style={{ color: C.text }}>{titulo}</h1>{onMoverStatus && viewMode === "board" && <p className="text-xs" style={{ color: C.muted }}>Arraste os cards entre as colunas para mudar o status.</p>}</div>
        <ViewToggle viewMode={viewMode} setViewMode={setViewMode} />
      </div>
      <Card className="p-3 mb-3">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }} />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Consultar por solicitante, nº do cadastro ou CNPJ…" aria-label="Consultar solicitações"
            className="w-full rounded-xl border py-2 pl-9 pr-9 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
          {busca && <button onClick={() => setBusca("")} title="Limpar busca" aria-label="Limpar busca" className="absolute right-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }}><X size={15} /></button>}
        </div>
        {busca.trim() && <div className="text-xs mt-2 px-1" style={{ color: C.muted }}>{rows.length === 0 ? `Nenhuma solicitação encontrada para "${busca.trim()}".` : `${rows.length} solicitaç${rows.length === 1 ? "ão encontrada" : "ões encontradas"}.`}</div>}
      </Card>
      <Card className="p-3 mb-4 flex items-center gap-2 flex-wrap">
        <Filter size={15} style={{ color: C.muted }} />
        {["Todos", ...Object.values(STATUS).map(s => s.label)].map(l => (
          <button key={l} onClick={() => setF(l)} className="rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={f === l ? { background: C.coral, color: "white" } : { background: C.bg, color: C.muted }}>{l}</button>
        ))}
      </Card>
      {viewMode === "board" ? (
        <KanbanBoard rows={rows} nav={nav} onMover={onMoverStatus} />
      ) : (
        <Card><DataTable rows={rows} cols={["Número", "Solicitante", "UF", "Status", "SLA", "Responsável", ""]} onRow={r => nav("detalhe", r.id)} render={r => (
          <>
            <td className="px-4 py-3 font-mono font-semibold" style={{ color: C.coral }}>{r.id}</td>
            <td className="px-4 py-3" style={{ color: C.text }}>{r.parceiro}</td>
            <td className="px-4 py-3" style={{ color: C.muted }}>{r.uf}</td>
            <td className="px-4 py-3"><Pill {...(STATUS_HIST[r.status] || STATUS.NOVA)} /></td>
            <td className="px-4 py-3">{slaSelo(r) ? <Pill {...slaSelo(r)} /> : <span style={{ color: C.muted }}>—</span>}</td>
            <td className="px-4 py-3" style={{ color: C.muted }}>{r.resp}</td>
            <td className="px-4 py-3"><ChevronRight size={16} style={{ color: C.muted }} /></td>
          </>
        )} /></Card>
      )}
    </div>
  );
}

function Clientes({ requests, users, nav }) {
  // Empresas a partir dos clientes cadastrados + parceiros presentes em solicitações
  const map = {};
  (users || []).filter(u => u.role === "CLIENTE").forEach(u => {
    map[u.name] = { nome: u.name, cnpj: u.cnpj || "—", contato: u.contato || "—", uf: "—" };
  });
  // Contato do cliente: nome do contato + e-mail do solicitante informados no formulário.
  const contatoDe = (r) => [r.dados?.nomeContato, r.emailSolicitante].filter(Boolean).join(" · ") || "—";
  (requests || []).forEach(r => {
    if (!map[r.parceiro]) map[r.parceiro] = { nome: r.parceiro, cnpj: r.cnpj || "—", contato: contatoDe(r), uf: r.uf || "—" };
    else {
      if (map[r.parceiro].cnpj === "—" && r.cnpj) map[r.parceiro].cnpj = r.cnpj;
      if (map[r.parceiro].uf === "—" && r.uf) map[r.parceiro].uf = r.uf;
      if (map[r.parceiro].contato === "—") map[r.parceiro].contato = contatoDe(r);
    }
  });
  const list = Object.values(map).map((c, i) => ({ ...c, id: i, count: requests.filter(r => r.parceiro === c.nome).length }));
  const [q, setQ] = useState("");
  const qn = q.trim().toLowerCase();
  const filtered = qn
    ? list.filter(c => [c.nome, c.cnpj, c.uf, c.contato].filter(Boolean).some(v => String(v).toLowerCase().includes(qn)))
    : list;
  const { paged, more } = usePagedList(filtered, qn);
  return (
    <div>
      <h1 className="text-2xl font-bold mb-1" style={{ color: C.text }}>Clientes</h1>
      <p className="text-sm mb-4" style={{ color: C.muted }}>Empresas que pediram o cadastro da BB Indústria ou da Go Comércio como fornecedora. Clique em uma para ver todas as solicitações dela.</p>
      {list.length > 0 && (
        <Card className="p-3 mb-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por cliente, CNPJ, UF ou contato…"
              className="w-full rounded-xl border py-2 pl-9 pr-3 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
          </div>
        </Card>
      )}
      <Card>
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm" style={{ color: C.muted }}>
            {list.length === 0 ? "Nenhuma empresa cadastrada ou com solicitações ainda." : `Nenhum resultado para "${q.trim()}".`}
          </div>
        ) : (
          <DataTable rows={paged} cols={["Cliente", "CNPJ", "UF", "Contato", "Solicitações", ""]} onRow={c => nav("cliente", c.nome)} render={c => (
            <>
              <td className="px-4 py-3 font-semibold" style={{ color: C.text }}>{c.nome}</td>
              <td className="px-4 py-3" style={{ color: C.muted }}>{c.cnpj}</td>
              <td className="px-4 py-3" style={{ color: C.muted }}>{c.uf}</td>
              <td className="px-4 py-3" style={{ color: C.text }}>{c.contato}</td>
              <td className="px-4 py-3"><Pill label={`${c.count} ${c.count === 1 ? "solicitação" : "solicitações"}`} color={C.coral} /></td>
              <td className="px-4 py-3"><ChevronRight size={16} style={{ color: C.muted }} /></td>
            </>
          )} />
        )}
        <LoadMore shown={paged.length} total={filtered.length} onMore={more} />
      </Card>
    </div>
  );
}

function ClienteDetalhe({ nome, requests, users, nav }) {
  const reqs = requests.filter(r => r.parceiro === nome);
  const u = (users || []).find(x => x.name === nome);
  const cnpj = u?.cnpj || reqs.find(r => r.cnpj)?.cnpj || "—";
  const c = (s) => reqs.filter(r => r.status === s).length;
  return (
    <div>
      <button onClick={() => nav("clientes")} className="flex items-center gap-1 text-sm mb-3" style={{ color: C.muted }}><ArrowLeft size={15} /> Voltar</button>
      <h1 className="text-2xl font-bold" style={{ color: C.text }}>{nome}</h1>
      <p className="text-sm mb-5" style={{ color: C.muted }}>CNPJ {cnpj} · {reqs.length} {reqs.length === 1 ? "solicitação" : "solicitações"} no total</p>

      <div className="grid sm:grid-cols-4 gap-4 mb-5">
        <StatCard icon={FileText} label="Total" value={reqs.length} color={C.coral} />
        <StatCard icon={Clock} label="Em análise" value={c("EM_ANALISE")} color={C.violet} />
        <StatCard icon={CheckCircle2} label="Concluídas" value={c("CONCLUIDA")} color={C.green} />
        <StatCard icon={RefreshCw} label="Recadastro" value={c("RECADASTRO")} color="#F08C2E" />
      </div>

      <Card>
        {reqs.length === 0 ? (
          <div className="p-8 text-center text-sm" style={{ color: C.muted }}>Esta empresa ainda não fez solicitações.</div>
        ) : (
          <DataTable rows={reqs} cols={["Número", "UF", "Status", "SLA", "Abertura", ""]} onRow={r => nav("detalhe", r.id)} render={r => (
            <>
              <td className="px-4 py-3 font-mono font-semibold" style={{ color: C.coral }}>{r.id}</td>
              <td className="px-4 py-3" style={{ color: C.muted }}>{r.uf}</td>
              <td className="px-4 py-3"><Pill {...(STATUS_HIST[r.status] || STATUS.NOVA)} /></td>
              <td className="px-4 py-3">{slaSelo(r) ? <Pill {...slaSelo(r)} /> : <span style={{ color: C.muted }}>—</span>}</td>
              <td className="px-4 py-3" style={{ color: C.muted }}>{r.abertura}</td>
              <td className="px-4 py-3"><ChevronRight size={16} style={{ color: C.muted }} /></td>
            </>
          )} />
        )}
      </Card>
    </div>
  );
}

const ROLE_LABEL = { ADMIN: "Administrador", GESTOR: "Gestor", COLABORADOR: "Colaborador", CLIENTE: "Cliente" };
const ROLE_COLOR = { ADMIN: "#2C63B8", GESTOR: "#6C5CE7", COLABORADOR: "#00B8D9", CLIENTE: "#1FBF75" };

function Usuarios({ toast, users, currentUser, onAddUser, onUpdateUser, onDeleteUser }) {
  const isAdmin = currentUser?.role === "ADMIN";
  const isGestor = currentUser?.role === "GESTOR";
  const canManage = isAdmin || isGestor; // usado só pra decidir se a coluna Ações aparece
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("Todos");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "COLABORADOR", password: "" });
  const [err, setErr] = useState("");
  const setF = (k) => (e) => setForm(s => ({ ...s, [k]: e.target.value }));

  const filtered = users.filter(u => {
    const matchRole = roleFilter === "Todos" || u.role === roleFilter;
    const q = query.trim().toLowerCase();
    const matchQ = !q || [u.name, u.email, u.cnpj].filter(Boolean).some(v => String(v).toLowerCase().includes(q));
    return matchRole && matchQ;
  });
  const { paged: pagedUsers, more: moreUsers } = usePagedList(filtered, `${query}|${roleFilter}`);

  const criar = async () => {
    if (!form.name || !form.email || !form.password) { setErr("Preencha nome, e-mail e senha."); return; }
    if (form.password.length < 8) { setErr("A senha deve ter ao menos 8 caracteres."); return; }
    if (users.some(u => u.email.toLowerCase() === form.email.trim().toLowerCase())) { setErr("Já existe uma conta com este e-mail."); return; }
    setErr("");
    const res = await onAddUser({ email: form.email.trim(), password: form.password, name: form.name, role: form.role, status: "Ativo" });
    if (res && !res.ok) { setErr(res.reason === "exists" ? "Já existe uma conta com este e-mail." : res.reason === "weak_password" ? "Escolha uma senha mais forte." : "Não foi possível criar a conta."); return; }
    toast(`Conta de ${ROLE_LABEL[form.role].toLowerCase()} criada para ${form.name}.`);
    setForm({ name: "", email: "", role: "COLABORADOR", password: "" });
    setShowForm(false);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold" style={{ color: C.text }}>Usuários</h1>
        {isAdmin && <Btn icon={Plus} onClick={() => { setShowForm(s => !s); setErr(""); }}>Novo colaborador</Btn>}
      </div>

      {/* Busca + filtro por perfil */}
      <Card className="p-3 mb-4">
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Pesquisar por nome, empresa, CNPJ ou e-mail…"
            className="w-full rounded-xl border py-2 pl-9 pr-3 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Filter size={15} style={{ color: C.muted }} />
          {["Todos", "ADMIN", "GESTOR", "COLABORADOR", "CLIENTE"].map(r => (
            <button key={r} onClick={() => setRoleFilter(r)} className="rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={roleFilter === r ? { background: C.coral, color: "white" } : { background: C.bg, color: C.muted }}>
              {r === "Todos" ? "Todos" : ROLE_LABEL[r]}
            </button>
          ))}
        </div>
      </Card>

      {/* Formulário de novo colaborador (admin) */}
      {isAdmin && showForm && (
        <Card className="p-5 mb-4">
          <h2 className="font-bold mb-3" style={{ color: C.text }}>Novo colaborador / conta interna</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Nome" value={form.name} onChange={setF("name")} />
            <Field label="E-mail" value={form.email} onChange={setF("email")} />
            <Field label="Perfil" value={form.role} onChange={setF("role")} options={["COLABORADOR", "GESTOR", "ADMIN"]} />
            <Field label="Senha inicial" value={form.password} onChange={setF("password")} type="password" />
          </div>
          {err && <div className="text-xs mt-3 font-semibold" style={{ color: C.coral }}>{err}</div>}
          <div className="flex gap-2 mt-4">
            <Btn icon={Check} onClick={criar}>Criar conta</Btn>
            <Btn variant="outline" color={C.muted} onClick={() => { setShowForm(false); setErr(""); }}>Cancelar</Btn>
          </div>
        </Card>
      )}

      <Card>
        <table className="w-full text-sm">
          <thead><tr className="text-left" style={{ color: C.muted }}>
            {["Nome", "E-mail", "CNPJ", "Perfil", "Status", canManage ? "Ações" : ""].map(h =>
              <th key={h} className="px-4 py-3 text-xs font-semibold border-b" style={{ borderColor: C.line }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {pagedUsers.map((u, i) => (
              <tr key={i} className="border-b" style={{ borderColor: C.line }}>
                <td className="px-4 py-3 font-semibold" style={{ color: C.text }}>{u.name}</td>
                <td className="px-4 py-3" style={{ color: C.muted }}>{u.email}</td>
                <td className="px-4 py-3" style={{ color: C.muted }}>{u.cnpj || "—"}</td>
                <td className="px-4 py-3">
                  {isGestor ? (
                    <select value={u.role} onChange={e => { onUpdateUser(u.email, { role: e.target.value }); toast(`Perfil de ${u.name} alterado para ${ROLE_LABEL[e.target.value]}.`); }}
                      className="rounded-lg border px-2 py-1 text-xs font-semibold bg-white" style={{ borderColor: C.line, color: ROLE_COLOR[u.role] }}>
                      {["ADMIN", "GESTOR", "COLABORADOR", "CLIENTE"].map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  ) : <Pill label={ROLE_LABEL[u.role] || u.role} color={ROLE_COLOR[u.role] || C.muted} />}
                </td>
                <td className="px-4 py-3"><Pill label={u.status} color={u.status === "Ativo" ? C.green : "#8A8A99"} /></td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {isAdmin && (
                      <button onClick={() => { const ns = u.status === "Ativo" ? "Inativo" : "Ativo"; onUpdateUser(u.email, { status: ns }); toast(`${u.name} agora está ${ns}.`); }}
                        className="text-xs font-semibold" style={{ color: u.status === "Ativo" ? C.coral : C.green }}>
                        {u.status === "Ativo" ? "Inativar" : "Ativar"}
                      </button>
                    )}
                    {canManage && u.email !== currentUser?.email && (
                      <button onClick={() => {
                        const nova = window.prompt(`Nova senha para ${u.name} (mínimo 8 caracteres):`);
                        if (nova == null) return;
                        if (nova.length < 8) { toast("A senha deve ter ao menos 8 caracteres."); return; }
                        onUpdateUser(u.email, { password: nova });
                        toast(`Senha de ${u.name} redefinida.`);
                      }} className="text-xs font-semibold" style={{ color: C.violet }}>
                        Redefinir senha
                      </button>
                    )}
                    {isGestor && (
                      <button onClick={() => {
                        if (u.email === currentUser?.email) { toast("Você não pode excluir a própria conta."); return; }
                        if (!window.confirm(`Excluir a conta de ${u.name} (${u.email})? Esta ação não pode ser desfeita.`)) return;
                        onDeleteUser(u.email);
                        toast(`Conta de ${u.name} excluída.`);
                      }} className="text-xs font-semibold" style={{ color: C.danger }}>
                        Excluir
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-sm" style={{ color: C.muted }}>Nenhum usuário encontrado.</td></tr>
            )}
          </tbody>
        </table>
        <LoadMore shown={pagedUsers.length} total={filtered.length} onMore={moreUsers} />
      </Card>
      {!isAdmin && !isGestor && <p className="text-xs mt-3" style={{ color: C.muted }}>Apenas administradores podem criar contas; apenas gestores podem alterar perfis ou excluir contas.</p>}
    </div>
  );
}

// Gera o HTML de um relatório (com identidade gocase) a partir dos dados do dashboard
function relatorioHTML(tipo, requests) {
  const fmt = new Date().toLocaleString("pt-BR");
  const coral = C.coral;
  const statusList = Object.entries(STATUS).map(([k, v]) => [k, v.label]);
  const cStatus = (s) => requests.filter(r => r.status === s).length;
  const cSla = (s) => requests.filter(r => slaDe(r) === s).length;
  const total = requests.length || 1;

  const bar = (val, max, color = coral) => {
    const pct = max ? Math.round((val / max) * 100) : 0;
    return `<div style="background:#eef0f4;border-radius:6px;height:12px;overflow:hidden"><div style="width:${pct}%;height:12px;background:${color};border-radius:6px"></div></div>`;
  };
  const tableRows = (rows) => rows.map(([label, val, max, color]) => `
    <tr>
      <td style="padding:7px 10px;border-bottom:1px solid #eee">${label}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;font-weight:600">${val}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;width:45%">${bar(typeof val === "string" ? parseFloat(val) : val, max, color)}</td>
    </tr>`).join("");

  let title = "", body = "";

  if (tipo === "periodo") {
    title = "Solicitações por período";
    const maxStatus = Math.max(...statusList.map(([k]) => cStatus(k)), 1);
    const mesDados = calcMetrics(requests).mesDados;
    const maxMes = Math.max(...mesDados.map(m => m.v), 1);
    body = `
      <p style="color:#6b7686">Total de solicitações registradas: <b style="color:#22222e">${requests.length}</b></p>
      <h3>Distribuição por status</h3>
      <table>${tableRows(statusList.map(([k, l]) => [l, cStatus(k), maxStatus, ROLE_COLOR.GESTOR]))}</table>
      <h3>Volume por mês</h3>
      <table>${tableRows(mesDados.map(m => [m.m, m.v, maxMes, coral]))}</table>`;
  } else if (tipo === "performance") {
    title = "Performance por colaborador";
    const byResp = {};
    requests.forEach(r => { const k = r.resp === "—" ? "Não atribuído" : r.resp === "IA" ? "IA (automático)" : r.resp; byResp[k] = (byResp[k] || 0) + 1; });
    const rows = Object.entries(byResp).sort((a, b) => b[1] - a[1]);
    const maxV = Math.max(...rows.map(r => r[1]), 1);
    body = `
      <p style="color:#6b7686">Tempo médio de atendimento: <b style="color:#22222e">${(() => { const t = calcMetrics(requests).tMedioAtend; return t ? fmtDuration(t) : "—"; })()}</b></p>
      <h3>Volume tratado por responsável</h3>
      <table>${tableRows(rows.map(([k, v]) => [k, v, maxV, "#00B8D9"]))}</table>`;
  } else if (tipo === "sla") {
    title = "Cumprimento de SLA";
    const dentro = cSla("DENTRO"), prox = cSla("PROXIMO"), fora = cSla("VENCIDO");
    const cumpr = Math.round(((dentro + prox) / total) * 100);
    body = `
      <p style="color:#6b7686">Cumprimento geral de SLA: <b style="color:#1FBF75">${cumpr}%</b></p>
      <table>${tableRows([
        ["Dentro do prazo", dentro, total, "#1FBF75"],
        ["Próximo do vencimento", prox, total, "#FFC247"],
        ["Fora do prazo", fora, total, "#E5484D"],
      ])}</table>`;
  } else {
    title = "Análise setorial";
    const setores = [["JURIDICO", "Setor Jurídico", "#7B5EA7"], ["FISCAL", "Setor Fiscal", "#0077B6"], ["FINANCEIRO", "Setor Financeiro", "#008B8B"]];
    const passou = (s) => requests.filter(r => r.status === s || (r.movimentos || []).some(m => m.status === s)).length;
    const maxV = Math.max(...setores.map(([k]) => passou(k)), 1);
    body = `
      <p style="color:#6b7686">Cadastros encaminhados a cada setor (atualmente ou em algum momento do processo).</p>
      <table>${tableRows(setores.map(([k, l, color]) => [l, passou(k), maxV, color]))}</table>
      <h3>Aguardando parecer agora</h3>
      <table>${tableRows(setores.map(([k, l, color]) => [l, cStatus(k), maxV, color]))}</table>`;
  }

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${title} — gocase</title>
    <style>
      *{font-family:Arial,Helvetica,sans-serif;box-sizing:border-box}
      body{margin:0;color:#22222e}
      .head{background:${coral};color:#fff;padding:22px 32px}
      .head .b{font-size:22px;font-weight:bold}
      .head .s{font-size:13px;opacity:.85}
      .wrap{padding:28px 32px}
      h1{font-size:20px;margin:0 0 4px}
      .meta{color:#8a8a99;font-size:12px;margin-bottom:20px}
      h3{font-size:14px;margin:22px 0 8px;color:#22222e}
      table{width:100%;border-collapse:collapse;font-size:13px}
      .foot{padding:16px 32px;color:#8a8a99;font-size:11px;border-top:1px solid #eee}
      @media print{.noprint{display:none}}
    </style></head>
    <body>
      <div class="head"><div class="b">gocase <span class="s">Cadastro de Fornecedores</span></div></div>
      <div class="wrap">
        <h1>${title}</h1>
        <div class="meta">Relatório gerado em ${fmt} · gocase Cadastro de Fornecedores</div>
        ${body}
        <button class="noprint" onclick="window.print()" style="margin-top:24px;background:${coral};color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:bold;cursor:pointer">Salvar como PDF / Imprimir</button>
      </div>
      <div class="foot">© ${new Date().getFullYear()} gocase · documento gerado automaticamente pela plataforma de Cadastro de Fornecedores.</div>
    </body></html>`;
}

// Download genérico de arquivo (HTML, CSV, etc.) via Blob — funciona no site publicado.
function baixarArquivo(nome, conteudo, mime = "text/plain;charset=utf-8") {
  try {
    const blob = new Blob([conteudo], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = nome; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch (e) { return false; }
}

function ReportViewer({ report, onClose, toast }) {
  const iframeRef = useRef(null);
  const novaAba = () => {
    try {
      const blob = new Blob([report.html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const w = window.open(url, "_blank", "noopener");
      if (!w) { toast("Pop-up bloqueado — use Baixar HTML."); return false; }
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return true;
    } catch (e) { return false; }
  };
  const imprimir = () => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) throw new Error("iframe");
      w.focus(); w.print();
    } catch (e) {
      if (!novaAba()) toast("Impressão bloqueada aqui — baixe o HTML e imprima/salve em PDF.");
    }
  };
  const baixar = () => {
    const ok = baixarArquivo(`${(report.title || "relatorio").replace(/[^\w]+/g, "_")}.html`, report.html, "text/html;charset=utf-8");
    toast(ok ? "Relatório baixado (abra e use Imprimir → Salvar como PDF)." : "Download bloqueado neste ambiente — funciona no site publicado.");
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(30,30,42,.55)" }} onClick={onClose}>
      <div className="w-full max-w-4xl rounded-2xl bg-white overflow-hidden flex flex-col" style={{ border: `1px solid ${C.line}`, maxHeight: "90vh" }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-3 border-b flex-wrap" style={{ borderColor: C.line }}>
          <h2 className="font-bold mr-auto" style={{ color: C.text }}>{report.title}</h2>
          <Btn icon={FileIcon} onClick={imprimir}>Imprimir / Salvar PDF</Btn>
          <Btn icon={Download} variant="outline" onClick={baixar}>Baixar HTML</Btn>
          <Btn icon={ExternalLink} variant="outline" color={C.muted} onClick={() => { if (!novaAba()) toast("Abertura bloqueada — use Baixar HTML."); }}>Nova aba</Btn>
          <button onClick={onClose} className="rounded-xl px-3 py-2.5 text-sm font-bold border" style={{ borderColor: C.line, color: C.muted }}>Fechar</button>
        </div>
        <iframe ref={iframeRef} title={report.title} srcDoc={report.html} className="w-full flex-1" style={{ border: 0, minHeight: "60vh", background: "white" }} />
      </div>
    </div>
  );
}

function Relatorios({ toast, requests }) {
  const reps = [
    { tipo: "periodo", t: "Solicitações por período", d: "Volume e status no período." },
    { tipo: "performance", t: "Performance por colaborador", d: "Tempo médio e volume tratado por analista." },
    { tipo: "sla", t: "Cumprimento de SLA", d: "Dentro, próximo e fora do prazo." },
    { tipo: "setorial", t: "Análise setorial", d: "Cadastros encaminhados aos setores Jurídico, Fiscal e Financeiro." },
  ];
  const [report, setReport] = useState(null);
  const gerar = (tipo, t) => {
    try { setReport({ html: relatorioHTML(tipo, requests), title: t }); }
    catch (e) { toast("Não foi possível gerar este relatório."); }
  };
  return (
    <div>
      <h1 className="text-2xl font-bold mb-1" style={{ color: C.text }}>Relatórios</h1>
      <p className="text-sm mb-4" style={{ color: C.muted }}>Clique em um relatório para visualizá-lo aqui e então imprimir, salvar como PDF ou baixar.</p>
      <div className="grid sm:grid-cols-2 gap-4">
        {reps.map(r => (
          <Card key={r.tipo} className="p-5 flex items-center justify-between" onClick={() => gerar(r.tipo, r.t)}>
            <div><div className="font-bold" style={{ color: C.text }}>{r.t}</div><p className="text-sm" style={{ color: C.muted }}>{r.d}</p></div>
            <Btn icon={BarChart3} variant="outline" onClick={(e) => { e && e.stopPropagation && e.stopPropagation(); gerar(r.tipo, r.t); }}>Gerar</Btn>
          </Card>
        ))}
      </div>
      {report && <ReportViewer report={report} onClose={() => setReport(null)} toast={toast} />}
    </div>
  );
}

function Config({ toast, templates, onSaveTemplates, config, onSaveConfig, podeEditarRegras, avisoTela }) {
  const labels = { EM_ANALISE: "Em análise", AGUARDANDO: "Aguardando devolutiva", CONCLUIDA: "Concluída", RECADASTRO: "Recadastro" };
  const [tpl, setTpl] = useState({ ...DEFAULT_TEMPLATES, ...(templates || {}) });
  const setOne = (k) => (e) => setTpl(s => ({ ...s, [k]: e.target.value }));
  const [slaDias, setSlaDias] = useState(String(config?.slaDias || 7));
  useEffect(() => { setSlaDias(String(config?.slaDias || 7)); }, [config?.slaDias]);
  const [salvando, setSalvando] = useState(false);
  const slaNum = Number(slaDias);
  const slaOk = Number.isInteger(slaNum) && slaNum >= 1 && slaNum <= 90;
  const alterouSla = slaOk && slaNum !== config?.slaDias;
  const [avisos, setAvisos] = useState({ ...CONFIG_PADRAO.avisosSlack, ...(config?.avisosSlack || {}) });
  useEffect(() => { setAvisos({ ...CONFIG_PADRAO.avisosSlack, ...(config?.avisosSlack || {}) }); }, [JSON.stringify(config?.avisosSlack || {})]);
  const [canal, setCanal] = useState(config?.canalSlack || CONFIG_PADRAO.canalSlack);
  const [testandoSlack, setTestandoSlack] = useState(false);
  const [resultadoSlack, setResultadoSlack] = useState(null);
  // Só valida o token (o servidor chama auth.test do Slack): não posta nada no canal.
  const testarSlack = async () => {
    setTestandoSlack(true); setResultadoSlack(null);
    try {
      const r = await apiJSON("POST", "/api/slack/teste", {});
      setResultadoSlack(r.ok ? await r.json() : { ok: false, erro: "Não foi possível testar agora." });
    } catch (e) { setResultadoSlack({ ok: false, erro: "Não foi possível testar agora." }); }
    finally { setTestandoSlack(false); }
  };
  useEffect(() => { setCanal(config?.canalSlack || CONFIG_PADRAO.canalSlack); }, [config?.canalSlack]);
  const canalOk = /^#?[a-z0-9._-]{1,80}$/.test(canal.trim()) || /^[CG][A-Z0-9]{6,}$/.test(canal.trim());
  const alterouAvisos = JSON.stringify(avisos) !== JSON.stringify({ ...CONFIG_PADRAO.avisosSlack, ...(config?.avisosSlack || {}) })
    || canal.trim() !== (config?.canalSlack || CONFIG_PADRAO.canalSlack);
  // Grava o SLA padrão (vale para as solicitações abertas a partir de agora) e os avisos do Slack.
  const salvarRegras = async () => {
    if (!podeEditarRegras || (!alterouSla && !alterouAvisos)) return true;
    setSalvando(true);
    const { slackConfigurado, ...resto } = config || {};
    if (!canalOk) { setSalvando(false); toast("Canal do Slack inválido: use o nome (ex.: cadastro-fornecedor-b2b) ou o id do canal."); return false; }
    const ok = await onSaveConfig({ ...resto, slaDias: slaOk ? slaNum : config?.slaDias, avisosSlack: avisos, canalSlack: canal.trim() });
    setSalvando(false);
    if (!ok) toast("Não foi possível salvar as configurações. Tente novamente.");
    return ok;
  };
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold mb-4" style={{ color: C.text }}>Configurações</h1>
      <Card className="p-5 mb-4">
        <h2 className="font-bold mb-3" style={{ color: C.text }}>Regras de negócio</h2>
        <div className="grid sm:grid-cols-2 gap-4 text-sm items-end">
          <div>
            <label className="text-xs font-semibold" style={{ color: C.muted }}>SLA padrão (dias)</label>
            <input type="number" min={1} max={90} step={1} inputMode="numeric" value={slaDias} disabled={!podeEditarRegras}
              onChange={e => setSlaDias(e.target.value)}
              className="mt-1 w-full rounded-xl border px-3 py-2 bg-white" style={{ borderColor: slaOk ? C.line : C.danger, opacity: podeEditarRegras ? 1 : 0.7 }} />
          </div>
          {podeEditarRegras && <div><Btn icon={salvando ? Loader2 : Save} onClick={async () => { if (alterouSla && await salvarRegras()) toast(`SLA padrão alterado para ${slaNum} dia${slaNum === 1 ? "" : "s"}.`); }} disabled={!alterouSla || salvando}>Salvar SLA</Btn></div>}
        </div>
        <p className="text-xs mt-2" style={{ color: slaOk ? C.muted : C.danger }}>
          {!slaOk ? "Informe um número inteiro de 1 a 90 dias."
            : `Prazo de análise das novas solicitações (abertura + ${slaNum} dia${slaNum === 1 ? "" : "s"}, até o fim do dia). As que já foram abertas mantêm o prazo que receberam.`}
          {!podeEditarRegras && " Só administradores e gestores podem alterar."}
        </p>
      </Card>

      <Card className="p-5 mb-4">
        <div className="flex items-center gap-2 mb-1">
          <span className="rounded-lg p-2" style={{ background: C.coralSoft, color: C.coral }}><Mail size={16} /></span>
          <h2 className="font-bold" style={{ color: C.text }}>Modelos de resposta rápida (e-mail automático)</h2>
        </div>
        <p className="text-sm mb-4" style={{ color: C.muted }}>Estas mensagens são enviadas automaticamente ao e-mail do cliente a cada atualização da solicitação, conforme o status. Use os marcadores <b style={{ color: C.text }}>{"{id}"}</b>, <b style={{ color: C.text }}>{"{cliente}"}</b> e <b style={{ color: C.text }}>{"{status}"}</b>.</p>
        <div className="space-y-4">
          {Object.keys(labels).map(k => (
            <div key={k}>
              <label className="text-xs font-semibold flex items-center gap-2" style={{ color: C.muted }}>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: STATUS[k].color }} /> {labels[k]}
              </label>
              <textarea rows={2} value={tpl[k]} onChange={setOne(k)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }} />
            </div>
          ))}
        </div>
        <div className="mt-4"><Btn icon={Save} onClick={() => { onSaveTemplates(tpl); toast("Modelos de resposta rápida salvos."); }}>Salvar modelos</Btn></div>
      </Card>

      {avisoTela && (
        <Card className="p-5 mb-4">
          <h2 className="font-bold mb-1" style={{ color: C.text }}>Avisos na tela deste computador</h2>
          <p className="text-xs mb-3" style={{ color: C.muted }}>
            Uma notificação do sistema aparece na tela quando entra um <b>cadastro novo</b> ou o solicitante <b>manda mensagem</b> no chat. Clicar nela abre o chamado.
            Funciona com o portal aberto (pode estar minimizado ou em outra aba). É uma escolha por navegador: cada pessoa ativa no seu computador.
          </p>
          {!avisoTela.suportado ? <p className="text-xs font-semibold" style={{ color: C.danger }}>Este navegador não mostra avisos na tela.</p> : (
            <>
              <p className="text-xs font-semibold mb-3" style={{ color: avisoTela.ligado ? C.green : avisoTela.permissao === "denied" ? C.danger : C.muted }}>
                {avisoTela.ligado ? "Ativados neste navegador."
                  : avisoTela.permissao === "denied" ? "Bloqueados pelo navegador: clique no cadeado ao lado do endereço do site, libere \"Notificações\" e ative aqui de novo."
                  : "Desativados neste navegador."}
              </p>
              <div className="flex gap-2 flex-wrap">
                {avisoTela.ligado
                  ? <><Btn variant="outline" icon={Bell} onClick={avisoTela.testar}>Testar aviso</Btn><Btn variant="outline" color={C.danger} onClick={avisoTela.desativar}>Desativar</Btn></>
                  : <Btn icon={Bell} onClick={avisoTela.ativar}>Ativar avisos na tela</Btn>}
              </div>
              <p className="text-[11px] mt-3" style={{ color: C.muted }}>Se nada aparecer, confira se o Windows está em "Não perturbe" / "Assistente de foco" e se o navegador pode enviar notificações.</p>
            </>
          )}
        </Card>
      )}
      <Card className="p-5 mb-4">
        <h2 className="font-bold mb-1" style={{ color: C.text }}>Avisos no Slack</h2>
        <p className="text-xs mb-3" style={{ color: config?.slackConfigurado ? C.muted : C.danger }}>
          {config?.slackConfigurado
            ? "Cada chamado ganha uma mensagem no canal na abertura; as atualizações respondem na conversa dela, marcando o solicitante pelo e-mail informado na abertura. Cada chamado mostra os avisos enviados."
            : config?.slackTipo === "webhook" ? "O segredo SLACK_API do GoDeploy é um link de webhook — a integração precisa do token do bot (começa com xoxb-). Troque o valor do segredo."
            : config?.slackTipo === "desconhecido" ? "O segredo SLACK_API do GoDeploy não parece um token do Slack (deveria começar com xoxb-). Confira o valor."
            : "O Slack ainda não está conectado (falta o segredo SLACK_API com o token do bot no GoDeploy). As escolhas abaixo valem assim que for conectado."}
        </p>
        {podeEditarRegras && config?.slackTipo && (
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Btn variant="outline" icon={testandoSlack ? Loader2 : RefreshCw} onClick={testarSlack} disabled={testandoSlack}>Testar conexão</Btn>
            {resultadoSlack && <span className="text-xs font-semibold" style={{ color: resultadoSlack.ok ? C.green : C.danger }}>{resultadoSlack.ok ? `Conectado como ${resultadoSlack.app} (${resultadoSlack.equipe}). Não esqueça do /invite no canal.` : resultadoSlack.erro}</span>}
          </div>
        )}
        <label htmlFor="canal-slack" className="text-xs font-semibold" style={{ color: C.muted }}>Canal</label>
        <input id="canal-slack" value={canal} disabled={!podeEditarRegras} onChange={e => setCanal(e.target.value)} placeholder="cadastro-fornecedor-b2b"
          className="mt-1 mb-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: canalOk ? C.line : C.danger }} />
        <p className="text-[11px] mb-3" style={{ color: C.muted }}>Nome do canal (sem #) ou o id dele. O app do Slack precisa estar no canal: digite /invite e o nome do app no canal.</p>
        {AVISOS_SLACK.map(([k, titulo, dica]) => (
          <label key={k} className="flex items-start justify-between gap-3 py-2 text-sm cursor-pointer" style={{ color: C.text }}>
            <span>{titulo}<span className="block text-xs" style={{ color: C.muted }}>{dica}</span></span>
            <input type="checkbox" checked={!!avisos[k]} disabled={!podeEditarRegras} onChange={e => setAvisos(a => ({ ...a, [k]: e.target.checked }))} className="w-4 h-4 mt-1 shrink-0" style={{ accentColor: C.coral }} />
          </label>
        ))}
      </Card>
      <Btn onClick={async () => { if (!slaOk) { toast("Corrija o SLA padrão: um número inteiro de 1 a 90 dias."); return; } if (await salvarRegras()) toast("Configurações salvas."); }}>Salvar configurações</Btn>
    </div>
  );
}

/* ===================== Modal ===================== */
function Modal({ kind, onConfirm, onClose }) {
  const [obs, setObs] = React.useState("");
  const map = {
    ajuste:      { title: "Aguardar devolutiva do solicitante", color: C.yellow,   fields: ["O que o solicitante precisa enviar ou responder"],                             cta: "Confirmar",                    status: "AGUARDANDO"  },
    recadastro:  { title: "Abrir recadastro",                  color: "#F08C2E",  fields: ["Motivo do recadastro (opcional)"],                                              cta: "Abrir recadastro",             status: "RECADASTRO"  },
    concluir:    { title: "Concluir solicitação",              color: C.violet,   fields: ["Observações finais"],                                                           cta: "Concluir",                     status: "CONCLUIDA"   },
    juridico:    { title: "Submeter ao Setor Jurídico",        color: "#7B5EA7",  fields: ["Motivo / observação (opcional)"],                                              cta: "Confirmar submissão",          status: "JURIDICO"    },
    fiscal:      { title: "Submeter ao Setor Fiscal",          color: "#0077B6",  fields: ["Motivo / observação (opcional)"],                                              cta: "Confirmar submissão",          status: "FISCAL"      },
    financeiro:  { title: "Submeter ao Setor Financeiro",      color: "#008B8B",  fields: ["Motivo / observação (opcional)"],                                              cta: "Confirmar submissão",          status: "FINANCEIRO"  },
  };
  const m = map[kind];
  if (!m) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(30,30,42,.55)" }} onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-6" style={{ border: `1px solid ${C.line}` }} onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-bold mb-1" style={{ color: m.color }}>{m.title}</h2>
        {kind === "recadastro" && (
          <p className="text-sm mb-4" style={{ color: C.muted }}>
            Começa um novo ciclo de análise: o prazo (SLA) volta a contar a partir de hoje, com o SLA padrão das Configurações.
          </p>
        )}
        {["juridico","fiscal","financeiro"].includes(kind) && (
          <p className="text-sm mb-4" style={{ color: C.muted }}>
            O cliente será notificado que a documentação foi encaminhada para análise do setor selecionado.
          </p>
        )}
        {m.fields.map(f => (
          <div key={f} className="mb-3">
            <label className="text-xs font-semibold" style={{ color: C.muted }}>{f}</label>
            <input className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }}
              onChange={e => setObs(e.target.value)} />
          </div>
        ))}
        <div className="flex gap-2 mt-5">
          <button onClick={() => onConfirm(m.status, obs)} className="flex-1 rounded-xl py-2.5 text-sm font-bold text-white" style={{ background: m.color }}>{m.cta}</button>
          <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-bold border" style={{ borderColor: C.line, color: C.muted }}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

/* ===================== Chamado jurídico no GoService ===================== */
/* Prepara o chamado no formulário "Jurídico – Contratos" do GoService (GLPI/Formcreator,
   formulário 60). A extensão do Chrome (pasta extensao-goservice/ do repositório) recebe o
   pedido por window.postMessage, abre o formulário e preenche os campos; quem está logado
   confere e clica em Enviar — nada é enviado sozinho.
   O próprio chamado decide o resto (analisarDocsJuridico): lê os documentos do solicitante
   (anexos do formulário e do chat — texto dos PDFs + nome do arquivo), classifica cada um
   (Código de Conduta, NDA, Ordem de Compra, Contrato ou outro) e daí tira o objeto e o tipo;
   a empresa (BB/Go) vem da solicitação, com o CNPJ da matriz; o valor em R$ encontrado nos
   documentos ou na mensagem sugere a faixa. Tudo fica editável na janela antes de abrir. */
const GOSERVICE_FILIAIS = {
  bb: ["36.838.707/0001-19", "36.838.707/0002-08", "36.838.707/0003-80"],
  go: ["22.165.464/0001-90", "22.165.464/0002-71", "22.165.464/0003-52", "22.165.464/0004-33"],
};
const GOSERVICE_TIPOS = [
  ["minuta da outra parte", "Análise de contrato/documento (minuta da outra parte)"],
  ["minuta modelo GoGroup", "Análise de contrato/documento (minuta modelo GoGroup)"],
];
const GOSERVICE_VALORES = ["0 a R$50.000,00", "R$50.000,01 a R$200.000,00", "R$200.000,01 a R$1.000.000,00", "Acima de R$1.000.000,00"];
// Objeto do contrato no GoService (início do texto da opção, que a extensão usa para escolher).
const GOSERVICE_OBJETOS = [
  ["Contratos com Clientes", "Contratos com Clientes (B2B, parcerias, distribuição, revenda)"],
  ["Acordo de Confidencialidade", "Acordo de Confidencialidade (NDA)"],
  ["Código de Conduta", "Código de Conduta"],
];
const GOSERVICE_FIXOS = { area: "B2B", gestor: "igor.morais", empresaGrupo: "Gocase", aditivo: "Não" };
const extensaoGoService = () => (typeof document !== "undefined" && document.documentElement.getAttribute("data-gcf-goservice")) || "";

// Classes de documento → rótulo, objeto no GoService e prioridade (o mais "contratual" manda).
const CLASSE_DOC = {
  contrato: { rotulo: "Contrato", objeto: "Contratos com Clientes", prio: 5 },
  ordem: { rotulo: "Ordem de Compra", objeto: "Contratos com Clientes", prio: 4 },
  nda: { rotulo: "NDA", objeto: "Acordo de Confidencialidade", prio: 3 },
  codigo: { rotulo: "Código de Conduta", objeto: "Código de Conduta", prio: 2 },
  outro: { rotulo: "Outro documento", objeto: "Contratos com Clientes", prio: 1 },
};
// Ordem importa: NDA e Código de Conduta também falam em "contrato"/"cláusula".
function classificarDocumento(nome, texto) {
  const testar = (t) => {
    if (/codigo de (conduta|etica)|code of conduct/.test(t)) return "codigo";
    if (/acordo de confidencialidade|termo de confidencialidade|compromisso de confidencialidade|non.?disclosure|\bnda\b/.test(t)) return "nda";
    if (/ordem de compra|pedido de compra|purchase order|\bpo\s*n/.test(t)) return "ordem";
    if (/\bcontrato\b|clausula|contratante|contratada|instrumento particular/.test(t)) return "contrato";
    return "";
  };
  return testar(semAcento(nome)) || testar(semAcento(texto).slice(0, 20000)) || "outro";
}
// Valores em reais ("R$ 12.500,00", "R$12500") → números.
function valoresEmReais(texto) {
  return [...String(texto || "").matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/g)]
    .map(m => Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2]) / 100 : 0)).filter(v => v > 0);
}
const fmtReais = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const faixaDoValor = (v) => (v <= 50000 ? GOSERVICE_VALORES[0] : v <= 200000 ? GOSERVICE_VALORES[1] : v <= 1000000 ? GOSERVICE_VALORES[2] : GOSERVICE_VALORES[3]);

// pdf.js carregado só quando a janela do jurídico abre (lê o texto das primeiras páginas).
let _pdfjs = null;
function carregarPdfJs() {
  if (!_pdfjs) _pdfjs = new Promise((ok, erro) => {
    if (window.pdfjsLib) return ok(window.pdfjsLib);
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; ok(window.pdfjsLib); };
    s.onerror = () => { _pdfjs = null; erro(new Error("Não foi possível carregar o leitor de PDF.")); };
    document.head.appendChild(s);
  });
  return _pdfjs;
}
async function textoDoPdf(blob, maxPaginas = 6) {
  const pdfjs = await carregarPdfJs();
  const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
  let t = "";
  for (let i = 1; i <= Math.min(pdf.numPages, maxPaginas); i++) {
    const conteudo = await (await pdf.getPage(i)).getTextContent();
    t += " " + conteudo.items.map(x => x.str).join(" ");
  }
  return t;
}

// Documentos do solicitante: anexos do formulário + anexos que ele mandou no chat.
function docsDoSolicitante(r) {
  const vistos = new Set();
  const lista = [...(r.anexos || []).map(a => ({ ...a, origem: "formulário" })),
    ...(r.chat || []).filter(m => m.role === "cliente" && !m.excluida).flatMap(m => (m.arquivos || []).map(a => ({ ...a, origem: "chat" })))];
  return lista.filter(a => a && a.url && !vistos.has(a.url) && vistos.add(a.url));
}
// Baixa um arquivo da plataforma e lê o texto se for PDF.
async function lerDocumento(a) {
  let blob = null, texto = "", aviso = "";
  try {
    const resp = await fetch(a.url, { credentials: "same-origin" });
    if (resp.ok) blob = await resp.blob(); else aviso = "não foi possível baixar";
  } catch (e) { aviso = "não foi possível baixar"; }
  const ehPdf = /pdf/i.test(a.type || (blob && blob.type) || "") || /\.pdf$/i.test(a.name || "");
  if (blob && ehPdf) {
    try { texto = await textoDoPdf(blob); if (!texto.trim()) aviso = "PDF sem texto (digitalizado) — classificado pelo nome"; }
    catch (e) { aviso = "não foi possível ler o PDF — classificado pelo nome"; }
  }
  return { blob, texto, aviso };
}
async function hashDoBlob(blob) {
  const h = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, "0")).join("");
}
// Semelhança entre dois textos pelas palavras (Jaccard): a minuta padrão devolvida pelo
// cliente preenchida muda nomes e valores, mas mantém quase todo o texto.
function semelhancaTexto(a, b) {
  const palavras = (t) => new Set(semAcento(t).split(/[^a-z0-9]+/).filter(x => x.length >= 3));
  const A = palavras(a), B = palavras(b);
  if (A.size < 30 || B.size < 30) return 0;
  let comum = 0;
  for (const x of A) if (B.has(x)) comum++;
  return comum / (A.size + B.size - comum);
}
const SEMELHANCA_MINUTA = 0.8;
// Minuta padrão GoGroup = documento do Acervo com "minuta" no nome (ex.: "Minuta padrão — Contrato B2B").
const ehMinutaPadrao = (d) => /minuta/.test(semAcento(d.documento || d.nome));

/* Lê os documentos do solicitante e decide tipo, objeto e valor. Tipo: o documento principal
   igual à minuta padrão do Acervo (mesmo arquivo, ou texto 80% igual ou mais) → "minuta modelo
   GoGroup"; diferente → "minuta da outra parte"; sem documento do cliente → modelo GoGroup. */
async function analisarDocsJuridico(r, acervo = []) {
  const minutasAcervo = (acervo || []).filter(ehMinutaPadrao);
  const minutas = [];
  for (const d of minutasAcervo) {
    const arq = acervoPartes(d).arquivo;
    if (!arq || !arq.url) continue;
    const lido = await lerDocumento({ url: arq.url, name: arq.name, type: arq.type });
    if (lido.blob) minutas.push({ nome: d.nome, hash: await hashDoBlob(lido.blob), texto: lido.texto });
  }
  const docs = [];
  const valores = [];
  for (const a of docsDoSolicitante(r)) {
    const { blob, texto, aviso } = await lerDocumento(a);
    const classe = classificarDocumento(a.name || "", texto);
    let minuta = null;
    if (blob && minutas.length) {
      const hash = await hashDoBlob(blob);
      const melhor = minutas.map(m => ({ nome: m.nome, semel: m.hash === hash ? 1 : semelhancaTexto(texto, m.texto) }))
        .reduce((x, y) => (y.semel > x.semel ? y : x));
      minuta = { ...melhor, igual: melhor.semel >= SEMELHANCA_MINUTA };
    }
    for (const v of valoresEmReais(texto)) valores.push({ v, fonte: a.name || "anexo" });
    docs.push({ name: a.name || "anexo", type: a.type || (blob && blob.type) || "", origem: a.origem, blob, classe, aviso, minuta });
  }
  for (const [texto, fonte] of [[r.mensagemCadastro, "mensagem do cliente"], [r.listaDocumentos, "lista de documentos"],
    ...(r.chat || []).filter(m => m.role === "cliente" && !m.excluida).map(m => [m.texto, "chat"])]) {
    for (const v of valoresEmReais(texto)) valores.push({ v, fonte });
  }
  // Empate de prioridade: vale o documento que NÃO é a minuta padrão (o do próprio cliente).
  const ehMinuta = (d) => !!(d && d.minuta && d.minuta.igual);
  const principal = docs.reduce((m, d) => {
    if (!m) return d;
    const pd = CLASSE_DOC[d.classe].prio, pm = CLASSE_DOC[m.classe].prio;
    return pd > pm || (pd === pm && ehMinuta(m) && !ehMinuta(d)) ? d : m;
  }, null);
  const maior = valores.reduce((m, x) => (!m || x.v > m.v ? x : m), null);
  const tipo = !principal || ehMinuta(principal) ? "minuta modelo GoGroup" : "minuta da outra parte";
  return { docs, principal, valor: maior, tipo, temMinuta: minutasAcervo.length > 0, minutaComArquivo: minutas.length > 0 };
}

function especifiqueObjetoPadrao(classe, r, emp) {
  const cliente = (r.dados && r.dados.razaoSocial) || r.parceiro;
  const empresa = EMPRESA_NOME[emp] || "gocase";
  return {
    contrato: `Contrato enviado pelo cliente ${cliente} para o fornecimento de produtos pela ${empresa}.`,
    ordem: `Ordem de compra do cliente ${cliente} para o fornecimento de produtos pela ${empresa}.`,
    nda: `Acordo de confidencialidade enviado pelo cliente ${cliente} para assinatura da ${empresa}.`,
    codigo: `Código de conduta do cliente ${cliente} para aceite da ${empresa} como fornecedora.`,
  }[classe] || `Cadastro da ${empresa} como fornecedora do cliente ${cliente} (B2B).`;
}

function observacoesJuridico(r, analise) {
  const d = r.dados || {};
  const emp = EMPRESA_NOME[r.empresaGocase] || "BB Indústria ou Go Comércio";
  const linhas = [
    `Solicitação de cadastro ${r.id} — plataforma de Cadastro de Fornecedores da gocase.`,
    `Cliente: ${d.razaoSocial || r.parceiro}${d.nomeFantasia && d.nomeFantasia !== d.razaoSocial ? ` (${d.nomeFantasia})` : ""}\nCNPJ: ${r.cnpj} · IE: ${r.ie || "não informada"} · UF: ${r.uf || "—"}\nSolicitante: ${r.emailSolicitante || r.email || "—"}`,
    `Resumo do objeto: cadastro da ${emp} como fornecedora do cliente, para que ele compre os produtos gocase.`,
  ];
  if (analise && analise.docs.length) linhas.push(`Documentos do cliente para análise: ${analise.docs.map(x => `${x.name} (${CLASSE_DOC[x.classe].rotulo})`).join("; ")}.`);
  if ((r.docsSolicitados || []).length) linhas.push(`Documentos pedidos pelo cliente: ${r.docsSolicitados.join("; ")}.`);
  if (r.mensagemCadastro) linhas.push(`Mensagem do cliente: ${r.mensagemCadastro}`);
  linhas.push("Alinhamentos e condições comerciais: ");
  return linhas.join("\n\n");
}

function ChamadoJuridicoGoService({ r, acervo, currentUser, onClose, onPreparado, toast }) {
  const emp = r.empresaGocase === "go" ? "go" : r.empresaGocase === "bb" ? "bb" : "";
  const [analisando, setAnalisando] = useState(true);
  const [analise, setAnalise] = useState(null);
  const [empresa, setEmpresa] = useState(emp || "bb");
  const [filial, setFilial] = useState(GOSERVICE_FILIAIS[emp || "bb"][0]);
  const [tipo, setTipo] = useState(GOSERVICE_TIPOS[0][0]);
  const [objeto, setObjeto] = useState(GOSERVICE_OBJETOS[0][0]);
  const [valorFaixa, setValorFaixa] = useState("");
  const [especifiqueValor, setEspecifiqueValor] = useState("");
  const [especifiqueObjeto, setEspecifiqueObjeto] = useState(() => especifiqueObjetoPadrao("", r, emp));
  const [obs, setObs] = useState(() => observacoesJuridico(r, null));
  const [marcados, setMarcados] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const temExtensao = !!extensaoGoService();
  const trocarEmpresa = (e) => { setEmpresa(e); setFilial(GOSERVICE_FILIAIS[e][0]); };

  // Ao abrir: lê os documentos do solicitante e preenche tipo, objeto e valor.
  useEffect(() => {
    let vivo = true;
    analisarDocsJuridico(r, acervo).then((a) => {
      if (!vivo) return;
      setAnalise(a);
      const classe = a.principal ? a.principal.classe : "";
      setTipo(a.tipo);
      setObjeto(classe ? CLASSE_DOC[classe].objeto : GOSERVICE_OBJETOS[0][0]);
      setEspecifiqueObjeto(especifiqueObjetoPadrao(classe, r, emp));
      if (a.valor) { setValorFaixa(faixaDoValor(a.valor.v)); setEspecifiqueValor(fmtReais(a.valor.v)); }
      setObs(observacoesJuridico(r, a));
      setMarcados(a.docs.map((d, i) => (d.blob ? i : -1)).filter(i => i >= 0));
    }).catch(() => vivo && setAnalise({ docs: [], principal: null, valor: null }))
      .finally(() => vivo && setAnalisando(false));
    return () => { vivo = false; };
  }, [r.id]);

  const abrir = async () => {
    setErro("");
    if (!valorFaixa) { setErro("Escolha a faixa de valor do contrato."); return; }
    if (!obs.trim()) { setErro("As observações são obrigatórias no formulário do jurídico."); return; }
    if (!extensaoGoService()) { setErro("A extensão do Chrome não foi encontrada nesta aba. Instale e recarregue a página."); return; }
    setEnviando(true);
    try {
      const arquivos = marcados.map(i => analise.docs[i]).filter(d => d && d.blob).map(d => ({ name: d.name, type: d.type, blob: d.blob }));
      const pedido = {
        protocolo: r.id, email: currentUser?.email || "", razaoSocial: (r.dados && r.dados.razaoSocial) || r.parceiro,
        empresaCnpj: filial, tipo, objeto, valorFaixa, especifiqueValor, especifiqueObjeto, observacoes: obs, arquivos, ...GOSERVICE_FIXOS,
      };
      const id = Math.random().toString(36).slice(2);
      const resposta = await new Promise((ok) => {
        const fim = setTimeout(() => { window.removeEventListener("message", h); ok({ ok: false, erro: "A extensão não respondeu." }); }, 20000);
        function h(ev) {
          if (ev.source !== window || !ev.data || ev.data.origem !== "gcf-ext" || ev.data.id !== id) return;
          clearTimeout(fim); window.removeEventListener("message", h); ok(ev.data);
        }
        window.addEventListener("message", h);
        window.postMessage({ origem: "gcf", tipo: "juridico-goservice", id, pedido }, location.origin);
      });
      if (!resposta.ok) throw new Error(resposta.erro || "A extensão não conseguiu abrir o GoService.");
      onPreparado(r.id, { tipo, objeto, filial, valorFaixa, anexos: arquivos.length });
      toast("GoService aberto em outra aba com o formulário preenchido — confira e clique em Enviar.");
      onClose();
    } catch (e) {
      setErro(e?.message || "Não foi possível preparar o chamado.");
    } finally { setEnviando(false); }
  };

  const rotulo = "text-xs font-semibold";
  const entrada = "mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white";
  const principal = analise && analise.principal;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(30,30,42,.55)" }} onClick={onClose}>
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 max-h-[92vh] overflow-y-auto" style={{ border: `1px solid ${C.line}` }} onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-bold mb-1" style={{ color: "#7B5EA7" }}>Abrir chamado no Jurídico (GoService)</h2>
        <p className="text-sm mb-4" style={{ color: C.muted }}>Os campos vêm de {r.id}: documentos do cliente, empresa da solicitação e valores encontrados. Confira, ajuste se precisar e abra — o envio é feito por você no GoService.</p>
        {!temExtensao && (
          <div className="rounded-xl p-3 mb-4 text-xs" style={{ background: C.coralSoft, color: C.text }}>
            <b>Extensão não encontrada.</b> Instale a extensão "Chamado Jurídico" no Chrome (pasta <code>extensao-goservice</code> do repositório — veja o LEIAME) e recarregue esta página.
          </div>
        )}

        <div className="rounded-xl p-3 mb-4 text-sm" style={{ background: C.bg }}>
          <div className="text-xs font-semibold mb-2" style={{ color: C.muted }}>Documentos do cliente</div>
          {analisando ? (
            <div className="flex items-center gap-2 text-xs" style={{ color: C.muted }}><Loader2 size={14} className="animate-spin" />Lendo os documentos do chamado…</div>
          ) : !analise || analise.docs.length === 0 ? (
            <p className="text-xs" style={{ color: C.muted }}>O cliente não enviou documentos — tipo "minuta modelo GoGroup". Anexe as tratativas direto no GoService, se houver.</p>
          ) : (
            <div className="space-y-1.5">
              {analise.docs.map((d, i) => (
                <label key={i} className="flex items-start gap-2 text-sm cursor-pointer" style={{ color: C.text }}>
                  <input type="checkbox" className="mt-1" disabled={!d.blob} checked={marcados.includes(i)} onChange={e => setMarcados(m => e.target.checked ? [...m, i] : m.filter(x => x !== i))} style={{ accentColor: C.coral }} />
                  <span className="min-w-0">
                    <span className="inline-flex items-center gap-1"><Paperclip size={13} style={{ color: C.muted }} />{d.name}</span>
                    <span className="ml-2 text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: d === principal ? "#7B5EA722" : C.line, color: d === principal ? "#7B5EA7" : C.muted }}>{CLASSE_DOC[d.classe].rotulo}</span>
                    <span className="block text-[11px]" style={{ color: C.muted }}>anexado no {d.origem}{d.aviso ? ` · ${d.aviso}` : ""}{d === principal ? " · documento principal" : ""}
                      {d.minuta ? (d.minuta.igual ? ` · igual à minuta padrão do Acervo (${Math.round(d.minuta.semel * 100)}%)` : ` · diferente da minuta padrão (${Math.round(d.minuta.semel * 100)}% igual)`) : ""}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>

        {!analisando && analise && analise.docs.length > 0 && (
          <p className="text-[11px] -mt-2 mb-3" style={{ color: analise.minutaComArquivo ? C.muted : C.danger }}>
            {!analise.temMinuta ? "Não há minuta padrão no Acervo para comparar — o tipo ficou \"minuta da outra parte\". Confira."
              : !analise.minutaComArquivo ? "A minuta padrão do Acervo não tem arquivo (só link) — não dá para comparar; o tipo ficou \"minuta da outra parte\". Confira."
              : analise.tipo === "minuta modelo GoGroup" ? "O documento principal é a minuta padrão do Acervo → \"minuta modelo GoGroup\"."
              : "O documento principal é diferente da minuta padrão do Acervo → \"minuta da outra parte\"."}
          </p>
        )}
        <div className="grid sm:grid-cols-2 gap-3 mb-3">
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Tipo de solicitação</label>
            <select value={tipo} onChange={e => setTipo(e.target.value)} className={entrada} style={{ borderColor: C.line }}>
              {GOSERVICE_TIPOS.map(([v, l]) => <option key={v} value={v}>{l.replace("Análise de contrato/documento ", "Análise ")}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Objeto do contrato{principal ? ` (pelo ${CLASSE_DOC[principal.classe].rotulo})` : ""}</label>
            <select value={objeto} onChange={e => setObjeto(e.target.value)} className={entrada} style={{ borderColor: C.line }}>
              {GOSERVICE_OBJETOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Empresa gocase{emp ? " (da solicitação)" : ""}</label>
            {emp ? <div className="mt-1 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: C.line, color: C.text, background: C.bg }}>{EMPRESA_NOME[emp]}</div>
              : <select value={empresa} onChange={e => trocarEmpresa(e.target.value)} className={entrada} style={{ borderColor: C.line }}>
                <option value="bb">BB Indústria</option><option value="go">Go Comércio</option>
              </select>}
          </div>
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Filial (CNPJ)</label>
            <select value={filial} onChange={e => setFilial(e.target.value)} className={entrada} style={{ borderColor: C.line }}>
              {GOSERVICE_FILIAIS[empresa].map(c => <option key={c} value={c}>{c}{c.includes("/0001-") ? " (matriz)" : ""}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Valor do contrato</label>
            <select value={valorFaixa} onChange={e => setValorFaixa(e.target.value)} className={entrada} style={{ borderColor: valorFaixa || !erro ? C.line : C.danger }}>
              <option value="">Selecione…</option>
              {GOSERVICE_VALORES.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} style={{ color: C.muted }}>Especifique o valor</label>
            <input value={especifiqueValor} onChange={e => setEspecifiqueValor(e.target.value)} placeholder="R$ 15.000,00 por mês" className={entrada} style={{ borderColor: C.line }} />
          </div>
        </div>
        {!analisando && (
          <p className="text-[11px] -mt-1 mb-3" style={{ color: C.muted }}>
            {analise && analise.valor ? `Valor encontrado: ${fmtReais(analise.valor.v)} (${analise.valor.fonte}) — confira a faixa.` : "Nenhum valor em R$ encontrado no chamado — informe na abertura."}
          </p>
        )}
        <div className="mb-3">
          <label className={rotulo} style={{ color: C.muted }}>Especifique o objeto</label>
          <input value={especifiqueObjeto} onChange={e => setEspecifiqueObjeto(e.target.value)} className={entrada} style={{ borderColor: C.line }} />
        </div>
        <div className="mb-3">
          <label className={rotulo} style={{ color: C.muted }}>Observações (vão no chamado)</label>
          <textarea value={obs} onChange={e => setObs(e.target.value)} rows={7} className={entrada} style={{ borderColor: C.line }} />
        </div>
        <div className="rounded-xl p-3 text-xs grid sm:grid-cols-2 gap-x-4 gap-y-1" style={{ background: C.bg, color: C.muted }}>
          <span>E-mail: <b style={{ color: C.text }}>{currentUser?.email || "—"}</b></span>
          <span>Área: <b style={{ color: C.text }}>{GOSERVICE_FIXOS.area}</b></span>
          <span>Gestor: <b style={{ color: C.text }}>{GOSERVICE_FIXOS.gestor}</b></span>
          <span>Aditivo: <b style={{ color: C.text }}>Não</b></span>
        </div>
        {erro && <div className="text-xs font-semibold mt-3" style={{ color: C.danger }}>{erro}</div>}
        <div className="flex gap-2 mt-5">
          <button onClick={abrir} disabled={enviando || analisando} className="flex-1 rounded-xl py-2.5 text-sm font-bold text-white inline-flex items-center justify-center gap-2" style={{ background: "#7B5EA7", opacity: enviando || analisando ? .7 : 1 }}>
            {enviando || analisando ? <Loader2 size={15} className="animate-spin" /> : <ExternalLink size={15} />}Abrir GoService preenchido
          </button>
          <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-bold border" style={{ borderColor: C.line, color: C.muted }}>Agora não</button>
        </div>
      </div>
    </div>
  );
}

/* ===================== Acervo de documentos (admin/gestor) ===================== */
/* Documento do acervo → { link, arquivo }. O link do Drive é só uma opção: o arquivo
   enviado já basta. Aceita também o formato antigo (tipo "link"/"arquivo" + url). */
function acervoPartes(d) {
  const arquivo = d.arquivo && d.arquivo.url ? d.arquivo
    : d.tipo === "arquivo" && d.url ? { url: d.url, name: d.arquivoNome || "", type: d.arquivoType || "" } : null;
  const link = d.link !== undefined ? String(d.link || "") : d.tipo !== "arquivo" ? String(d.url || "") : "";
  return { arquivo, link };
}
const linkValido = (u) => { try { const p = new URL(u); return p.protocol === "https:" || p.protocol === "http:"; } catch (e) { return false; } };

function AcervoDocs({ acervo, onAdd, onUpdate, onRemove, toast }) {
  const docs = acervo || [];
  const [buscaDoc, setBuscaDoc] = useState("");
  const buscaDocN = buscaDoc.trim().toLowerCase();
  const docsFiltrados = buscaDocN
    ? docs.filter(d => [d.nome, d.descricao].filter(Boolean).some(v => String(v).toLowerCase().includes(buscaDocN)))
    : docs;
  const { paged: docsPaginados, more: maisDocs } = usePagedList(docsFiltrados, buscaDocN);
  const vazio = { nome: "", empresa: "", descricao: "", link: "", arquivo: null, envioAutomatico: false }; // nome = documento sem a empresa
  const [form, setForm] = useState(vazio);
  const [editId, setEditId] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef(null);
  const formRef = useRef(null);
  const setCampo = (k) => (e) => setForm(s => ({ ...s, [k]: e.target.value }));
  const temConteudo = !!(form.arquivo || (form.link.trim() && linkValido(form.link.trim())));

  const onFile = async (e) => {
    const file = e.target.files?.[0]; if (e.target) e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setErr("Arquivo muito grande (máx. 10 MB). Para arquivos maiores, use um link do Drive."); return; }
    setErr(""); setEnviando(true);
    try {
      const up = await db.uploadFile(file); // grava no banco nativo
      setForm(s => ({ ...s, arquivo: { url: up.url, name: file.name, type: up.type || file.type || "", size: file.size } }));
    } catch (er) { setErr("Falha ao enviar o arquivo."); }
    finally { setEnviando(false); }
  };

  const limpar = () => { setForm(vazio); setEditId(null); setErr(""); };

  const salvar = () => {
    const documento = form.nome.trim(), link = form.link.trim(), empresa = form.empresa || "";
    const nome = nomeComEmpresa(documento, empresa);
    if (!documento) { setErr("Informe o nome do documento."); return; }
    if (!editId && docs.some(d => (empresaDe(d) || "") === empresa && baseDe(d) === docBase(documento))) { setErr(`Já existe "${nome}" no acervo — edite o existente.`); return; }
    if (link && !linkValido(link)) { setErr("O link é opcional, mas se informado precisa ser uma URL completa (https://…)."); return; }
    if (form.envioAutomatico && !form.arquivo && !link) { setErr("Para envio automático, anexe o arquivo ou informe o link."); return; }
    const doc = {
      ...(editId ? docs.find(d => d.id === editId) : {}),
      id: editId || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nome, documento, empresa, descricao: form.descricao.trim(), link, arquivo: form.arquivo, envioAutomatico: !!form.envioAutomatico,
      // campos do formato antigo, mantidos para compatibilidade (url = arquivo ou link)
      tipo: form.arquivo ? "arquivo" : "link", url: form.arquivo ? form.arquivo.url : link,
      arquivoNome: form.arquivo ? form.arquivo.name : "", arquivoType: form.arquivo ? form.arquivo.type || "" : "",
    };
    if (editId) { onUpdate(doc); toast(`Documento "${nome}" atualizado.`); }
    else { onAdd(doc); toast(`Documento "${nome}" adicionado ao acervo.`); }
    limpar();
  };

  const editar = (d) => {
    const p = acervoPartes(d);
    const emp = empresaDe(d) || "";
    setForm({ nome: d.documento || (emp ? nomeSemEmpresa(d.nome) : d.nome || ""), empresa: emp, descricao: d.descricao || "", link: p.link, arquivo: p.arquivo, envioAutomatico: !!d.envioAutomatico });
    setEditId(d.id); setErr("");
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const alternarAuto = (d) => {
    const p = acervoPartes(d);
    if (!d.envioAutomatico && !p.arquivo && !linkValido(p.link)) { toast("Anexe o arquivo ou um link antes de ativar o envio automático."); return; }
    onUpdate({ ...d, envioAutomatico: !d.envioAutomatico });
    toast(!d.envioAutomatico ? `"${d.nome}" agora é enviado automaticamente.` : `"${d.nome}" passa a ser enviado pela equipe.`);
  };

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold" style={{ color: C.text }}>Acervo de documentos para cadastro</h1>
      <p className="text-sm mb-4" style={{ color: C.muted }}>
        Documentos que o solicitante pode pedir no cadastro. Basta o arquivo — o link do Drive é opcional. Informe a <b style={{ color: C.text }}>empresa</b> (BB Indústria ou Go Comércio): o solicitante recebe só a versão da empresa que se aplica a ele (isento de IE ou Gift → Go; com IE → BB). Os marcados com <b style={{ color: C.text }}>envio automático</b> ficam disponíveis para download assim que o solicitante envia a solicitação; os demais a equipe envia depois da análise.
      </p>

      <div ref={formRef} />
      <Card className="p-5 mb-4" style={editId ? { borderColor: C.coral } : undefined}>
        <h2 className="font-bold mb-3" style={{ color: C.text }}>{editId ? "Editar documento" : "Adicionar documento"}</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Documento (sem o nome da empresa, ex.: Cartão CNPJ)" value={form.nome} onChange={setCampo("nome")} />
          <div>
            <label className="text-xs font-semibold" style={{ color: C.muted }}>Empresa gocase</label>
            <select value={form.empresa} onChange={setCampo("empresa")} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm bg-white" style={{ borderColor: C.line }}>
              <option value="bb">BB Indústria</option>
              <option value="go">Go Comércio</option>
              <option value="">Nenhuma (vale para as duas)</option>
            </select>
          </div>
          <Field label="Descrição (opcional)" value={form.descricao} onChange={setCampo("descricao")} full />
        </div>
        {form.nome.trim() && (
          <p className="text-[11px] mt-2" style={{ color: C.muted }}>
            Nome no acervo: <b style={{ color: C.text }}>{nomeComEmpresa(form.nome.trim(), form.empresa)}</b>
            {form.empresa && " — forma par com o mesmo documento da outra empresa."}
          </p>
        )}

        <div className="mt-4">
          <div className="text-xs font-semibold mb-1" style={{ color: C.muted }}>Arquivo</div>
          <input ref={fileRef} type="file" className="hidden" onChange={onFile} accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" />
          {form.arquivo ? (
            <div className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm" style={{ borderColor: C.line }}>
              <FileIcon size={15} style={{ color: C.coral }} />
              <span className="flex-1 truncate" style={{ color: C.text }}>{form.arquivo.name || "arquivo"}</span>
              <button onClick={() => abrirDoc({ ...form.arquivo, nome: form.arquivo.name }, toast)} className="text-xs font-semibold" style={{ color: C.coral }}>abrir</button>
              <button onClick={() => fileRef.current?.click()} className="text-xs font-semibold" style={{ color: C.muted }}>trocar</button>
              <button onClick={() => setForm(s => ({ ...s, arquivo: null }))} className="text-xs font-semibold" style={{ color: C.danger }}>remover</button>
            </div>
          ) : (
            <button onClick={() => !enviando && fileRef.current?.click()} className="w-full rounded-xl border-2 border-dashed p-4 text-sm" style={{ borderColor: C.line, color: C.muted }}>
              {enviando ? <Loader2 size={16} className="inline mr-1 animate-spin" style={{ color: C.coral }} /> : <Paperclip size={16} className="inline mr-1" style={{ color: C.coral }} />}
              {enviando ? "Enviando arquivo…" : "Clique para selecionar um arquivo (PDF, imagem, Word ou Excel — até 10 MB)"}
            </button>
          )}
        </div>

        <div className="mt-4">
          <Field label="Link do Drive (opcional)" value={form.link} onChange={setCampo("link")} full />
          <p className="text-[11px] mt-1" style={{ color: C.muted }}>Se houver link, o solicitante recebe o link e o arquivo. Útil quando o arquivo muda com frequência no Drive.</p>
        </div>

        <label className="mt-4 flex items-start gap-2 text-sm cursor-pointer" style={{ color: C.text }}>
          <input type="checkbox" checked={form.envioAutomatico} onChange={e => setForm(s => ({ ...s, envioAutomatico: e.target.checked }))}
            className="w-4 h-4 mt-0.5" style={{ accentColor: C.coral }} />
          <span>
            <b>Envio automático</b>
            <span className="block text-xs" style={{ color: C.muted }}>Liberar para download assim que o solicitante pedir, sem análise. Use só para documentos que podem ser compartilhados com qualquer solicitante (ex.: Cartão CNPJ, Alvará).</span>
          </span>
        </label>
        {form.envioAutomatico && !temConteudo && <div className="text-xs mt-2 font-semibold" style={{ color: C.yellow }}>Anexe o arquivo ou informe o link para o envio automático funcionar.</div>}

        {err && <div className="text-xs mt-3 font-semibold" style={{ color: C.danger }}>{err}</div>}
        <div className="mt-4 flex gap-2">
          <Btn icon={editId ? Save : Plus} onClick={salvar}>{editId ? "Salvar alterações" : "Adicionar ao acervo"}</Btn>
          {editId && <Btn variant="outline" color={C.muted} onClick={limpar}>Cancelar</Btn>}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-bold mb-3" style={{ color: C.text }}>Documentos no acervo ({docs.length})</h2>
        {docs.length > 4 && (
          <div className="relative mb-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }} />
            <input value={buscaDoc} onChange={e => setBuscaDoc(e.target.value)} placeholder="Buscar documento pelo nome ou descrição…"
              className="w-full rounded-xl border py-2 pl-9 pr-3 text-sm outline-none bg-white" style={{ borderColor: C.line }} />
          </div>
        )}
        {docs.length === 0 ? (
          <p className="text-sm" style={{ color: C.muted }}>Nenhum documento no acervo ainda. Adicione acima.</p>
        ) : docsFiltrados.length === 0 ? (
          <p className="text-sm" style={{ color: C.muted }}>Nenhum documento encontrado para "{buscaDoc.trim()}".</p>
        ) : (
          <div className="space-y-2">
            {docsPaginados.map(d => {
              const p = acervoPartes(d);
              const linkOk = p.link && linkValido(p.link);
              const vazioDoc = !p.arquivo && !linkOk;
              return (
                <div key={d.id} className="flex items-center gap-3 rounded-xl border px-3 py-3" style={{ borderColor: editId === d.id ? C.coral : C.line }}>
                  <span className="rounded-lg p-2 shrink-0" style={{ background: C.coralSoft, color: C.coral }}><FileIcon size={16} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ color: C.text }}>{d.nome}</div>
                    {d.descricao && <div className="text-xs truncate" style={{ color: C.muted }}>{d.descricao}</div>}
                    <div className="text-[11px] mt-0.5 flex items-center gap-2 flex-wrap">
                      {p.arquivo && (
                        <button onClick={() => abrirDoc({ ...p.arquivo, nome: p.arquivo.name || d.nome }, toast)} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: C.coral }}>
                          <Paperclip size={11} /> {p.arquivo.name || "arquivo"}
                        </button>
                      )}
                      {linkOk && (
                        <button onClick={() => abrirDoc(p.link, toast)} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: C.coral }}>
                          <ExternalLink size={11} /> link do Drive
                        </button>
                      )}
                      {p.link && !linkOk && <span className="font-semibold" style={{ color: C.yellow }}>⚠ link inválido (opcional) — edite ou remova</span>}
                      {vazioDoc && <span className="font-semibold" style={{ color: C.muted }}>sem arquivo — a equipe envia manualmente</span>}
                      {(() => {
                        const emp = empresaDe(d), outra = emp === "bb" ? "go" : emp === "go" ? "bb" : null;
                        if (!outra) return null;
                        const temPar = docs.some(o => o.id !== d.id && empresaDe(o) === outra && baseDe(o) === baseDe(d));
                        return temPar
                          ? <span className="font-semibold" style={{ color: C.green }}>✓ par {EMPRESA_NOME[outra]}</span>
                          : <button onClick={() => { setForm({ ...vazio, nome: d.documento || nomeSemEmpresa(d.nome), empresa: outra, descricao: "" }); setEditId(null); setErr(""); setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0); }}
                              className="font-semibold hover:underline" style={{ color: C.yellow }}>+ criar versão {EMPRESA_NOME[outra]}</button>;
                      })()}
                    </div>
                  </div>
                  <button onClick={() => alternarAuto(d)} title={d.envioAutomatico ? "Envio automático ativo (clique para desativar)" : "Envio pela equipe (clique para ativar o envio automático)"}
                    className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap"
                    style={d.envioAutomatico ? { background: C.green + "22", color: C.green, border: `1px solid ${C.green}55` } : { background: C.bg, color: C.muted, border: `1px solid ${C.line}` }}>
                    {d.envioAutomatico ? "Envio automático" : "Envio pela equipe"}
                  </button>
                  <button onClick={() => editar(d)} title="Editar" className="shrink-0 rounded-lg p-2 hover:bg-gray-50" style={{ color: C.muted }}><Pencil size={16} /></button>
                  <button onClick={() => { if (window.confirm(`Excluir "${d.nome}" do acervo?`)) { onRemove(d.id); if (editId === d.id) limpar(); } }} title="Excluir" className="shrink-0 rounded-lg p-2 hover:bg-gray-50" style={{ color: C.danger }}><X size={16} /></button>
                </div>
              );
            })}
          </div>
        )}
        <LoadMore shown={docsPaginados.length} total={docsFiltrados.length} onMore={maisDocs} />
      </Card>
    </div>
  );
}

/* ===================== Root ===================== */
/* Dois acessos no mesmo app:
   - Público (sem login): formulário de solicitação de cadastro + consulta de status.
   - Equipe (login e senha validados no servidor): portal interno com dados,
     dashboard e relatórios. A sessão é um cookie HttpOnly emitido pelo worker. */
export default function App() {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [publicView, setPublicView] = useState("form"); // form | status | login
  const portal = "interno";
  const [view, setView] = useState("dash");
  const [selId, setSelId] = useState(null);
  const [modal, setModal] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [config, setConfig] = useState(CONFIG_PADRAO);
  const [goserviceId, setGoserviceId] = useState(null); // chamado com o modal do GoService aberto
  const [acervo, setAcervo] = useState(DEFAULT_ACERVO);
  const [publicAcervo, setPublicAcervo] = useState([]);
  const [toastMsg, setToastMsg] = useState(null);
  // Tema: "light" | "dark" | "auto" (auto = escuro das 18h às 6h). Preferência persistida.
  const [themePref, setThemePref] = useState(() => { try { return localStorage.getItem("gocase_theme") || "dark"; } catch (e) { return "dark"; } });
  const [, forceTick] = useState(0);
  const resolvedTheme = resolveTheme(themePref);
  applyPalette(resolvedTheme); // aplica antes do render dos filhos
  useEffect(() => { try { document.documentElement.setAttribute("data-theme", resolvedTheme); } catch (e) { } }, [resolvedTheme]);
  useEffect(() => {
    if (themePref !== "auto") return;
    const t = setInterval(() => forceTick(n => n + 1), 5 * 60 * 1000); // reavalia o horário no modo automático
    return () => clearInterval(t);
  }, [themePref]);
  const cycleTheme = () => {
    const next = themePref === "light" ? "dark" : themePref === "dark" ? "auto" : "light";
    setThemePref(next);
    try { localStorage.setItem("gocase_theme", next); } catch (e) { }
  };

  // Hidrata o portal interno (só depois do login — o servidor exige sessão da equipe).
  // Na primeira execução (base vazia) semeia templates e acervo padrão.
  // Avisos na tela: o que já foi visto (para só avisar do que é novo) e se este navegador os ligou.
  const baseVistos = useRef({ reqs: new Set(), msgs: new Set(), pronto: false });
  const [avisoTelaAtivo, setAvisoTelaAtivo] = useState(() => avisoTelaLigado() && avisoTelaPermissao() === "granted");
  const avisarNaTela = useRef(() => { });
  const loadInternalData = async () => {
    const data = await db.bootstrap();
    if (!data) return false;
    setUsers(Array.isArray(data.users) ? data.users : []);
    if (Array.isArray(data.requests)) {
      const lista = db.comPendentes(data.requests).filter(r => r.tipo === "Cadastro");
      novidadesDosChamados(lista, baseVistos.current); // só registra o que já existe
      setRequests(lista);
    }
    if (Array.isArray(data.notifications)) setNotifications(data.notifications);
    if (data.templates && typeof data.templates === "object") setTemplates({ ...DEFAULT_TEMPLATES, ...data.templates });
    else db.saveTemplates(DEFAULT_TEMPLATES);
    if (data.config && typeof data.config === "object") setConfig({ ...CONFIG_PADRAO, ...data.config });
    if (Array.isArray(data.acervo) && data.acervo.length) setAcervo(data.acervo);
    else { await Promise.all(DEFAULT_ACERVO.map(d => db.saveAcervoDoc(d))); setAcervo(DEFAULT_ACERVO); }
    return true;
  };

  // Portal interno: busca novidades a cada 20 s — mensagens que o solicitante manda pelo chat
  // (e cadastros novos) aparecem sem recarregar a página e, com os avisos na tela ligados,
  // viram notificação do sistema mesmo com a aba em segundo plano. Sem os avisos, a busca
  // pausa com a aba escondida. (Em aba escondida o navegador pode espaçar a busca para ~1 min.)
  useEffect(() => {
    if (!currentUser) return;
    const t = setInterval(async () => {
      if (document.hidden && !avisoTelaAtivo) return;
      const data = await db.bootstrap();
      if (!data) return;
      if (Array.isArray(data.requests)) {
        const lista = db.comPendentes(data.requests).filter(r => r.tipo === "Cadastro");
        const novidades = novidadesDosChamados(lista, baseVistos.current);
        setRequests(lista);
        avisarNaTela.current(novidades);
      }
      if (Array.isArray(data.notifications)) setNotifications(data.notifications);
    }, 20000);
    return () => clearInterval(t);
  }, [currentUser, avisoTelaAtivo]);

  // Sessão da equipe expirou com a tela aberta: login por cima da tela; depois regrava o pendente.
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  useEffect(() => {
    _aoSessaoExpirada = () => { if (currentUser) setSessaoExpirada(true); };
    return () => { _aoSessaoExpirada = null; };
  }, [currentUser]);
  const renovarSessao = async (u) => {
    setCurrentUser(u);
    setSessaoExpirada(false);
    const { gravados, faltam } = await db.gravarPendentes();
    await loadInternalData();
    toast(faltam ? `Sessão renovada, mas ${faltam} chamado(s) ainda não foram salvos — tente de novo.`
      : gravados ? `Sessão renovada — ${gravados} chamado(s) salvos.` : "Sessão renovada.");
  };

  // Ao abrir: descobre se já há sessão válida da equipe; senão mostra o formulário público.
  useEffect(() => {
    let alive = true;
    (async () => {
      db.publicAcervo().then(a => { if (alive) setPublicAcervo(a); });
      const u = await db.me();
      if (!alive) return;
      if (u) { setCurrentUser(u); await loadInternalData(); }
      if (alive) setAuthChecked(true);
    })();
    return () => { alive = false; };
  }, []);

  // Persistência por entidade — cada registro é salvo individualmente no env.DB.
  const saveTemplates = (next) => { setTemplates(next); db.saveTemplates(next); };
  const saveConfig = async (next) => { const ok = await db.saveConfig(next); if (ok) setConfig(c => ({ ...next, slackConfigurado: c.slackConfigurado })); return ok; };
  const addAcervoDoc = (doc) => { setAcervo(a => [...a, doc]); db.saveAcervoDoc(doc); };
  const updateAcervoDoc = (doc) => { setAcervo(a => a.map(d => d.id === doc.id ? doc : d)); db.saveAcervoDoc(doc); };
  const removeAcervoDoc = (id) => { setAcervo(a => a.filter(d => d.id !== id)); db.removeAcervoDoc(id); };

  const addUser = async (u) => {
    const res = await db.saveUser(u);
    if (res.ok) setUsers(list => [...list.filter(x => x.email !== u.email), res.user]);
    return res;
  };
  const updateUser = (email, changes) => {
    setUsers(list => list.map(x => x.email === email ? { ...x, ...stripPw(changes) } : x));
    db.updateUser(email, changes);
  };
  const removeUser = (email) => { setUsers(list => list.filter(x => x.email !== email)); db.removeUser(email); };

  const toast = (m) => { setToastMsg(m); setTimeout(() => setToastMsg(null), 2600); };
  const nav = (v, id = null) => { setView(v); if (id) setSelId(id); setNotifOpen(false); };
  // Aviso de novidade: com a tela à vista só um aviso rápido; com o navegador em segundo plano,
  // notificação do sistema (clicar abre o chamado). Mais de 3 de uma vez viram um resumo.
  avisarNaTela.current = (novidades) => {
    if (!novidades.length || !avisoTelaAtivo) return;
    if (!document.hidden && document.hasFocus()) { toast(novidades.length === 1 ? novidades[0].titulo : `${novidades.length} novidades nos cadastros`); return; }
    if (novidades.length > 3) {
      mostrarAvisoTela({ titulo: `${novidades.length} novidades nos cadastros`, corpo: novidades.slice(0, 3).map(n => n.titulo).join("\n"), tag: "gcf-resumo", aoClicar: () => nav("lista-cad") });
      return;
    }
    novidades.forEach(n => mostrarAvisoTela({ titulo: n.titulo, corpo: n.corpo, tag: n.tag, aoClicar: () => nav("detalhe", n.id) }));
  };
  const ativarAvisoTela = async () => {
    if (!avisoTelaSuportado()) { toast("Este navegador não mostra avisos na tela."); return; }
    let perm = window.Notification.permission;
    if (perm === "default") { try { perm = await window.Notification.requestPermission(); } catch (e) { perm = "denied"; } }
    if (perm === "granted") {
      definirAvisoTela(true); setAvisoTelaAtivo(true);
      mostrarAvisoTela({ titulo: "Avisos na tela ativados", corpo: "Você será avisado de cadastros novos e de mensagens dos solicitantes.", tag: "gcf-teste" });
    } else {
      definirAvisoTela(false); setAvisoTelaAtivo(false);
      toast(perm === "denied" ? "O navegador bloqueou os avisos. Libere no cadeado, ao lado do endereço do site." : "Permissão não concedida.");
    }
  };
  const desativarAvisoTela = () => { definirAvisoTela(false); setAvisoTelaAtivo(false); toast("Avisos na tela desativados neste computador."); };
  const testarAvisoTela = () => mostrarAvisoTela({ titulo: "Teste de aviso", corpo: "Assim aparece uma novidade nos cadastros.", tag: "gcf-teste", aoClicar: () => nav("lista-cad") });
  const selected = requests.find(r => r.id === selId);

  const onLogin = async (u) => {
    setCurrentUser(u);
    setView("dash");
    await loadInternalData();
  };
  const logout = async () => {
    await db.logout();
    setCurrentUser(null); setPublicView("form"); setView("dash");
    setRequests([]); setNotifications([]); setUsers([]);
    baseVistos.current = { reqs: new Set(), msgs: new Set(), pronto: false };
  };

  const pushNotif = (n) => {
    const notif = { id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, ts: Date.now(), read: false, ...n };
    setNotifications(list => [notif, ...list]);
    db.saveNotification(notif);
  };

  // Muda o status de uma solicitação (modal de ação ou arrastando o card no quadro).
  const confirmModal = (status, obs, reqId = selId) => {
    const req = requests.find(r => r.id === reqId);
    const now = Date.now();
    const nowStr = new Date(now).toLocaleString("pt-BR");
    const isFinal = ["CONCLUIDA", "NEGADA"].includes(status);
    const SETOR_LABEL = { JURIDICO: "Setor Jurídico", FISCAL: "Setor Fiscal", FINANCEIRO: "Setor Financeiro" };
    const isSetorial = status in SETOR_LABEL;

    // Texto do movimento na timeline
    const moveText = isSetorial
      ? `Documentação submetida ao ${SETOR_LABEL[status]} para análise.${obs ? ` Observação: ${obs}` : ""}`
      : status === "AGUARDANDO" ? `Aguardando devolutiva do solicitante.${obs ? ` Detalhe: ${obs}` : ""}`
      : status === "RECADASTRO" ? `Recadastro aberto — novo ciclo de análise com prazo até ${fmtDataBR(new Date(now + (config.slaDias || 7) * 86400000))}.${obs ? ` Motivo: ${obs}` : ""}`
      : status === "CONCLUIDA"  ? "Processo concluído e solicitante comunicado."
      : `Status atualizado para ${STATUS[status]?.label || status}.`;

    const mover = { status, actor: "user", who: currentUser?.name || "Equipe gocase", ts: now, text: moveText };

    if (req) {
      const updated = {
        ...req,
        status,
        ultimaAtualiz: nowStr,
        ultimaAtualizTs: now,
        finalizadoTs: isFinal ? now : undefined,
        resp: req.resp === "—" ? (currentUser?.name || "Equipe gocase") : req.resp,
        ...(req.resp === "—" && !req.atribTs ? { atribTs: now } : {}),
        movimentos: [...(req.movimentos || []), mover],
        // Recadastro = novo ciclo: o SLA recomeça hoje com o prazo padrão atual.
        ...(status === "RECADASTRO" ? { cicloTs: now, slaDias: config.slaDias || 7, prazo: fmtDataBR(new Date(now + (config.slaDias || 7) * 86400000)), prazoTs: undefined } : {}),
      };
      setRequests(rs => rs.map(r => r.id === reqId ? updated : r));
      db.saveRequest(updated);
    }

    setModal(null);
    toast(`Solicitação atualizada para "${STATUS[status]?.label || status}".`);

    if (req) {
      const cor = STATUS[status]?.color || C.muted;
      const msgCliente = isSetorial
        ? `Sua solicitação ${req.id} foi encaminhada ao ${SETOR_LABEL[status]} para análise. Em breve você receberá um retorno.`
        : `Sua solicitação ${req.id} foi atualizada para "${STATUS[status]?.label || status}".`;
      // E-mail ao fornecedor (efetivo quando NOTIFY_API estiver configurado)
      const corpo = renderTemplate(templates[status], { id: req.id, cliente: req.parceiro, status: STATUS[status]?.label || status }) || msgCliente;
      notifyEmail({ to: req.email, clientName: req.parceiro, requestId: req.id, status: STATUS[status]?.label || status, message: corpo });
      const msgInterna = isSetorial
        ? `${req.id} submetida ao ${SETOR_LABEL[status]} por ${currentUser?.name || "Equipe gocase"}.`
        : `${req.id} atualizada para "${STATUS[status]?.label}" por ${currentUser?.name || "Equipe gocase"}.`;
      pushNotif({ message: msgInterna, requestId: req.id, color: cor, audience: "interno" });
      if (status === "JURIDICO") setGoserviceId(req.id);
    }
  };
  // Registra no chamado que o formulário do jurídico foi preparado no GoService (o envio é
  // feito por quem confere o formulário lá).
  const registrarGoService = (reqId, info) => {
    const req = requests.find(x => x.id === reqId);
    if (!req) return;
    const now = Date.now();
    const quem = currentUser?.name || "Equipe gocase";
    const updated = {
      ...req, goserviceJuridico: { preparadoTs: now, por: quem, ...info },
      ultimaAtualiz: new Date(now).toLocaleString("pt-BR"), ultimaAtualizTs: now,
      movimentos: [...(req.movimentos || []), { status: req.status, actor: "user", who: quem, ts: now, text: "Chamado jurídico preenchido no GoService (formulário Jurídico – Contratos) para conferência e envio." }],
    };
    setRequests(rs => rs.map(x => (x.id === reqId ? updated : x)));
    db.saveRequest(updated);
  };

  // Envio manual de um documento do acervo ao fornecedor (ou de um arquivo anexado no chamado).
  // O fornecedor baixa em "Acompanhar solicitação"; o token de entrega é criado no 1º envio.
  const novoTokenEntrega = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, "0")).join("");
  const atualizarDocEnviado = (reqId, docId, mudar, texto) => {
    const req = requests.find(r => r.id === reqId);
    if (!req) return;
    const now = Date.now();
    const docsEnviados = (req.docsEnviados || []).map(d => d.docId === docId ? mudar(d) : d);
    const item = docsEnviados.find(d => d.docId === docId);
    const updated = {
      ...req, docsEnviados, entregaToken: req.entregaToken || novoTokenEntrega(),
      ultimaAtualiz: new Date(now).toLocaleString("pt-BR"), ultimaAtualizTs: now,
      movimentos: [...(req.movimentos || []), { status: req.status, actor: "user", who: currentUser?.name || "Equipe gocase", ts: now, text: texto(item) }],
    };
    setRequests(rs => rs.map(r => r.id === reqId ? updated : r));
    db.saveRequest(updated);
    return item;
  };
  const liberarDoc = async (reqId, docId, arquivo) => {
    const item = atualizarDocEnviado(reqId, docId,
      d => ({ ...d, liberado: true, liberadoTs: Date.now(), liberadoPor: currentUser?.name || "Equipe gocase", ...(arquivo ? { arquivoEnviado: arquivo } : {}) }),
      d => `Documento "${d.nome}" enviado ao solicitante${arquivo ? ` (arquivo ${arquivo.name})` : ""}.`);
    if (item) toast(`"${item.nome}" liberado — o solicitante baixa em Acompanhar solicitação.`);
  };
  const cancelarEnvio = (reqId, docId) => {
    const item = atualizarDocEnviado(reqId, docId,
      ({ liberado, liberadoTs, liberadoPor, arquivoEnviado, ...d }) => d,
      d => `Envio do documento "${d.nome}" cancelado.`);
    if (item) toast(`Envio de "${item.nome}" cancelado.`);
  };

  // Arrastar um card para outra coluna do quadro: status que pedem informação abrem o
  // modal da ação correspondente; os demais mudam direto.
  const MODAL_DO_STATUS = { AGUARDANDO: "ajuste", CONCLUIDA: "concluir", JURIDICO: "juridico", FISCAL: "fiscal", FINANCEIRO: "financeiro", RECADASTRO: "recadastro" };
  const moverStatus = (reqId, status) => {
    const req = requests.find(r => r.id === reqId);
    if (!req || req.status === status) return;
    setSelId(reqId);
    if (MODAL_DO_STATUS[status]) setModal(MODAL_DO_STATUS[status]);
    else confirmModal(status, "", reqId);
  };

  const Fonts = () => <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap');
    *{font-family:Poppins,system-ui,sans-serif}
    html{transition:background-color .2s ease}
    [data-theme="dark"] body{background:#0A1220}
    [data-theme="dark"] .bg-white{background-color:#121D38 !important}
    [data-theme="dark"] .bg-gray-50{background-color:#1B2947 !important}
    [data-theme="dark"] .hover\\:bg-gray-50:hover{background-color:#22304D !important}
    [data-theme="dark"] .bg-gray-100{background-color:#1B2947 !important}
    [data-theme="dark"] input,[data-theme="dark"] textarea,[data-theme="dark"] select{color:#F2F5FB}
    [data-theme="dark"] input::placeholder,[data-theme="dark"] textarea::placeholder{color:#93A1C2}
    [data-theme="dark"] select option{color:#1E1E29;background:#fff}
  `}</style>;

  const Toast = () => toastMsg && (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg flex items-center gap-2" style={{ background: C.ink }}>
      <CheckCircle2 size={16} style={{ color: C.green }} /> {toastMsg}
    </div>
  );

  if (!authChecked) return (
    <><Fonts />
      <div className="min-h-screen flex items-center justify-center gap-2" style={{ background: C.page }}>
        <Loader2 className="animate-spin" size={20} style={{ color: C.coral }} />
        <span className="text-sm" style={{ color: C.muted }}>Carregando…</span>
      </div>
    </>
  );

  // Acesso aberto: qualquer pessoa solicita cadastro (só o CNPJ é obrigatório).
  if (!currentUser) return (
    <><Fonts />
      {publicView === "login"
        ? <Login onLogin={onLogin} goBack={() => setPublicView("form")} />
        : (
          <PublicShell view={publicView} setView={setPublicView} themePref={themePref} onCycleTheme={cycleTheme}>
            {publicView === "status"
              ? <ConsultaStatus />
              : <ExtNovaCad toast={toast} acervo={publicAcervo} goStatus={() => setPublicView("status")} />}
          </PublicShell>
        )}
      <DocViewer />
      <Toast />
    </>
  );

  let screen;
  const sendChatMsg = (reqId, msg) => {
    const req = requests.find(r => r.id === reqId);
    if (req) {
      const updated = { ...req, chat: [...(req.chat || []), msg], ultimaAtualiz: new Date().toLocaleString("pt-BR"), ultimaAtualizTs: msg.ts };
      setRequests(rs => rs.map(r => r.id === reqId ? updated : r));
      db.saveRequest(updated);
      pushNotif({ message: `${currentUser?.name || "Equipe"} respondeu no chat do chamado ${reqId}: "${(msg.texto || "").slice(0, 60)}…"`, requestId: reqId, color: C.cyan, audience: "interno" });
    }
  };
  const reopenRequest = () => { };
  // A equipe edita/exclui só as próprias mensagens (o ChatPanel só oferece nelas); alteradoTs faz
  // a versão nova prevalecer na mescla do servidor. Excluir não apaga: vira "Mensagem apagada".
  const alterarChatMsg = (reqId, msgId, mudar) => {
    const req = requests.find(x => x.id === reqId);
    if (!req) return false;
    const now = Date.now();
    const updated = { ...req, chat: (req.chat || []).map(m => (m.id === msgId ? { ...mudar(m, now), alteradoTs: now } : m)) };
    setRequests(rs => rs.map(x => (x.id === reqId ? updated : x)));
    db.saveRequest(updated);
    return true;
  };
  const editChatMsg = (reqId, msgId, texto) => alterarChatMsg(reqId, msgId, (m, now) => ({ ...m, texto, editadaTs: now }));
  const deleteChatMsg = (reqId, msgId) => alterarChatMsg(reqId, msgId, (m, now) => ({ ...m, texto: "", arquivos: [], excluida: true, excluidaTs: now }));

  if (view === "detalhe") screen = <Detalhe r={selected} back={() => nav("lista-cad")} interno openModal={setModal} currentUser={currentUser} onSendMsg={sendChatMsg} onReopenRequest={reopenRequest} onEditMsg={editChatMsg} onDeleteMsg={deleteChatMsg} acervo={acervo} onLiberarDoc={liberarDoc} onCancelarEnvio={cancelarEnvio} toast={toast} onAbrirGoService={() => setGoserviceId(selected.id)} onMudarStatus={moverStatus} />;
  else if (view === "cliente") screen = <ClienteDetalhe nome={selId} requests={requests} users={users} nav={nav} />;
  else {
    screen = { dash: <IntDash nav={nav} requests={requests} />, "lista-cad": <IntLista nav={nav} requests={requests} tipo="Cadastro" titulo="Solicitações de Cadastro" onMoverStatus={moverStatus} />, clientes: <Clientes requests={requests} users={users} nav={nav} />, acervo: (["ADMIN", "GESTOR"].includes(currentUser?.role) ? <AcervoDocs acervo={acervo} onAdd={addAcervoDoc} onUpdate={updateAcervoDoc} onRemove={removeAcervoDoc} toast={toast} /> : <IntDash nav={nav} requests={requests} />), usuarios: <Usuarios toast={toast} users={users} currentUser={currentUser} onAddUser={addUser} onUpdateUser={updateUser} onDeleteUser={removeUser} />, relatorios: <Relatorios toast={toast} requests={requests} />, config: <Config toast={toast} templates={templates} onSaveTemplates={saveTemplates} config={config} onSaveConfig={saveConfig} podeEditarRegras={["ADMIN", "GESTOR"].includes(currentUser?.role)} avisoTela={{ suportado: avisoTelaSuportado(), permissao: avisoTelaPermissao(), ligado: avisoTelaAtivo, ativar: ativarAvisoTela, desativar: desativarAvisoTela, testar: testarAvisoTela }} />, conta: <MinhaConta toast={toast} user={currentUser} /> }[view];
  }

  const visibleNotifs = notifications.filter(n => n.audience === "interno");
  const badge = visibleNotifs.filter(n => !n.read).length;
  const openNotifs = () => {
    const ids = visibleNotifs.filter(n => !n.read).map(n => n.id);
    if (!ids.length) return;
    const set = new Set(ids);
    setNotifications(list => list.map(n => set.has(n.id) ? { ...n, read: true } : n));
    db.markNotifsRead(ids);
  };

  return (
    <>
      <Fonts />
      <Shell portal={portal} view={view} nav={nav} onLogout={logout} notifOpen={notifOpen} setNotifOpen={setNotifOpen} user={currentUser} notifs={visibleNotifs} badge={badge} onOpenNotifs={openNotifs} themePref={themePref} onCycleTheme={cycleTheme} requests={requests}>
        {screen}
      </Shell>
      {modal && <Modal kind={modal} onConfirm={confirmModal} onClose={() => setModal(null)} />}
      {sessaoExpirada && currentUser && <SessaoExpirada email={currentUser.email} onRenovado={renovarSessao} onSair={() => { setSessaoExpirada(false); logout(); }} />}
      {goserviceId && requests.some(x => x.id === goserviceId) && <ChamadoJuridicoGoService r={requests.find(x => x.id === goserviceId)} acervo={acervo} currentUser={currentUser} toast={toast} onPreparado={registrarGoService} onClose={() => setGoserviceId(null)} />}
      <DocViewer />
      <Toast />
    </>
  );
}
