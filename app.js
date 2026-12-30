{
const C = window.VAR_CONFIG;
const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
  auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
});

const NOMES = { gol: "Gol / não gol", pen: "Pênalti / não pênalti", ver: "Cartão vermelho", id: "Erro de identificação" };
const HASH = { gol: "gol", pen: "penalti", ver: "vermelho", id: "identidade" };
const PAG = 40;
const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = d => String(d).split("-").reverse().join("/");
const sem = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const play = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9.5-5.5z" fill="currentColor"/></svg>';
const dataHora = t => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

let dados = [], atual = null, mostrar = PAG, meuEmail = "", souAdmin = false, rodada = 0, videosCarregados = false;

function tela(qual) {
  $("carregando").hidden = qual !== "carregando";
  $("tela-login").hidden = qual !== "login";
  $("tela-pedido").hidden = qual !== "pedido";
  $("app").hidden = qual !== "app";
}

/* ---------- Login ---------- */
{
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
  const erro = q.get("error_description") || h.get("error_description") || q.get("error") || h.get("error");
  if (erro) {
    $("msg-login").textContent = "O login não terminou: " + erro.replace(/\+/g, " ") + ". Toque em Entrar com Google de novo.";
    history.replaceState(null, "", location.pathname);
  }
}
$("entrar").addEventListener("click", async () => {
  $("msg-login").textContent = "Abrindo o Google…";
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } }
  });
  if (error) $("msg-login").textContent = "Não foi possível abrir o login do Google: " + error.message;
});
for (const id of ["sair", "sair2"]) $(id).addEventListener("click", async () => { await sb.auth.signOut(); });

async function iniciar() {
  const minha = ++rodada;
  tela("carregando");
  const { data: { session } } = await sb.auth.getSession();
  if (minha !== rodada) return;
  if (!session) { tela("login"); return; }
  const provs = session.user.app_metadata?.providers || [session.user.app_metadata?.provider];
  meuEmail = (session.user.email || "").toLowerCase();
  if (!provs.includes("google")) {
    $("pedido-email").textContent = meuEmail || "uma conta sem e-mail";
    $("pedido-titulo").textContent = "Entre com uma conta Google";
    $("pedido-texto").textContent = "Esta página só aceita login pelo Google. Saia e entre de novo com o seu Gmail.";
    $("pedir").hidden = true;
    tela("pedido");
    return;
  }
  // quem é administrador é decidido pelo banco, sem e-mail nenhum no código do site
  const adm = await sb.rpc("var_is_admin");
  if (minha !== rodada) return;
  souAdmin = adm.data === true;
  let status = souAdmin ? "liberado" : null;
  if (!souAdmin) {
    const { data, error } = await sb.from("var_acesso").select("status").eq("email", meuEmail).maybeSingle();
    if (minha !== rodada) return;
    if (error) { mostrarPedido("erro", error.message); return; }
    status = data?.status || null;
  }
  if (status !== "liberado") { mostrarPedido(status); return; }
  $("quem-email").textContent = meuEmail;
  $("aba-acesso").hidden = !souAdmin;
  tela("app");
  if (!videosCarregados) carregarVideos();
  if (souAdmin) carregarAcessos();
  doHash();
}

function mostrarPedido(status, detalhe) {
  $("pedido-email").textContent = meuEmail;
  const p = $("pedir");
  p.hidden = false; p.disabled = false; p.textContent = "Pedir acesso";
  if (status === "pendente") {
    $("pedido-titulo").textContent = "Pedido enviado";
    $("pedido-texto").textContent = "O administrador já recebeu o seu pedido. Assim que ele liberar, esta tela abre sozinha, sem precisar entrar de novo.";
    p.hidden = true;
  } else if (status === "bloqueado") {
    $("pedido-titulo").textContent = "Acesso bloqueado";
    $("pedido-texto").textContent = "O administrador bloqueou o acesso deste Gmail.";
    p.hidden = true;
  } else if (status === "erro") {
    $("pedido-titulo").textContent = "Algo deu errado";
    $("pedido-texto").textContent = "Não consegui verificar o seu acesso (" + detalhe + "). Tente de novo em instantes.";
    p.hidden = true;
  } else {
    $("pedido-titulo").textContent = "Acesso ainda não liberado";
    $("pedido-texto").textContent = "Peça acesso ao administrador. Assim que ele liberar, esta tela abre sozinha, sem precisar entrar de novo.";
  }
  tela("pedido");
}

