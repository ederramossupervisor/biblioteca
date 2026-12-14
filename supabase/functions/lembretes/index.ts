// Edge Function "lembretes": envia as notificações push do app Supervisão.
// - GET: devolve a chave pública (e cria as chaves na primeira vez)
// - POST { acao: "cron", segredo }: chamado a cada 15 min pelo pg_cron
// - POST { acao: "teste", token }: envia uma notificação de teste (exige login do app)
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const TZ = "America/Sao_Paulo";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

/* ---------- datas no fuso de Brasília ---------- */
const dataLocal = (d) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const horaLocal = (d) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(d));
const somarDias = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const fmtDM = (iso) => iso.split("-").reverse().slice(0, 2).join("/");
const fmtHora = (t) => {
  const [h, m] = t.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
};
const escolaCurta = (n) => String(n ?? "").replace(/^(EEEFM|EEEM|CEEFMTI|EE)\s+/i, "");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const DIAS_PT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const ehSegunda = (d) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long" }).format(d) === "Monday";
const horaMinutoLocal = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/* ---------- chaves VAPID (criadas na primeira chamada) ---------- */
async function chaves() {
  let { data } = await db.from("push_chaves").select("*").eq("id", 1).maybeSingle();
  if (!data) {
    await db.from("push_chaves").insert({ id: 1 });
    ({ data } = await db.from("push_chaves").select("*").eq("id", 1).maybeSingle());
  }
  if (!data.public_key) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_chaves").update({ public_key: k.publicKey, private_key: k.privateKey })
      .eq("id", 1).is("public_key", null);
    ({ data } = await db.from("push_chaves").select("*").eq("id", 1).maybeSingle());
  }
  return data;
}

/* ---------- envio ---------- */
async function enviarParaUsuario(uid, payload) {
  const k = await chaves();
  webpush.setVapidDetails(k.subject, k.public_key, k.private_key);
  const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", uid);
  const total = subs?.length ?? 0;
  let ok = 0, removidas = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 6 * 3600 },
      );
      ok++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await db.from("push_subscriptions").delete().eq("id", s.id);
        removidas++;
      } else {
        console.error("Falha ao enviar push:", e.statusCode, e.body ?? e.message);
      }
    }
  }));
  return { total, ok, removidas };
}

/* ---------- resumo da manhã ---------- */
async function montarDiario(cfg, hoje, uid) {
  const linhas = [];

  if (cfg.resumo_ativo) {
    const { data: visitas } = await db.from("agendamentos").select("*, escolas(nome)").eq("user_id", uid)
      .eq("data", hoje).eq("cancelado", false).order("hora_inicio");
    for (const v of visitas ?? []) {
      linhas.push(`Hoje: ${fmtHora(v.hora_inicio)} às ${fmtHora(v.hora_fim)}, ${escolaCurta(v.escolas?.nome)} (${v.finalidade})`);
    }
    const { data: tarefasHoje } = await db.from("tarefas").select("titulo").eq("user_id", uid)
      .eq("status", "pendente").eq("prazo", hoje).order("created_at");
    if (tarefasHoje?.length) {
      const nomes = tarefasHoje.slice(0, 3).map((t) => t.titulo).join("; ");
      linhas.push(`${plural(tarefasHoje.length, "tarefa vence hoje", "tarefas vencem hoje")}: ${nomes}${tarefasHoje.length > 3 ? "…" : ""}`);
    }
  }

  if (cfg.prazos_ativo) {
    const { count: atrasadas } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("user_id", uid)
      .eq("status", "pendente").lt("prazo", hoje);
    const { count: proximas } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("user_id", uid)
      .eq("status", "pendente").gt("prazo", hoje).lte("prazo", somarDias(hoje, cfg.prazos_dias));
    const partes = [];
    if (atrasadas) partes.push(plural(atrasadas, "atrasada", "atrasadas"));
    if (proximas) partes.push(`${plural(proximas, "vence", "vencem")} até ${fmtDM(somarDias(hoje, cfg.prazos_dias))}`);
    if (partes.length) linhas.push(`Tarefas: ${partes.join("; ")}`);
  }

  if (cfg.veiculo_ativo) {
    const { data: semVeiculo } = await db.from("agendamentos").select("data, hora_inicio, escolas(nome)").eq("user_id", uid)
      .eq("precisa_veiculo", true).eq("veiculo_solicitado", false).eq("cancelado", false).gte("data", hoje).lte("data", somarDias(hoje, cfg.veiculo_dias))
      .order("data").order("hora_inicio");
    if (semVeiculo?.length) {
      const lista = semVeiculo.slice(0, 4)
        .map((v) => `${escolaCurta(v.escolas?.nome)} (${fmtDM(v.data)} ${fmtHora(v.hora_inicio)})`).join("; ");
      linhas.push(`Veículo não solicitado: ${lista}${semVeiculo.length > 4 ? "…" : ""}`);
    }
  }
  return linhas;
}