$("pedir").addEventListener("click", async () => {
  const p = $("pedir");
  p.disabled = true; p.textContent = "Enviando…";
  const { data: { session } } = await sb.auth.getSession();
  const nome = session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || null;
  const { error } = await sb.from("var_acesso").insert({ email: meuEmail, nome, status: "pendente" });
  if (error && error.code !== "23505") {
    p.disabled = false; p.textContent = "Pedir acesso";
    $("pedido-texto").textContent = "Não foi possível enviar o pedido: " + error.message;
    return;
  }
  mostrarPedido("pendente");
});

/* ---------- Vídeos ---------- */
async function carregarVideos() {
  $("conta").textContent = "Carregando vídeos…";
  const todos = [];
  try {
    for (let de = 0; ; de += 1000) {
      const { data, error } = await sb.from("var_videos")
        .select("data,jogo,situacao,decisao,avaliacao,slug,n,cats")
        .order("data", { ascending: false }).order("id", { ascending: true })
        .range(de, de + 999);
      if (error) throw error;
      todos.push(...data);
      $("conta").textContent = "Carregando vídeos… " + todos.length;
      if (data.length < 1000) break;
    }
  } catch (e) {
    $("conta").textContent = "Não foi possível carregar os vídeos: " + (e.message || e);
    return;
  }
  dados = todos.map(v => ({ d: v.data, j: v.jogo, s: v.situacao || "", f: v.decisao || "", a: v.avaliacao || "", u: v.slug, n: v.n || "1", c: v.cats || [] }));
  dados.forEach(v => v.t = sem([v.j, v.s, v.f, v.a, v.d.slice(0, 4)].join(" ")));
  for (const k of Object.keys(NOMES)) $("n-" + k).textContent = dados.filter(v => v.c.includes(k)).length.toLocaleString("pt-BR") + " vídeos";
  const anos = [...new Set(dados.map(v => v.d.slice(0, 4)))].sort().reverse();
  $("ano").innerHTML = '<option value="">Todos os anos</option>' + anos.map(a => `<option value="${esc(a)}">${esc(a)}</option>`).join("");
  videosCarregados = true;
  if (!restaurar()) { render(); doHash(); }
}

/* Ao abrir um lance na mesma aba, guarda onde a pessoa estava para voltar ao mesmo ponto */
const CHAVE = "var_volta";
$("lista").addEventListener("click", e => {
  if (!e.target.closest("a.ver")) return;
  try { sessionStorage.setItem(CHAVE, JSON.stringify({ atual, busca: $("busca").value, ano: $("ano").value, mostrar, y: scrollY })); } catch (err) {}
});
function restaurar() {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(CHAVE) || "null"); sessionStorage.removeItem(CHAVE); } catch (err) { s = null; }
  if (!s || !NOMES[s.atual]) return false;
  $("busca").value = s.busca || "";
  if ([...$("ano").options].some(o => o.value === s.ano)) $("ano").value = s.ano;
  atual = s.atual; mostrar = Math.max(PAG, s.mostrar | 0);
  history.replaceState(null, "", "#" + HASH[atual]);
  render();
  requestAnimationFrame(() => scrollTo(0, s.y || 0));
  return true;
}

function filtrados() {
  if (!atual) return [];
  const q = sem($("busca").value.trim()), a = $("ano").value;
  return dados.filter(v => v.c.includes(atual) && (!a || v.d.startsWith(a)) && (!q || v.t.includes(q)));
}

function render() {
  document.querySelectorAll("#botoes button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.k === atual)));
  const on = !!atual;
  $("filtros").hidden = !on; $("aviso").hidden = !on;
  if (!on) {
    $("titulo").textContent = "Escolha uma situação";
    $("conta").textContent = dados.length ? dados.length.toLocaleString("pt-BR") + " vídeos ao todo, de 2021 a 2026" : $("conta").textContent;
    $("lista").innerHTML = ""; $("mais").hidden = true; $("vazio").hidden = true;
    return;
  }
  const r = filtrados(), vis = r.slice(0, mostrar);
  $("titulo").textContent = NOMES[atual];
  $("conta").textContent = r.length.toLocaleString("pt-BR") + (r.length === 1 ? " vídeo" : " vídeos") + (r.length > vis.length ? " · mostrando " + vis.length : "");
  $("vazio").hidden = r.length > 0 || !videosCarregados;
  $("lista").innerHTML = vis.map(v => `<li>
   <div class="l1"><strong>${esc(fmt(v.d))}</strong>${v.n !== "1" ? `<span>vídeo ${esc(v.n)}</span>` : ""}<span class="sit">${esc(v.s || "Situação não informada")}</span></div>
   <p class="jogo">${esc(v.j)}</p>
   ${v.f ? `<p class="dec"><strong>Decisão:</strong> ${esc(v.f)}</p>` : ""}
   ${v.a ? `<details><summary>${/^Regra/.test(v.a) ? "Regra citada" : "Avaliação da Comissão"}</summary>${esc(v.a)}</details>` : ""}
   <a class="btn btn-verde ver" href="https://www.cbf.com.br/a-cbf/noticias/analise-do-var/a/${encodeURIComponent(v.u)}">${play}Assistir</a>
  </li>`).join("");
  $("mais").hidden = r.length <= vis.length;
  $("mais").textContent = "Mostrar mais " + Math.min(PAG, r.length - vis.length);
}

function escolher(k, rolar) {
  atual = k; mostrar = PAG;
  if (k && location.hash !== "#" + HASH[k]) history.replaceState(null, "", "#" + HASH[k]);
  abrirAba("videos");
  render();
  if (rolar) $("painel-videos").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
}
function doHash() {
  const h = location.hash.slice(1);
  if (h === "acesso" && souAdmin) { abrirAba("acesso"); return; }
  const k = Object.keys(HASH).find(x => HASH[x] === h);
  if (k && k !== atual) escolher(k, false);
}

document.querySelectorAll("#botoes button").forEach(b => b.addEventListener("click", () => escolher(b.dataset.k, true)));
$("busca").addEventListener("input", () => { mostrar = PAG; render(); });
$("ano").addEventListener("change", () => { mostrar = PAG; render(); });
$("mais").addEventListener("click", () => { mostrar += PAG; render(); });
addEventListener("hashchange", doHash);

/* ---------- Abas ---------- */
function abrirAba(qual) {
  const acesso = qual === "acesso" && souAdmin;
  $("aba-videos").setAttribute("aria-selected", String(!acesso));
  $("aba-acesso").setAttribute("aria-selected", String(acesso));
  $("cab-videos").hidden = acesso; $("painel-videos").hidden = acesso;
  $("cab-acesso").hidden = !acesso; $("painel-acesso").hidden = !acesso;
  if (acesso) { if (location.hash !== "#acesso") history.replaceState(null, "", "#acesso"); carregarAcessos(); }
  else if (location.hash === "#acesso") history.replaceState(null, "", atual ? "#" + HASH[atual] : location.pathname);
}
$("aba-videos").addEventListener("click", () => abrirAba("videos"));
$("aba-acesso").addEventListener("click", () => abrirAba("acesso"));

/* ---------- Liberar acesso (admin) ---------- */
let acessos = [];
async function carregarAcessos() {
  if (!souAdmin) return;
  const { data, error } = await sb.from("var_acesso").select("email,nome,status,pedido_em,atualizado_em").order("pedido_em", { ascending: false });
  if (error) { $("msg-acesso").textContent = "Não foi possível ler a lista: " + error.message; return; }
  acessos = data;
  desenharAcessos();
}
function linha(p, botoes) {
  return `<li class="pessoa"><div class="dados"><span class="email">${esc(p.email)}</span>${p.nome ? `<span class="quando">${esc(p.nome)}</span>` : ""}<span class="quando">${p.status === "pendente" ? "Pediu em " + esc(dataHora(p.pedido_em)) : "Atualizado em " + esc(dataHora(p.atualizado_em))}</span></div><div class="acoes">${botoes.map(([acao, rotulo, cls]) => `<button class="btn ${cls}" data-acao="${acao}" data-email="${esc(p.email)}">${rotulo}</button>`).join("")}</div></li>`;
}
function desenharAcessos() {
  const grupos = {
    pendente: [["liberar", "Liberar", "btn-verde"], ["recusar", "Recusar", "btn-vermelho"]],
    liberado: [["bloquear", "Bloquear", "btn-vermelho"]],
    bloqueado: [["liberar", "Liberar", "btn-verde"], ["remover", "Apagar", "btn-linha"]]
  };
  const ids = { pendente: "pendentes", liberado: "liberados", bloqueado: "bloqueados" };
  for (const st of Object.keys(grupos)) {
    const lista = acessos.filter(p => p.status === st);
    $("lista-" + ids[st]).innerHTML = lista.map(p => linha(p, grupos[st])).join("");
    $("vazio-" + ids[st]).hidden = lista.length > 0;
  }
  const n = acessos.filter(p => p.status === "pendente").length;
  $("n-pendentes").hidden = n === 0; $("n-pendentes").textContent = n;
}
async function mudar(email, acao) {
  $("msg-acesso").textContent = "Salvando…";
  let r;
  if (acao === "remover") {
    r = await sb.from("var_acesso").delete().eq("email", email);
  } else {
    const status = acao === "liberar" ? "liberado" : "bloqueado";
    r = await sb.from("var_acesso").upsert({ email, status, atualizado_em: new Date().toISOString() }, { onConflict: "email" });
  }
  if (r.error) { $("msg-acesso").textContent = "Não foi possível salvar: " + r.error.message; return false; }
  $("msg-acesso").textContent = acao === "liberar" ? email + " agora tem acesso." : acao === "recusar" ? "Pedido de " + email + " recusado." : acao === "bloquear" ? email + " foi bloqueado e perde o acesso na hora." : email + " saiu da lista.";
  await carregarAcessos();
  return true;
}
document.querySelector("#painel-acesso").addEventListener("click", e => {
  const b = e.target.closest("button[data-acao]");
  if (b) mudar(b.dataset.email, b.dataset.acao);
});
$("form-liberar").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("novo-email").value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("msg-acesso").textContent = "Digite um e-mail válido."; return; }
  if (await mudar(email, "liberar")) $("novo-email").value = "";
});