/* ---------- fim do dia: visitas de amanhã (e veículo) e visitas recentes sem nota ---------- */
async function montarFimDia(cfg, hoje, agoraHM, uid) {
  const linhas = [];

  if (cfg.vespera_ativo) {
    const { data: visitas } = await db.from("agendamentos").select("*, escolas(nome)").eq("user_id", uid)
      .eq("data", somarDias(hoje, 1)).eq("cancelado", false).order("hora_inicio");
    for (const v of visitas ?? []) {
      const veiculo = v.precisa_veiculo !== false && !v.veiculo_solicitado ? " (veículo não solicitado)" : "";
      linhas.push(`Amanhã: ${fmtHora(v.hora_inicio)} às ${fmtHora(v.hora_fim)}, ${escolaCurta(v.escolas?.nome)} (${v.finalidade})${veiculo}`);
    }
  }

  if (cfg.semnota_ativo) {
    // ontem e hoje; as de hoje só depois do horário de término
    const { data: recentes } = await db.from("agendamentos").select("id, data, hora_fim, escolas(nome)").eq("user_id", uid)
      .eq("cancelado", false).gte("data", somarDias(hoje, -1)).lte("data", hoje)
      .order("data").order("hora_inicio");
    const encerradas = (recentes ?? []).filter((v) => v.data < hoje || v.hora_fim.slice(0, 5) <= agoraHM);
    if (encerradas.length) {
      const { data: notas } = await db.from("notas").select("agendamento_id").eq("user_id", uid)
        .in("agendamento_id", encerradas.map((v) => v.id));
      const comNota = new Set((notas ?? []).map((n) => n.agendamento_id));
      const sem = encerradas.filter((v) => !comNota.has(v.id));
      if (sem.length) {
        const lista = sem.slice(0, 4).map((v) => `${escolaCurta(v.escolas?.nome)} (${fmtDM(v.data)})`).join("; ");
        linhas.push(`${plural(sem.length, "visita sem nota", "visitas sem nota")}: ${lista}${sem.length > 4 ? "…" : ""}`);
      }
    }
  }
  return linhas;
}

/* ---------- resumo da semana (segunda-feira) ---------- */
async function montarSemana(hoje, uid) {
  const fim = somarDias(hoje, 6);
  const { data } = await db.from("agendamentos").select("*, escolas(nome)").eq("user_id", uid)
    .eq("cancelado", false).gte("data", hoje).lte("data", fim).order("data").order("hora_inicio");
  const visitas = data ?? [];
  const linhas = [];

  for (const v of visitas.slice(0, 7)) {
    const [y, m, d] = v.data.split("-").map(Number);
    const dia = DIAS_PT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    linhas.push(`${dia} ${fmtDM(v.data)}: ${fmtHora(v.hora_inicio)} ${escolaCurta(v.escolas?.nome)} (${v.finalidade})`);
  }
  if (visitas.length > 7) linhas.push(`+ ${visitas.length - 7} visita(s) na semana`);

  const semVeiculo = visitas.filter((v) => v.precisa_veiculo !== false && !v.veiculo_solicitado).length;
  if (semVeiculo) linhas.push(plural(semVeiculo, "visita sem veículo solicitado", "visitas sem veículo solicitado"));

  const { count: vencem } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("user_id", uid)
    .eq("status", "pendente").gte("prazo", hoje).lte("prazo", fim);
  const { count: atrasadas } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("user_id", uid)
    .eq("status", "pendente").lt("prazo", hoje);
  const partes = [];
  if (vencem) partes.push(`${plural(vencem, "vence", "vencem")} nesta semana`);
  if (atrasadas) partes.push(plural(atrasadas, "atrasada", "atrasadas"));
  if (partes.length) linhas.push(`Tarefas: ${partes.join("; ")}`);

  return { visitas: visitas.length, linhas };
}

/* ---------- rotina de cada supervisor ---------- */
async function rodarUsuario(cfg, agora) {
  const uid = cfg.user_id;
  const hoje = dataLocal(agora);
  const hora = horaLocal(agora);
  const resultado = { lembretes: 0, diario: "nao", fimdia: "nao", semana: "nao" };

  // 1) Lembretes avulsos vencidos
  if (cfg.lembretes_ativo) {
    const { data: ls } = await db.from("lembretes").select("*").eq("user_id", uid).is("enviado_em", null)
      .lte("data_hora", agora.toISOString()).order("data_hora");
    for (const l of ls ?? []) {
      const atrasoH = (agora.getTime() - new Date(l.data_hora).getTime()) / 3600000;
      if (atrasoH > 24) { // perdeu o horário há mais de um dia: não avisa mais
        await db.from("lembretes").update({ enviado_em: agora.toISOString() }).eq("id", l.id);
        continue;
      }
      const r = await enviarParaUsuario(uid, { title: l.titulo, body: l.descricao || "Lembrete", url: "./#lembretes", tag: `lembrete-${l.id}` });
      if (r.ok > 0) {
        await db.from("lembretes").update({ enviado_em: new Date().toISOString() }).eq("id", l.id);
        resultado.lembretes++;
      }
    }
  }

  // 2) Resumo da manhã (uma vez por dia, dentro de uma janela de 6 horas)
  const chaveDia = `diario:${uid}:${hoje}`;
  const { data: jaEnviado } = await db.from("notificacoes_enviadas").select("chave").eq("chave", chaveDia).maybeSingle();
  if (!jaEnviado && hora >= cfg.resumo_hora && hora < cfg.resumo_hora + 6) {
    const linhas = await montarDiario(cfg, hoje, uid);
    if (!linhas.length) {
      await db.from("notificacoes_enviadas").insert({ chave: chaveDia });
      resultado.diario = "vazio";
    } else {
      const r = await enviarParaUsuario(uid, { title: "Resumo do dia", body: linhas.join("\n"), url: "./#hoje", tag: chaveDia });
      if (r.ok > 0) {
        await db.from("notificacoes_enviadas").insert({ chave: chaveDia });
        resultado.diario = "enviado";
      }
    }
  }

  // 3) Fim do dia (uma vez por dia, dentro de uma janela de 4 horas)
  if ((cfg.vespera_ativo || cfg.semnota_ativo) && hora >= cfg.fimdia_hora && hora < cfg.fimdia_hora + 4) {
    const chaveFim = `fimdia:${uid}:${hoje}`;
    const { data: jaFim } = await db.from("notificacoes_enviadas").select("chave").eq("chave", chaveFim).maybeSingle();
    if (!jaFim) {
      const linhas = await montarFimDia(cfg, hoje, horaMinutoLocal(agora), uid);
      if (!linhas.length) {
        await db.from("notificacoes_enviadas").insert({ chave: chaveFim });
        resultado.fimdia = "vazio";
      } else {
        const r = await enviarParaUsuario(uid, { title: "Fim do dia", body: linhas.join("\n"), url: "./#hoje", tag: chaveFim });
        if (r.ok > 0) {
          await db.from("notificacoes_enviadas").insert({ chave: chaveFim });
          resultado.fimdia = "enviado";
        }
      }
    }
  }

  // 4) Resumo da semana (segundas-feiras, dentro de uma janela de 6 horas)
  if (cfg.semana_ativo && ehSegunda(agora) && hora >= cfg.semana_hora && hora < cfg.semana_hora + 6) {
    const chaveSemana = `semana:${uid}:${hoje}`;
    const { data: jaSemana } = await db.from("notificacoes_enviadas").select("chave").eq("chave", chaveSemana).maybeSingle();
    if (!jaSemana) {
      const s = await montarSemana(hoje, uid);
      if (!s.linhas.length) {
        await db.from("notificacoes_enviadas").insert({ chave: chaveSemana });
        resultado.semana = "vazio";
      } else {
        const titulo = s.visitas ? `Sua semana: ${plural(s.visitas, "visita", "visitas")}` : "Sua semana";
        const r = await enviarParaUsuario(uid, { title: titulo, body: s.linhas.join("\n"), url: "./#agenda", tag: chaveSemana });
        if (r.ok > 0) {
          await db.from("notificacoes_enviadas").insert({ chave: chaveSemana });
          resultado.semana = "enviado";
        }
      }
    }
  }
  return resultado;
}

/* ---------- rotina chamada pelo agendador: percorre todos os supervisores ---------- */
async function rodar(agora = new Date()) {
  const { data: cfgs } = await db.from("config_notificacoes").select("*");
  const { data: subs } = await db.from("push_subscriptions").select("user_id");
  const comAparelho = new Set((subs ?? []).map((s) => s.user_id));
  const total = { usuarios: 0, lembretes: 0, diario: 0, fimdia: 0, semana: 0 };

  for (const cfg of cfgs ?? []) {
    if (!comAparelho.has(cfg.user_id)) continue; // sem aparelho ativado, não há para quem enviar
    try {
      const r = await rodarUsuario(cfg, agora);
      total.usuarios++;
      total.lembretes += r.lembretes;
      if (r.diario === "enviado") total.diario++;
      if (r.fimdia === "enviado") total.fimdia++;
      if (r.semana === "enviado") total.semana++;
    } catch (e) {
      console.error("Falha ao processar o usuário", cfg.user_id, e); // um erro não impede os demais
    }
  }

  // limpeza de registros antigos
  await db.from("notificacoes_enviadas").delete().lt("enviada_em", new Date(agora.getTime() - 30 * 86400000).toISOString());
  return total;
}

/* ---------- entrada ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method === "GET") {
      const k = await chaves();
      return json({ publicKey: k.public_key });
    }
    const body = await req.json().catch(() => ({}));

    if (body.acao === "cron") {
      const k = await chaves();
      if (!body.segredo || body.segredo !== k.segredo_cron) return json({ erro: "não autorizado" }, 401);
      return json(await rodar());
    }

    if (body.acao === "teste") {
      const { data } = await db.auth.getUser(body.token ?? "");
      if (!data?.user) return json({ erro: "Sessão inválida. Entre no app novamente." }, 401);
      const r = await enviarParaUsuario(data.user.id, {
        title: "Teste de notificação",
        body: "Tudo certo! Os avisos vão chegar neste aparelho.",
        url: "./#lembretes",
        tag: "teste",
      });
      return json(r);
    }
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: String(e?.message ?? e) }, 500);
  }
});