/* ---------- Acesso sempre conferido, sem novo login ---------- */
// Quem está liberado continua entrando direto; se o administrador bloquear, perde o acesso na próxima conferência.
// Quem está esperando liberação entra sozinho assim que for liberado.
async function conferirAcesso() {
  if (souAdmin || document.hidden) return;
  const emApp = !$("app").hidden, esperando = !$("tela-pedido").hidden && !$("pedir").disabled;
  if (!emApp && !esperando) return;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const { data, error } = await sb.from("var_acesso").select("status").eq("email", meuEmail).maybeSingle();
  if (error) return; // sem internet: não tira ninguém do app
  const status = data?.status || null;
  if (emApp && status !== "liberado") { dados = []; videosCarregados = false; atual = null; $("lista").innerHTML = ""; mostrarPedido(status); }
  else if (!emApp && status === "liberado") iniciar();
  else if (!emApp && status !== null) mostrarPedido(status);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) conferirAcesso(); });
addEventListener("pageshow", e => { if (e.persisted) conferirAcesso(); });
setInterval(conferirAcesso, 60000);

/* ---------- Início ---------- */
sb.auth.onAuthStateChange((evento) => {
  if (evento === "INITIAL_SESSION" || evento === "SIGNED_IN" || evento === "SIGNED_OUT") {
    if (evento === "SIGNED_IN" && !$("app").hidden) return;
    if (evento === "SIGNED_OUT") { videosCarregados = false; dados = []; atual = null; }
    setTimeout(iniciar, 0);
  }
});
}
